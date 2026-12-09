// InvoiceGuard Process Intelligence — Variant Analysis, Wait-Time Bottlenecks, Rework Costing & Root-Cause Lift

import { formatMinorToDecimal, normalizeCurrency } from '../platform/contracts.js';
import { eventHumanLabel } from '../domain/canonical-model.js';
import { parseTimeMs } from './discovery.js';

function addMoney(map, money) {
  if (!money || !money.currency) return;
  const val = money.grossMinor ?? money.netMinor;
  if (val === null || val === undefined) return;
  const c = normalizeCurrency(money.currency);
  map.set(c, (map.get(c) ?? 0n) + BigInt(val));
}

function serializeMoney(map) {
  const out = [];
  for (const [currency, minor] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({
      currency,
      amountMinor: minor.toString(),
      formatted: `${formatMinorToDecimal(minor, currency)} ${currency}`,
    });
  }
  return out;
}

function median(sortedNums) {
  if (!sortedNums.length) return 0;
  const m = Math.floor(sortedNums.length / 2);
  return sortedNums.length % 2 === 1 ? sortedNums[m] : (sortedNums[m - 1] + sortedNums[m]) / 2;
}

function percentile90(sortedNums) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.floor(sortedNums.length * 0.9));
  return sortedNums[idx];
}

export function analyzeVariantsAndBottlenecks(perspectiveResult, options = {}) {
  const traces = perspectiveResult?.traces ?? [];
  const totalCases = traces.length;
  const assumedMinutesPerReworkTouch = Number(options.minutesPerReworkTouch ?? 35);

  const variantBuckets = new Map();
  const edgeBuckets = new Map();

  let totalReworkTouches = 0;
  let reworkCaseCount = 0;

  for (const tr of traces) {
    if (tr.reworkTouches > 0) {
      reworkCaseCount++;
      totalReworkTouches += tr.reworkTouches;
    }

    const sig = tr.variantSignature || 'NO_EVENTS';
    if (!variantBuckets.has(sig)) {
      variantBuckets.set(sig, {
        signature: sig,
        activities: tr.activitySequence,
        labels: tr.activitySequence.map(eventHumanLabel),
        traceCount: 0,
        durations: [],
        reworkCases: 0,
        moneyByCurrency: new Map(),
        sampleObjectIds: [],
      });
    }
    const vb = variantBuckets.get(sig);
    vb.traceCount++;
    vb.durations.push(tr.durationHours);
    if (tr.reworkTouches > 0) vb.reworkCases++;
    addMoney(vb.moneyByCurrency, tr.money);
    if (vb.sampleObjectIds.length < 5) vb.sampleObjectIds.push(tr.objectId);

    for (let i = 1; i < tr.events.length; i++) {
      const prev = tr.events[i - 1];
      const curr = tr.events[i];
      const t0 = parseTimeMs(prev.eventTime);
      const t1 = parseTimeMs(curr.eventTime);
      const waitH = t0 !== null && t1 !== null && t1 >= t0 ? (t1 - t0) / 3600000 : 0;
      const eKey = `${prev.eventType}>>${curr.eventType}`;
      if (!edgeBuckets.has(eKey)) {
        edgeBuckets.set(eKey, {
          from: prev.eventType,
          to: curr.eventType,
          fromLabel: eventHumanLabel(prev.eventType),
          toLabel: eventHumanLabel(curr.eventType),
          waits: [],
          affectedObjects: new Set(),
          moneyByCurrency: new Map(),
          sampleEventPairs: [],
        });
      }
      const eb = edgeBuckets.get(eKey);
      eb.waits.push(waitH);
      if (!eb.affectedObjects.has(tr.objectId)) {
        eb.affectedObjects.add(tr.objectId);
        addMoney(eb.moneyByCurrency, tr.money);
      }
      if (eb.sampleEventPairs.length < 3) {
        eb.sampleEventPairs.push({
          objectId: tr.objectId,
          fromEventId: prev.eventId,
          toEventId: curr.eventId,
          waitHours: Number(waitH.toFixed(2)),
        });
      }
    }
  }

  const variants = [...variantBuckets.values()]
    .map((v) => {
      const sorted = [...v.durations].sort((a, b) => a - b);
      return {
        signature: v.signature,
        activities: v.activities,
        labels: v.labels,
        traceCount: v.traceCount,
        sharePct: totalCases ? Number(((v.traceCount / totalCases) * 100).toFixed(1)) : 0,
        medianDurationHours: Number(median(sorted).toFixed(2)),
        p90DurationHours: Number(percentile90(sorted).toFixed(2)),
        reworkCases: v.reworkCases,
        moneyVolume: serializeMoney(v.moneyByCurrency),
        sampleObjectIds: v.sampleObjectIds,
      };
    })
    .sort((a, b) => b.traceCount - a.traceCount);

  const bottlenecks = [...edgeBuckets.values()]
    .map((eb) => {
      const sorted = [...eb.waits].sort((a, b) => a - b);
      const totalWaitHours = sorted.reduce((acc, x) => acc + x, 0);
      const meanWaitHours = sorted.length ? totalWaitHours / sorted.length : 0;
      const isReworkTransition =
        eb.from === eb.to ||
        eb.to === 'INVOICE_BLOCKED' ||
        eb.to === 'INVOICE_REWORK_EDITED' ||
        eb.to === 'PAYMENT_REVERSED';
      return {
        edgeKey: `${eb.from}>>${eb.to}`,
        from: eb.from,
        to: eb.to,
        fromLabel: eb.fromLabel,
        toLabel: eb.toLabel,
        transitionCount: sorted.length,
        affectedObjectCount: eb.affectedObjects.size,
        meanWaitHours: Number(meanWaitHours.toFixed(2)),
        medianWaitHours: Number(median(sorted).toFixed(2)),
        p90WaitHours: Number(percentile90(sorted).toFixed(2)),
        totalWaitHours: Number(totalWaitHours.toFixed(2)),
        isReworkTransition,
        affectedMoney: serializeMoney(eb.moneyByCurrency),
        bottleneckScore: Number((totalWaitHours * (isReworkTransition ? 1.5 : 1)).toFixed(1)),
        sampleEventPairs: eb.sampleEventPairs,
      };
    })
    .sort((a, b) => b.bottleneckScore - a.bottleneckScore);

  const durationsAll = traces.map((t) => t.durationHours).sort((a, b) => a - b);

  return {
    leadObjectType: perspectiveResult.leadObjectType,
    traceCount: totalCases,
    variantCount: variants.length,
    medianEndToEndHours: Number(median(durationsAll).toFixed(2)),
    p90EndToEndHours: Number(percentile90(durationsAll).toFixed(2)),
    variants,
    bottlenecks,
    reworkSummary: {
      reworkCaseCount,
      reworkCasePct: totalCases ? Number(((reworkCaseCount / totalCases) * 100).toFixed(1)) : 0,
      totalReworkTouches,
      estimatedManualHoursSpent: Number(((totalReworkTouches * assumedMinutesPerReworkTouch) / 60).toFixed(2)),
      assumptionNote: `Computed at ${assumedMinutesPerReworkTouch} min/rework touch (parameterizable hypothesis).`,
    },
  };
}

