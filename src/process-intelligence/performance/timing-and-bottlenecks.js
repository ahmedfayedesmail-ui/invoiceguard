// InvoiceGuard Process Intelligence V1 — Timing, Bottlenecks, Variants, Handoffs, WIP Aging & Innovations
// Explicitly separates elapsed calendar wait from estimated touch effort, preserves per-currency totals,
// flags missing/negative durations, and adds Cross-Object Bottleneck Cascades + Counterparty Fingerprints.

import { EVENT_TYPE, eventHumanLabel, OBJECT_TYPE } from '../../domain/canonical-model.js';
import { parseTimeMs } from '../discovery.js';
import {
  addMoneyToBucket,
  computeQuantilesSampleAware,
  EVENT_PROCESSING_WORK_HINT_MIN,
  serializeMoneyBucket,
} from '../contracts.js';

const PHASE_ROLE_MAP = Object.freeze({
  ORDERING: 'Commercial / Procurement Ops',
  FULFILLMENT: 'Warehouse / Delivery / Service Delivery',
  BILLING: 'Billing / AP Intake',
  APPROVAL: 'Finance Approver / Controller',
  SETTLEMENT: 'Treasury / Collections / AP Payments',
  EXCEPTION: 'Dispute & Exception Resolution',
});

function toIsoWeekKey(ms) {
  const d = new Date(ms);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function toMonthKey(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 5) return { r: null, n, isInformative: false, reason: 'SAMPLE_LT_5' };
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom === 0) return { r: 0, n, isInformative: false, reason: 'ZERO_VARIANCE' };
  return { r: Number((num / denom).toFixed(3)), n, isInformative: true, reason: 'OK' };
}

/**
 * Innovation 1: Cross-Object Bottleneck Cascade Detection
 * Traces how delays in upstream fulfillment/approval/exception transitions co-occur with
 * downstream payment delay / SLA delinquency on linked invoices.
 */
