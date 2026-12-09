// InvoiceGuard Process Intelligence V1 — Observational Driver & Uncertainty Diagnostics Engine
// Surfaces statistical associations (sample counts, baseline vs cohort rate, lift, 95% Wilson CI)
// with mandatory low-sample suppression and explicit ASSOCIATIONAL_OBSERVATION_ONLY disclosures.

import { EVENT_TYPE, OBJECT_TYPE } from '../../domain/canonical-model.js';
import {
  DIAGNOSTIC_CLASSIFICATION,
  wilsonScoreInterval95,
} from '../contracts.js';

function testCohortOutcome({
  driverId,
  factorLabel,
  outcomeLabel,
  traces,
  exposedPredicate,
  outcomePredicate,
  minCohortSize = 3,
}) {
  const exposed = [];
  const unexposed = [];
  for (const tr of traces) {
    if (exposedPredicate(tr)) exposed.push(tr);
    else unexposed.push(tr);
  }
  const exposedPositive = exposed.filter(outcomePredicate).length;
  const unexposedPositive = unexposed.filter(outcomePredicate).length;

  const exposedCi = wilsonScoreInterval95(exposedPositive, exposed.length);
  const baselineCi = wilsonScoreInterval95(unexposedPositive, unexposed.length);

  const sampleSufficient = exposed.length >= minCohortSize && unexposed.length >= minCohortSize;
  const exposedRate = exposedCi.ratePct ?? 0;
  const baselineRate = baselineCi.ratePct ?? 0;
  const rateDiffPctPoints = Number((exposedRate - baselineRate).toFixed(1));
  const liftRatio =
    sampleSufficient && baselineRate > 0
      ? Number((exposedRate / baselineRate).toFixed(2))
      : null;

  let classification = DIAGNOSTIC_CLASSIFICATION.INSUFFICIENT_SAMPLE;
  if (sampleSufficient) {
    if ((liftRatio !== null && liftRatio >= 1.5 && rateDiffPctPoints >= 10) || rateDiffPctPoints >= 20) {
      classification = DIAGNOSTIC_CLASSIFICATION.CANDIDATE_DRIVER_OBSERVATIONAL;
    } else {
      classification = DIAGNOSTIC_CLASSIFICATION.DATA_ASSOCIATED_PATTERN;
    }
  }

  return {
    driverId,
    factorLabel,
    outcomeLabel,
    classification,
    isCausal: false,
    epistemicLabel: 'ASSOCIATIONAL_OBSERVATION_ONLY',
    sampleAdequate: sampleSufficient,
    minRequiredCohortSize: minCohortSize,
    exposedCohortSize: exposed.length,
    exposedOutcomeCount: exposedPositive,
    exposedRatePct: exposedCi.ratePct,
    exposedWilson95CI: exposedCi.ratePct !== null ? `[${exposedCi.lowerPct}%, ${exposedCi.upperPct}%]` : null,
    comparisonCohortSize: unexposed.length,
    comparisonOutcomeCount: unexposedPositive,
    baselineRatePct: baselineCi.ratePct,
    baselineWilson95CI: baselineCi.ratePct !== null ? `[${baselineCi.lowerPct}%, ${baselineCi.upperPct}%]` : null,
    rateDiffPctPoints,
    liftRatio,
    sampleObjectIds: exposed.filter(outcomePredicate).slice(0, 10).map((t) => t.objectId),
    explanation: !sampleSufficient
      ? `Suppressed strong claim: cohort sizes (${exposed.length} exposed, ${unexposed.length} comparison) are below minimum threshold (${minCohortSize}).`
      : `${factorLabel} exhibits ${exposedCi.ratePct}% ${outcomeLabel} vs ${baselineCi.ratePct}% comparison baseline (${rateDiffPctPoints >= 0 ? '+' : ''}${rateDiffPctPoints}pp${liftRatio ? `, ${liftRatio}x lift` : ''}; 95% CI ${exposedCi.lowerPct}%–${exposedCi.upperPct}%).`,
  };
}

