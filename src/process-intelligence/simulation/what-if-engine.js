// InvoiceGuard Process Intelligence V1 — Deterministic Counterfactual What-If Engine
// Computes explicit baseline vs scenario parameters vs held-fixed quantities vs per-currency deltas.
// Every output carries SIMULATED_PROJECTION_NOT_REALIZED_SAVING and never counts as verified/realized cash.

import { formatMinorToDecimal, normalizeCurrency } from '../../platform/contracts.js';
import { addMoneyToBucket, serializeMoneyBucket } from '../contracts.js';

export function runCounterfactualSimulationV1({
  performance,
  findings = [],
  targetEdgeKey = null,
  waitReductionPct = 50,
  reworkReductionPct = 40,
  hourlyLaborRateMinor = 4500n,
  defaultCurrency = 'EUR',
} = {}) {
  const bottlenecks = performance?.bottlenecks ?? [];
  const pctWait = Math.max(0, Math.min(90, Number(waitReductionPct)));
  const pctRework = Math.max(0, Math.min(90, Number(reworkReductionPct)));
  const laborRate = BigInt(hourlyLaborRateMinor);
  const currency = normalizeCurrency(defaultCurrency);

  const selectedBottleneck = targetEdgeKey
    ? bottlenecks.find((b) => b.edgeKey === targetEdgeKey) || bottlenecks[0] || null
    : bottlenecks[0] || null;

  const totalObservedWaitHours = bottlenecks.reduce((acc, b) => acc + (b.totalWaitHours || 0), 0);
  const targetObservedWaitHours = selectedBottleneck ? selectedBottleneck.totalWaitHours : 0;
  const savedWaitHours = Number(((targetObservedWaitHours * pctWait) / 100).toFixed(2));

  const baselineReworkHours = performance?.reworkSummary?.estimatedReworkTouchHours ?? 0;
  const savedReworkStaffHours = Number(((baselineReworkHours * pctRework) / 100).toFixed(2));
  const savedWaitHandlingHours = Number((savedWaitHours * 0.015).toFixed(2));
  const totalSavedStaffHours = Number((savedReworkStaffHours + savedWaitHandlingHours).toFixed(2));

  const laborCostSavedMinor = (BigInt(Math.round(totalSavedStaffHours * 100)) * laborRate) / 100n;

  // Estimate per-currency rescueable exposure strictly by finding domain matching scenario scope (no cross-currency sum)
  const rescueBuckets = new Map();
  const isP2pTarget = selectedBottleneck?.objectType === 'SUPPLIER_INVOICE' || selectedBottleneck?.objectType === 'PURCHASE_ORDER';
  for (const f of findings) {
    const matchesDomain = isP2pTarget
      ? f.findingType === 'AP_MISSED_EARLY_DISCOUNT_BOTTLENECK'
      : f.findingType === 'O2C_UNBILLED_OR_BILLING_LAG' || f.findingType === 'ES_LEY3_2004_LATE_PAYMENT_INTEREST';
    if (!matchesDomain || f.amountMinor === null || f.amountMinor === undefined) continue;
    const scaledMinor = (BigInt(f.amountMinor) * BigInt(Math.round(pctWait))) / 100n;
    addMoneyToBucket(rescueBuckets, scaledMinor, f.currency || currency);
  }

  // Case median cycle impact approximation (proportional to share of transition wait in total bottleneck pool)
  const baselineMedianCaseHours = performance?.cycleTimeSemantics?.allCasesQuantilesHours?.median ?? null;
  let projectedMedianCaseHours = baselineMedianCaseHours;
  if (baselineMedianCaseHours !== null && totalObservedWaitHours > 0 && selectedBottleneck) {
    const weightShare = Math.min(1, targetObservedWaitHours / totalObservedWaitHours);
    const reductionFraction = weightShare * (pctWait / 100) * 0.85;
    projectedMedianCaseHours = Number((baselineMedianCaseHours * (1 - reductionFraction)).toFixed(2));
  }

  const sensitivityPresets = [25, 50, 75].map((presetPct) => {
    const presetWaitSaved = Number(((targetObservedWaitHours * presetPct) / 100).toFixed(2));
    const presetReworkStaff = Number(((baselineReworkHours * presetPct) / 100).toFixed(2));
    const presetTotalStaff = Number((presetReworkStaff + presetWaitSaved * 0.015).toFixed(2));
    const presetLaborMinor = (BigInt(Math.round(presetTotalStaff * 100)) * laborRate) / 100n;
    return {
      waitReductionPct: presetPct,
      reworkReductionPct: presetPct,
      projectedWaitHoursSaved: presetWaitSaved,
      projectedStaffHoursSaved: presetTotalStaff,
      projectedLaborCapacityValue: `${formatMinorToDecimal(presetLaborMinor, currency)} ${currency}`,
    };
  });

  return {
    projectionStatus: 'SIMULATED_PROJECTION_NOT_REALIZED_SAVING',
    isVerifiedOutcome: false,
    isRealizedCash: false,
    targetBottleneck: selectedBottleneck
      ? {
          edgeKey: selectedBottleneck.edgeKey,
          label: `${selectedBottleneck.fromLabel} -> ${selectedBottleneck.toLabel}`,
          objectType: selectedBottleneck.objectType,
          affectedCaseCount: selectedBottleneck.affectedCaseCount,
        }
      : null,
    baseline: {
      totalObservedBottleneckWaitHours: Number(totalObservedWaitHours.toFixed(2)),
      targetTransitionWaitHours: Number(targetObservedWaitHours.toFixed(2)),
      baselineCaseMedianCycleHours: baselineMedianCaseHours,
      baselineEstimatedReworkStaffHours: baselineReworkHours,
    },
    parametersChanged: {
      waitReductionPct: pctWait,
      reworkReductionPct: pctRework,
      hourlyLaborRateFormatted: `${formatMinorToDecimal(laborRate, currency)} ${currency}/h`,
    },
    quantitiesHeldFixed: [
      'Observed case & invoice volume',
      'Observed currency distribution (zero FX conversion)',
      'Upstream customer order arrival rate',
      'Counterparty payment propensity & disputes outside bottleneck queue',
      'Verified legal/financial entitlement states',
    ],
    deltas: {
      projectedWaitHoursSaved: savedWaitHours,
      projectedCaseMedianCycleHoursAfter: projectedMedianCaseHours,
      projectedMedianCycleReductionHours:
        baselineMedianCaseHours !== null && projectedMedianCaseHours !== null
          ? Number((baselineMedianCaseHours - projectedMedianCaseHours).toFixed(2))
          : null,
      projectedStaffHoursSaved: totalSavedStaffHours,
      projectedLaborCapacityValueFormatted: `${formatMinorToDecimal(laborCostSavedMinor, currency)} ${currency}`,
      projectedCandidateExposureImpactByCurrency: serializeMoneyBucket(rescueBuckets),
    },
    sensitivityPresets,
    assumptions: [
      `Assumes ${pctWait}% wait reduction specifically on ${selectedBottleneck ? `${selectedBottleneck.fromLabel} -> ${selectedBottleneck.toLabel}` : 'primary queue'} and ${pctRework}% reduction in modeled rework touches.`,
      'Treats saved staff hours as internal capacity release (non-cash), priced at configured hourly labor assumption.',
      'Does NOT model downstream resource contention shifts or server queueing feedback loops (M/M/k).',
    ],
  };
}