export function detectCrossObjectBottleneckCascades(graph, bottlenecks = [], findings = []) {
  const cascades = [];

  // Pattern A: O2C Delivery -> Invoice Lag vs Invoice Issued -> Payment Delay
  const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
  const o2cLagPairs = [];
  const o2cDelayedSamples = [];
  const o2cMoneyAtRisk = new Map();

  for (const inv of invoices) {
    const evts = graph.getEventsForObject(inv.objectId);
    const deliv = evts.find((e) => e.eventType === EVENT_TYPE.DELIVERY_CONFIRMED.code);
    const issued = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_ISSUED.code);
    const paid = [...evts].reverse().find((e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code);
    const tDel = parseTimeMs(deliv?.eventTime);
    const tIss = parseTimeMs(issued?.eventTime);
    const tPay = parseTimeMs(paid?.eventTime);
    const tDue = parseTimeMs(inv.attributes?.dueDate);

    if (tDel !== null && tIss !== null && tIss >= tDel) {
      const billingLagDays = (tIss - tDel) / 86400000;
      const collectionOverdueDays =
        tDue !== null && tPay !== null ? Math.max(0, (tPay - tDue) / 86400000) : null;
      const cycleDays = tPay !== null && tPay >= tIss ? (tPay - tIss) / 86400000 : null;
      const downstreamDays = collectionOverdueDays ?? cycleDays;
      if (downstreamDays !== null) {
        o2cLagPairs.push({ billingLagDays, downstreamDays, objectId: inv.objectId, externalRef: inv.externalRef, money: inv.money });
        if (billingLagDays > 5 && downstreamDays > 10) {
          o2cDelayedSamples.push(inv.objectId);
          addMoneyToBucket(o2cMoneyAtRisk, inv.money);
        }
      }
    }
  }

  if (o2cLagPairs.length > 0) {
    const corr = pearsonCorrelation(
      o2cLagPairs.map((p) => p.billingLagDays),
      o2cLagPairs.map((p) => p.downstreamDays)
    );
    const highLag = o2cLagPairs.filter((p) => p.billingLagDays > 5);
    const lowLag = o2cLagPairs.filter((p) => p.billingLagDays <= 5);
    const avgHigh = highLag.length ? highLag.reduce((a, p) => a + p.downstreamDays, 0) / highLag.length : null;
    const avgLow = lowLag.length ? lowLag.reduce((a, p) => a + p.downstreamDays, 0) / lowLag.length : null;
    cascades.push({
      cascadeId: 'CASCADE-O2C-BILLING-TO-COLLECTION',
      title: 'Delayed Delivery-to-Billing Cascades into Later Cash Collection',
      domain: 'O2C',
      upstreamStage: 'DELIVERY_CONFIRMED -> INVOICE_ISSUED',
      downstreamStage: 'INVOICE_ISSUED / DUE -> PAYMENT_RECEIVED',
      sampleSize: o2cLagPairs.length,
      coOccurringCases: o2cDelayedSamples.length,
      pearsonR: corr.r,
      correlationStatus: corr.isInformative ? 'ASSOCIATIONAL_CORRELATION' : corr.reason,
      comparisonNote:
        avgHigh !== null && avgLow !== null
          ? `Cases with >5d billing lag averaged ${avgHigh.toFixed(1)}d downstream delay/cycle vs ${avgLow.toFixed(1)}d when billed <=5d.`
          : 'Insufficient split across <=5d and >5d cohorts for cohort comparison.',
      affectedMoney: serializeMoneyBucket(o2cMoneyAtRisk),
      sampleObjectIds: o2cDelayedSamples.slice(0, 10),
      epistemicLabel: 'ASSOCIATIONAL_NOT_CAUSAL',
    });
  }

  // Pattern B: P2P Blocks / Rework -> Extended AP Approval Wait & Missed Early Discounts / Late Release
  const supInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
  const p2pBlocked = [];
  const p2pClean = [];
  const p2pMoney = new Map();
  const p2pSampleIds = [];

  for (const inv of supInvs) {
    const evts = graph.getEventsForObject(inv.objectId);
    const recv = evts.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);
    const appr = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
    const hasBlockOrRework = evts.some(
      (e) => e.eventType === EVENT_TYPE.INVOICE_BLOCKED.code || e.eventType === EVENT_TYPE.INVOICE_REWORK_EDITED.code
    );
    const t0 = parseTimeMs(recv?.eventTime);
    const t1 = parseTimeMs(appr?.eventTime);
    if (t0 !== null && t1 !== null && t1 >= t0) {
      const waitDays = (t1 - t0) / 86400000;
      if (hasBlockOrRework) {
        p2pBlocked.push(waitDays);
        p2pSampleIds.push(inv.objectId);
        addMoneyToBucket(p2pMoney, inv.money);
      } else {
        p2pClean.push(waitDays);
      }
    }
  }

  if (p2pBlocked.length > 0 || supInvs.length > 0) {
    const qBlocked = computeQuantilesSampleAware(p2pBlocked);
    const qClean = computeQuantilesSampleAware(p2pClean);
    const relatedDiscountFindings = findings.filter(
      (f) => f.findingType === 'AP_MISSED_EARLY_DISCOUNT_BOTTLENECK'
    );
    cascades.push({
      cascadeId: 'CASCADE-P2P-BLOCK-TO-APPROVAL-DELAY',
      title: 'PO / GRN Mismatch Blocks & Rework Escalate AP Approval Wait',
      domain: 'P2P',
      upstreamStage: 'SUPPLIER_INVOICE_RECEIVED -> INVOICE_BLOCKED / INVOICE_REWORK_EDITED',
      downstreamStage: 'INVOICE_APPROVED -> PAYMENT_RELEASED',
      sampleSize: p2pBlocked.length + p2pClean.length,
      coOccurringCases: p2pBlocked.length,
      medianWaitWithReworkDays: qBlocked.median,
      medianWaitCleanDays: qClean.median,
      linkedEarlyDiscountFindingsCount: relatedDiscountFindings.length,
      comparisonNote:
        qBlocked.median !== null && qClean.median !== null
          ? `Blocked/reworked supplier invoices took ${qBlocked.median}d median approval wait vs ${qClean.median}d for clean matches.`
          : `Observed ${p2pBlocked.length} blocked/reworked approval transitions.`,
      affectedMoney: serializeMoneyBucket(p2pMoney),
      sampleObjectIds: p2pSampleIds.slice(0, 10),
      epistemicLabel: 'ASSOCIATIONAL_NOT_CAUSAL',
    });
  }

  // Pattern C: Top raw transition bottleneck echo into open/reworked findings
  const topB = bottlenecks[0];
  if (topB && cascades.length === 0) {
    cascades.push({
      cascadeId: 'CASCADE-PRIMARY-TRANSITION',
      title: `Primary Queue Concentration on ${topB.fromLabel} -> ${topB.toLabel}`,
      domain: topB.objectType,
      upstreamStage: topB.from,
      downstreamStage: topB.to,
      sampleSize: topB.transitionCount,
      coOccurringCases: topB.affectedCaseCount,
      comparisonNote: `Transition accumulates ${topB.totalWaitHours}h total wait across ${topB.affectedCaseCount} object(s).`,
      affectedMoney: topB.affectedMoney,
      sampleObjectIds: topB.sampleObjectIds.slice(0, 10),
      epistemicLabel: 'ASSOCIATIONAL_NOT_CAUSAL',
    });
  }

  return cascades;
}