/**
 * Dimensional root-cause attribution: identifies which counterparties, channels, approvers, or payment term bands
 * have disproportionate concentration (lift) of delays, rework, or conformance exceptions.
 */
export function attributeRootCauses(traces, problemLabel, problemPredicate) {
  if (!traces.length) {
    return { problemLabel, baselineRatePct: 0, affectedCount: 0, drivers: [] };
  }
  const problemCases = traces.filter(problemPredicate);
  const baselineRate = problemCases.length / traces.length;
  if (problemCases.length === 0) {
    return { problemLabel, baselineRatePct: 0, affectedCount: 0, drivers: [] };
  }

  const extractors = [
    ['Counterparty', (t) => t.counterpartyName || 'UNSPECIFIED'],
    ['Channel / Dept', (t) => t.channel || 'UNSPECIFIED'],
    ['Approver / Owner', (t) => t.approverId || 'UNSPECIFIED'],
    ['PO Backing', (t) => (t.hasPurchaseOrder ? 'PO_BACKED' : 'NO_PO_LINKED')],
    [
      'Terms Band',
      (t) =>
        t.paymentTermsDays === null
          ? 'UNKNOWN_TERMS'
          : t.paymentTermsDays <= 30
            ? '<=30d'
            : t.paymentTermsDays <= 60
              ? '31-60d'
              : '>60d',
    ],
  ];

  const drivers = [];
  for (const [dimension, getter] of extractors) {
    const segs = new Map();
    for (const tr of traces) {
      const val = getter(tr);
      if (val === 'UNSPECIFIED') continue;
      if (!segs.has(val)) segs.set(val, { total: 0, problem: 0, moneyByCurrency: new Map(), objectIds: [] });
      const b = segs.get(val);
      b.total++;
      if (problemPredicate(tr)) {
        b.problem++;
        addMoney(b.moneyByCurrency, tr.money);
        if (b.objectIds.length < 10) b.objectIds.push(tr.objectId);
      }
    }
    for (const [segmentValue, b] of segs.entries()) {
      if (b.problem === 0 || b.total < 1) continue;
      const segRate = b.problem / b.total;
      const lift = baselineRate > 0 ? segRate / baselineRate : 1;
      if (lift >= 1.15 || b.problem === problemCases.length) {
        drivers.push({
          problemLabel,
          dimension,
          segmentValue,
          segmentTotal: b.total,
          segmentAffectedCount: b.problem,
          segmentRatePct: Number((segRate * 100).toFixed(1)),
          baselineRatePct: Number((baselineRate * 100).toFixed(1)),
          liftRatio: Number(lift.toFixed(2)),
          affectedMoney: serializeMoney(b.moneyByCurrency),
          supportingObjectIds: b.objectIds,
        });
      }
    }
  }

  drivers.sort((a, b) => b.segmentAffectedCount * b.liftRatio - a.segmentAffectedCount * a.liftRatio);
  return {
    problemLabel,
    baselineRatePct: Number((baselineRate * 100).toFixed(1)),
    affectedCount: problemCases.length,
    totalEvaluated: traces.length,
    drivers: drivers.slice(0, 8),
  };
}