export function diagnoseProcessDriversV1({
  perspectiveProjection,
  conformanceResult,
  minCohortSize = 3,
} = {}) {
  const traces = perspectiveProjection?.traces ?? [];
  if (!traces.length) {
    return {
      totalTracesEvaluated: 0,
      candidateDrivers: [],
      insufficientSampleChecks: [],
      epistemicDisclosure:
        'Zero traces in selected perspective; no observational driver diagnostics produced.',
    };
  }

  // Gather object IDs that had any TRUE_VIOLATION in conformance
  const violatingObjectIds = new Set();
  for (const rule of conformanceResult?.rules || []) {
    for (const dev of rule.deviations || []) {
      if (dev.objectId) violatingObjectIds.add(dev.objectId);
    }
  }

  const validDurations = traces
    .map((t) => t.durationHours)
    .filter((d) => d !== null && Number.isFinite(d) && d >= 0)
    .sort((a, b) => a - b);
  const medianDuration = validDurations.length
    ? validDurations[Math.floor(validDurations.length / 2)]
    : 0;

  const amountList = traces
    .map((t) => (t.amountMinor !== null ? Number(t.amountMinor) : null))
    .filter((v) => v !== null && Number.isFinite(v))
    .sort((a, b) => a - b);
  const medianAmount = amountList.length ? amountList[Math.floor(amountList.length / 2)] : null;

  const outcomeDefs = [
    {
      label: 'Long Cycle Time (>1.5x median)',
      predicate: (t) => t.durationHours !== null && medianDuration > 0 && t.durationHours > medianDuration * 1.5,
    },
    {
      label: 'Rework / Exception Touch',
      predicate: (t) => t.reworkTouches > 0,
    },
    {
      label: 'Late Settlement / Conformance Deviation',
      predicate: (t) => Boolean(t.isOverdueOrLate || violatingObjectIds.has(t.objectId)),
    },
  ];

  const factorDefs = [];

  if (traces.some((t) => t.objectType === OBJECT_TYPE.SUPPLIER_INVOICE)) {
    factorDefs.push({
      id: 'NO_PO',
      label: 'Missing Purchase Order (No-PO Spend)',
      predicate: (t) => !t.hasPurchaseOrder,
    });
  }
  factorDefs.push({
    id: 'HIGH_VALUE_ABOVE_MEDIAN',
    label: 'High Monetary Value (>= Median Amount)',
    predicate: (t) => t.amountMinor !== null && medianAmount !== null && Number(t.amountMinor) >= medianAmount,
  });
  factorDefs.push({
    id: 'LONG_PAYMENT_TERMS_GT_30',
    label: 'Extended Payment Terms (> 30 Days)',
    predicate: (t) => Number(t.paymentTermsDays || 0) > 30,
  });
  factorDefs.push({
    id: 'M2M_RELATIONS',
    label: 'Many-to-Many Linked Object Complexity',
    predicate: (t) => Boolean(t.isManyToMany),
  });
  factorDefs.push({
    id: 'BLOCKED_OR_DISPUTED',
    label: 'Contains Invoice Block or Dispute Event',
    predicate: (t) =>
      t.activitySequence.includes(EVENT_TYPE.INVOICE_BLOCKED.code) ||
      t.activitySequence.includes(EVENT_TYPE.DISPUTE_OPENED.code),
  });

  // Top recurring channels and counterparties
  const channelCounts = new Map();
  const cpCounts = new Map();
  for (const t of traces) {
    if (t.channel) channelCounts.set(t.channel, (channelCounts.get(t.channel) ?? 0) + 1);
    if (t.counterpartyName) cpCounts.set(t.counterpartyName, (cpCounts.get(t.counterpartyName) ?? 0) + 1);
  }
  for (const [ch, cnt] of channelCounts.entries()) {
    if (cnt >= minCohortSize) {
      factorDefs.push({
        id: `CHANNEL_${ch.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
        label: `Channel = "${ch}"`,
        predicate: (t) => t.channel === ch,
      });
    }
  }
  const topCps = [...cpCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [cpName, cnt] of topCps) {
    if (cnt >= minCohortSize) {
      factorDefs.push({
        id: `CP_${cpName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24)}`,
        label: `Counterparty = "${cpName}"`,
        predicate: (t) => t.counterpartyName === cpName,
      });
    }
  }

  const allChecks = [];
  for (const f of factorDefs) {
    for (const o of outcomeDefs) {
      allChecks.push(
        testCohortOutcome({
          driverId: `DRV-${f.id}-${o.label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 18)}`,
          factorLabel: f.label,
          outcomeLabel: o.label,
          traces,
          exposedPredicate: f.predicate,
          outcomePredicate: o.predicate,
          minCohortSize,
        })
      );
    }
  }

  const candidateDrivers = allChecks
    .filter((c) => c.sampleAdequate && c.rateDiffPctPoints > 0)
    .sort((a, b) => (b.liftRatio ?? 0) - (a.liftRatio ?? 0) || b.rateDiffPctPoints - a.rateDiffPctPoints)
    .slice(0, 20);

  const insufficientSampleChecks = allChecks
    .filter((c) => !c.sampleAdequate)
    .slice(0, 10);

  return {
    totalTracesEvaluated: traces.length,
    baselineMedianDurationHours: medianDuration,
    minCohortSizeThreshold: minCohortSize,
    candidateDrivers,
    insufficientSampleChecks,
    epistemicDisclosure:
      'All driver diagnostics are observational/associational cohort comparisons (Wilson 95% intervals + lift). Correlation does not establish root-cause causality without domain review.',
  };
}