/**
 * Innovation 2: Counterparty & Process Fingerprints
 * Builds behavioral profiles per customer/supplier (cycle median, rework rate, overdue rate, PO bypass rate)
 * with explicit small-sample reliability disclosure.
 */
export function computeCounterpartyAndProcessFingerprints(perspectiveProjection, findings = []) {
  const traces = perspectiveProjection?.traces ?? [];
  const findingsByObj = new Map();
  for (const f of findings) {
    for (const oid of f.evidenceObjectIds || []) {
      if (!findingsByObj.has(oid)) findingsByObj.set(oid, []);
      findingsByObj.get(oid).push(f);
    }
  }

  const buckets = new Map();
  for (const tr of traces) {
    const key = tr.counterpartyId || tr.counterpartyName || 'UNSPECIFIED_COUNTERPARTY';
    if (!buckets.has(key)) {
      buckets.set(key, {
        counterpartyKey: key,
        counterpartyName: tr.counterpartyName || key,
        caseCount: 0,
        durations: [],
        reworkCases: 0,
        lateOrOverdueCases: 0,
        disputedCases: 0,
        withoutPoCases: 0,
        moneyByCurrency: new Map(),
        findingIds: new Set(),
        sampleObjectIds: [],
      });
    }
    const b = buckets.get(key);
    b.caseCount++;
    if (tr.durationHours !== null && tr.durationHours >= 0) b.durations.push(tr.durationHours);
    if (tr.reworkTouches > 0) b.reworkCases++;
    if (tr.isOverdueOrLate) b.lateOrOverdueCases++;
    if (tr.activitySequence.includes(EVENT_TYPE.DISPUTE_OPENED.code)) b.disputedCases++;
    if (tr.objectType === OBJECT_TYPE.SUPPLIER_INVOICE && !tr.hasPurchaseOrder) b.withoutPoCases++;
    addMoneyToBucket(b.moneyByCurrency, tr.money);
    for (const f of findingsByObj.get(tr.objectId) || []) {
      b.findingIds.add(f.findingId);
    }
    if (b.sampleObjectIds.length < 10) b.sampleObjectIds.push(tr.objectId);
  }

  const profiles = [];
  for (const b of buckets.values()) {
    const q = computeQuantilesSampleAware(b.durations);
    const reworkRatePct = b.caseCount ? Number(((b.reworkCases / b.caseCount) * 100).toFixed(1)) : 0;
    const lateRatePct = b.caseCount ? Number(((b.lateOrOverdueCases / b.caseCount) * 100).toFixed(1)) : 0;
    const sampleAdequacy = b.caseCount >= 5 ? 'ADEQUATE_N_GE_5' : b.caseCount >= 3 ? 'MODERATE_N_3_TO_4' : 'LOW_SAMPLE_N_LT_3';

    const behavioralTags = [];
    if (lateRatePct >= 40) behavioralTags.push('FREQUENT_LATE_SETTLEMENT');
    if (reworkRatePct >= 25) behavioralTags.push('HIGH_REWORK_FRICTION');
    if (b.withoutPoCases > 0) behavioralTags.push('MAVERICK_NO_PO_PATTERN');
    if (b.disputedCases > 0) behavioralTags.push('DISPUTE_PRONE');
    if (!behavioralTags.length && b.caseCount >= 3) behavioralTags.push('STABLE_STANDARD_FLOW');
    if (!behavioralTags.length) behavioralTags.push('LOW_SAMPLE_OBSERVATIONAL');

    profiles.push({
      counterpartyKey: b.counterpartyKey,
      counterpartyName: b.counterpartyName,
      caseCount: b.caseCount,
      sampleAdequacy,
      cycleTimeQuantilesHours: q,
      reworkRatePct,
      lateOrOverdueRatePct: lateRatePct,
      disputedCases: b.disputedCases,
      withoutPoCases: b.withoutPoCases,
      linkedFindingsCount: b.findingIds.size,
      totalVolume: serializeMoneyBucket(b.moneyByCurrency),
      behavioralTags,
      sampleObjectIds: b.sampleObjectIds,
      epistemicNote:
        sampleAdequacy === 'LOW_SAMPLE_N_LT_3'
          ? 'Fewer than 3 cases observed; treat fingerprint strictly as anecdotal evidence.'
          : 'Descriptive counterparty behavior pattern based on observed log traces (not predictive scoring).',
    });
  }

  return profiles.sort((a, b) => b.caseCount - a.caseCount || (b.lateOrOverdueRatePct - a.lateOrOverdueRatePct));
}

export function analyzePerformanceAndBottlenecksV1({
  graph,
  ocDiscovery,
  perspectiveProjection,
  findings = [],
  observationCutoffDate = null,
  slaTargets = {},
} = {}) {
  const traces = perspectiveProjection?.traces ?? [];
  const totalCases = traces.length;
  const assumedMinutesPerReworkTouch = Number(slaTargets.minutesPerReworkTouch ?? 35);

  const variantBuckets = new Map();
  const edgeBuckets = new Map();
  const handoffBuckets = new Map();
  const monthlySeries = new Map();
  const weeklySeries = new Map();

  const allCaseDurations = [];
  const completedCaseDurations = [];
  const openWipCaseDurations = [];
  let completedCount = 0;
  let openWipCount = 0;
  let unknownDurationCases = 0;
  let negativeDurationCases = 0;
  let totalReworkTouches = 0;
  let reworkCaseCount = 0;
  let totalEstimatedWorkMinutes = 0;

  let maxObservedEventMs = 0;
  for (const tr of traces) {
    for (const evt of tr.events || []) {
      const ms = parseTimeMs(evt.eventTime);
      if (ms !== null && ms > maxObservedEventMs) maxObservedEventMs = ms;
    }
  }
  const refCutoffMs =
    parseTimeMs(observationCutoffDate) ??
    (maxObservedEventMs > 0 ? maxObservedEventMs : Date.now());
  const refCutoffIso = new Date(refCutoffMs).toISOString().slice(0, 10);

  const wipBuckets = {
    '0_7_DAYS': { label: '0–7 days', count: 0, moneyByCurrency: new Map(), objectIds: [] },
    '8_30_DAYS': { label: '8–30 days', count: 0, moneyByCurrency: new Map(), objectIds: [] },
    '31_60_DAYS': { label: '31–60 days', count: 0, moneyByCurrency: new Map(), objectIds: [] },
    '61_PLUS_DAYS': { label: '61+ days', count: 0, moneyByCurrency: new Map(), objectIds: [] },
  };

  for (const tr of traces) {
    if (tr.reworkTouches > 0) {
      reworkCaseCount++;
      totalReworkTouches += tr.reworkTouches;
    }
    if (tr.hasUnknownDuration) unknownDurationCases++;
    if (tr.hasNegativeDuration) negativeDurationCases++;

    if (tr.durationHours !== null && tr.durationHours >= 0) {
      allCaseDurations.push(tr.durationHours);
      if (tr.isCompleted) {
        completedCount++;
        completedCaseDurations.push(tr.durationHours);
      } else {
        openWipCount++;
        openWipCaseDurations.push(tr.durationHours);
      }
    } else if (tr.isCompleted) {
      completedCount++;
    } else {
      openWipCount++;
    }

    // WIP Aging calculation relative to explicit reference cutoff
    if (!tr.isCompleted && tr.firstEventTime) {
      const firstMs = parseTimeMs(tr.firstEventTime);
      const ageDays = firstMs !== null && refCutoffMs >= firstMs ? (refCutoffMs - firstMs) / 86400000 : 0;
      const bKey = ageDays <= 7 ? '0_7_DAYS' : ageDays <= 30 ? '8_30_DAYS' : ageDays <= 60 ? '31_60_DAYS' : '61_PLUS_DAYS';
      wipBuckets[bKey].count++;
      addMoneyToBucket(wipBuckets[bKey].moneyByCurrency, tr.money);
      if (wipBuckets[bKey].objectIds.length < 15) wipBuckets[bKey].objectIds.push(tr.objectId);
    }

    // Period throughput accumulation
    const startMs = parseTimeMs(tr.firstEventTime);
    if (startMs !== null) {
      const mKey = toMonthKey(startMs);
      const wKey = toIsoWeekKey(startMs);
      for (const [seriesMap, pKey] of [[monthlySeries, mKey], [weeklySeries, wKey]]) {
        if (!seriesMap.has(pKey)) {
          seriesMap.set(pKey, { period: pKey, casesStarted: 0, casesCompleted: 0, openWipRemaining: 0, reworkCases: 0, moneyByCurrency: new Map() });
        }
        const ps = seriesMap.get(pKey);
        ps.casesStarted++;
        if (tr.isCompleted) ps.casesCompleted++;
        else ps.openWipRemaining++;
        if (tr.reworkTouches > 0) ps.reworkCases++;
        addMoneyToBucket(ps.moneyByCurrency, tr.money);
      }
    }

    // Variant grouping
    const sig = tr.variantSignature || 'NO_EVENTS';
    if (!variantBuckets.has(sig)) {
      variantBuckets.set(sig, {
        signature: sig,
        activities: tr.activitySequence,
        labels: tr.activitySequence.map(eventHumanLabel),
        caseCount: 0,
        completedCount: 0,
        durations: [],
        reworkCases: 0,
        moneyByCurrency: new Map(),
        sampleObjectIds: [],
      });
    }
    const vb = variantBuckets.get(sig);
    vb.caseCount++;
    if (tr.isCompleted) vb.completedCount++;
    if (tr.durationHours !== null && tr.durationHours >= 0) vb.durations.push(tr.durationHours);
    if (tr.reworkTouches > 0) vb.reworkCases++;
    addMoneyToBucket(vb.moneyByCurrency, tr.money);
    if (vb.sampleObjectIds.length < 15) vb.sampleObjectIds.push(tr.objectId);

    // Event work effort estimation & transition waits / handoffs
    for (let i = 0; i < tr.events.length; i++) {
      const curr = tr.events[i];
      totalEstimatedWorkMinutes += EVENT_PROCESSING_WORK_HINT_MIN[curr.eventType] ?? 8;

      if (i > 0) {
        const prev = tr.events[i - 1];
        const t0 = parseTimeMs(prev.eventTime);
        const t1 = parseTimeMs(curr.eventTime);
        let waitH = null;
        let isNegative = false;
        let isUnknown = false;
        if (t0 === null || t1 === null) {
          isUnknown = true;
        } else if (t1 < t0) {
          isNegative = true;
        } else {
          waitH = (t1 - t0) / 3600000;
        }

        const isDateOnlyCoarse =
          prev.timePrecision === 'DATE_ONLY_UTC' &&
          curr.timePrecision === 'DATE_ONLY_UTC' &&
          waitH === 0;

        const eKey = `${prev.eventType}>>${curr.eventType}`;
        if (!edgeBuckets.has(eKey)) {
          edgeBuckets.set(eKey, {
            edgeKey: eKey,
            from: prev.eventType,
            to: curr.eventType,
            fromLabel: eventHumanLabel(prev.eventType),
            toLabel: eventHumanLabel(curr.eventType),
            objectType: tr.objectType,
            transitionCount: 0,
            waits: [],
            unknownDurationCount: 0,
            negativeDurationCount: 0,
            dateOnlyCoarseCount: 0,
            affectedObjects: new Set(),
            moneyByCurrency: new Map(),
            sampleObjectIds: [],
          });
        }
        const eb = edgeBuckets.get(eKey);
        eb.transitionCount++;
        if (waitH !== null) eb.waits.push(waitH);
        if (isUnknown) eb.unknownDurationCount++;
        if (isNegative) eb.negativeDurationCount++;
        if (isDateOnlyCoarse) eb.dateOnlyCoarseCount++;
        if (!eb.affectedObjects.has(tr.objectId)) {
          eb.affectedObjects.add(tr.objectId);
          addMoneyToBucket(eb.moneyByCurrency, tr.money);
          if (eb.sampleObjectIds.length < 15) eb.sampleObjectIds.push(tr.objectId);
        }

        const roleFrom = prev.attributes?.department || PHASE_ROLE_MAP[EVENT_TYPE[prev.eventType]?.phase] || 'Operations';
        const roleTo = curr.attributes?.department || PHASE_ROLE_MAP[EVENT_TYPE[curr.eventType]?.phase] || 'Operations';
        if (roleFrom !== roleTo) {
          const hKey = `${roleFrom} -> ${roleTo}`;
          if (!handoffBuckets.has(hKey)) {
            handoffBuckets.set(hKey, { fromRole: roleFrom, toRole: roleTo, handoffCount: 0, waits: [], affectedObjects: new Set() });
          }
          const hb = handoffBuckets.get(hKey);
          hb.handoffCount++;
          if (waitH !== null) hb.waits.push(waitH);
          hb.affectedObjects.add(tr.objectId);
        }
      }
    }
  }

  // Build ranked variants & mark highest-volume clean completed flow as benchmark candidate
  const sortedVariantsRaw = [...variantBuckets.values()].sort((a, b) => b.caseCount - a.caseCount);
  const happyCandidate =
    sortedVariantsRaw.find((v) => v.reworkCases === 0 && v.completedCount > 0) || sortedVariantsRaw[0] || null;

  const variants = sortedVariantsRaw.map((v, idx) => ({
    rank: idx + 1,
    variantId: `VAR-${String(idx + 1).padStart(3, '0')}`,
    signature: v.signature,
    activities: v.activities,
    labels: v.labels,
    caseCount: v.caseCount,
    sharePct: totalCases ? Number(((v.caseCount / totalCases) * 100).toFixed(1)) : 0,
    completedCount: v.completedCount,
    completionRatePct: v.caseCount ? Number(((v.completedCount / v.caseCount) * 100).toFixed(1)) : 0,
    hasRework: v.reworkCases > 0,
    reworkCases: v.reworkCases,
    reworkRatePct: v.caseCount ? Number(((v.reworkCases / v.caseCount) * 100).toFixed(1)) : 0,
    isBenchmarkCandidate: happyCandidate ? v.signature === happyCandidate.signature : false,
    durationQuantilesHours: computeQuantilesSampleAware(v.durations),
    moneyVolume: serializeMoneyBucket(v.moneyByCurrency),
    sampleObjectIds: v.sampleObjectIds,
  }));

  // Build ranked bottlenecks with frequency + tail severity scoring
  const bottlenecks = [...edgeBuckets.values()]
    .map((e) => {
      const q = computeQuantilesSampleAware(e.waits);
      const totalWaitHours = e.waits.reduce((acc, w) => acc + w, 0);
      const isReworkTransition =
        e.from === e.to ||
        e.to === EVENT_TYPE.INVOICE_BLOCKED.code ||
        e.to === EVENT_TYPE.INVOICE_REWORK_EDITED.code ||
        e.to === EVENT_TYPE.PAYMENT_REVERSED.code ||
        e.to === EVENT_TYPE.DISPUTE_OPENED.code;

      // Composite severity score weighting total queue exposure, tail (P90), and rework friction
      const severityScore = Number(
        (
          (totalWaitHours * 0.5) +
          ((q.p90 ?? 0) * Math.min(10, e.affectedObjects.size) * 0.2) +
          (isReworkTransition ? 40 : 0)
        ).toFixed(1)
      );

      return {
        edgeKey: e.edgeKey,
        from: e.from,
        to: e.to,
        fromLabel: e.fromLabel,
        toLabel: e.toLabel,
        objectType: e.objectType,
        transitionCount: e.transitionCount,
        affectedCaseCount: e.affectedObjects.size,
        waitQuantilesHours: q,
        medianWaitHours: q.median ?? 0,
        p90WaitHours: q.p90 ?? 0,
        totalWaitHours: Number(totalWaitHours.toFixed(2)),
        unknownDurationCount: e.unknownDurationCount,
        negativeDurationCount: e.negativeDurationCount,
        dateOnlyCoarseCount: e.dateOnlyCoarseCount,
        isReworkTransition,
        severityScore,
        affectedMoney: serializeMoneyBucket(e.moneyByCurrency),
        sampleObjectIds: e.sampleObjectIds,
      };
    })
    .sort((a, b) => b.severityScore - a.severityScore || b.totalWaitHours - a.totalWaitHours);

  const handoffs = [...handoffBuckets.values()]
    .map((h) => ({
      handoffKey: `${h.fromRole} -> ${h.toRole}`,
      fromRole: h.fromRole,
      toRole: h.toRole,
      handoffCount: h.handoffCount,
      affectedCaseCount: h.affectedObjects.size,
      waitQuantilesHours: computeQuantilesSampleAware(h.waits),
    }))
    .sort((a, b) => b.handoffCount - a.handoffCount);

  const serializeSeries = (map) =>
    [...map.values()]
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((s) => ({
        period: s.period,
        casesStarted: s.casesStarted,
        casesCompleted: s.casesCompleted,
        openWipRemaining: s.openWipRemaining,
        reworkCases: s.reworkCases,
        moneyVolume: serializeMoneyBucket(s.moneyByCurrency),
      }));

  // Per-currency financial context linked from findings overlapping this perspective
  const traceObjectIds = new Set(traces.map((t) => t.objectId));
  const linkedFindings = findings.filter((f) => (f.evidenceObjectIds || []).some((oid) => traceObjectIds.has(oid)));
  const findingExposureByCurrency = new Map();
  const findingVerifiedByCurrency = new Map();
  for (const f of linkedFindings) {
    if (f.valueState === 'VERIFIED_ENTITLEMENT' || f.valueState === 'VERIFIED_LEAKAGE' || f.valueState === 'PREVENTED_LOSS') {
      addMoneyToBucket(findingVerifiedByCurrency, f.amountMinor, f.currency);
    } else {
      addMoneyToBucket(findingExposureByCurrency, f.amountMinor, f.currency);
    }
  }

  const reworkTouchHours = Number(((totalReworkTouches * assumedMinutesPerReworkTouch) / 60).toFixed(2));
  const totalEstimatedWorkHours = Number((totalEstimatedWorkMinutes / 60).toFixed(2));

  const cascades = detectCrossObjectBottleneckCascades(graph, bottlenecks, findings);
  const fingerprints = computeCounterpartyAndProcessFingerprints(perspectiveProjection, findings);

  return {
    perspectiveId: perspectiveProjection?.perspectiveId || 'CUSTOM',
    totalCases,
    completedCount,
    openWipCount,
    unknownDurationCases,
    negativeDurationCases,
    variantCount: variants.length,
    happyPathSharePct: variants[0]?.isBenchmarkCandidate ? variants[0].sharePct : 0,
    cycleTimeSemantics: {
      allCasesQuantilesHours: computeQuantilesSampleAware(allCaseDurations),
      completedCasesQuantilesHours: computeQuantilesSampleAware(completedCaseDurations),
      openWipCasesQuantilesHours: computeQuantilesSampleAware(openWipCaseDurations),
      workEffortEstimate: {
        basis: 'ESTIMATED_DEFAULT_TASK_MINUTES',
        totalEstimatedActiveHours: totalEstimatedWorkHours,
        assumedMinutesPerReworkTouch,
        reworkEstimatedHours: reworkTouchHours,
        disclosure:
          'Active processing hours are conservative heuristic estimates derived from activity types (not stopwatch-measured human work); queue/wait hours reflect elapsed calendar timestamps.',
      },
    },
    reworkSummary: {
      reworkCaseCount,
      reworkRatePct: totalCases ? Number(((reworkCaseCount / totalCases) * 100).toFixed(1)) : 0,
      totalReworkTouches,
      estimatedReworkTouchHours: reworkTouchHours,
      assumedMinutesPerReworkTouch,
      structuralMotifs: ocDiscovery?.motifs ?? { selfLoops: [], pingPongCycles: [], bypassMotifs: [] },
    },
    variants,
    bottlenecks,
    handoffs,
    throughputByMonth: serializeSeries(monthlySeries),
    throughputByWeek: serializeSeries(weeklySeries),
    wipAging: {
      referenceCutoffDate: refCutoffIso,
      buckets: Object.entries(wipBuckets).map(([bucketId, b]) => ({
        bucketId,
        label: b.label,
        count: b.count,
        moneyVolume: serializeMoneyBucket(b.moneyByCurrency),
        sampleObjectIds: b.objectIds,
      })),
    },
    cascades,
    counterpartyFingerprints: fingerprints,
    financialContext: {
      linkedFindingCount: linkedFindings.length,
      candidateOrExposureByCurrency: serializeMoneyBucket(findingExposureByCurrency),
      verifiedOrPreventedByCurrency: serializeMoneyBucket(findingVerifiedByCurrency),
      disclosure: 'Totals are separated strictly by currency and lifecycle trust state; potential exposure is never added to verified entitlements or bank-confirmed cash.',
    },
  };
}
