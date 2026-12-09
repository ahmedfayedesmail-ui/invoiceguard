// InvoiceGuard Decision & Prioritization Engine
// Connects Process Bottlenecks + Root-Cause Lift + Financial Value Findings into ranked executive interventions.
// Cycle 2.1 Hardening:
// - Eliminates unsafe Number(BigInt) overflow and hardcoded /100 currency scaling by using
//   BigInt major-unit scaling with actual currency decimal precision (0, 2, 3, 4 decimals).
// - Propagates legalApprovalState and unresolvedBlockingDecisions cleanly onto decisions
//   so ActionCenter enforces BLOCKED_PENDING_LEGAL_DECISION fail-closed gates.

import {
  CONFIDENCE_LEVEL,
  FINANCIAL_VALUE_STATE,
  getCurrencyDecimals,
} from '../platform/contracts.js';

const CONFIDENCE_WEIGHT_BPS = Object.freeze({
  [CONFIDENCE_LEVEL.HIGH_DETERMINISTIC]: 100n,
  [CONFIDENCE_LEVEL.MEDIUM_CORRELATED]: 75n,
  [CONFIDENCE_LEVEL.LOW_HEURISTIC]: 45n,
  [CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW]: 55n,
});

const EFFORT_DIVISOR_PCT = Object.freeze({
  LOW: 100n,
  MEDIUM: 160n,
  HIGH: 250n,
});

const MAX_PRIORITY_SCORE_BIGINT = 1_000_000_000n;

function computeSafePriorityScoreBigInt(amountMinorBigInt, currency, confidence, effortLevel, isLossPrevention) {
  const absMinor = amountMinorBigInt > 0n ? amountMinorBigInt : 0n;
  const decimals = getCurrencyDecimals(currency);
  const scale = 10n ** BigInt(decimals);
  // Convert minor units to major units strictly in BigInt space before weighting
  const majorUnits = absMinor / scale;
  const cw = CONFIDENCE_WEIGHT_BPS[confidence] ?? 50n;
  const urgency = isLossPrevention ? 135n : 100n;
  const ed = EFFORT_DIVISOR_PCT[effortLevel] ?? 130n;
  const rawScore = (majorUnits * cw * urgency) / (100n * ed);
  const clamped = rawScore > MAX_PRIORITY_SCORE_BIGINT ? MAX_PRIORITY_SCORE_BIGINT : rawScore;
  return Number(clamped);
}

export function prioritizeDecisions({
  findings = [],
  o2cAnalytics = null,
  p2pAnalytics = null,
  conformance = null,
  rootCauses = [],
}) {
  const recommendations = [];

  // 1. Prioritize direct financial findings (grouping by direction & materiality)
  for (const f of findings) {
    const minorBigInt = BigInt(f.amountMinor || '0');
    const absMinor = minorBigInt > 0n ? minorBigInt : 0n;
    if (absMinor === 0n && f.financialState !== FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY) continue;
    const isLossPrevention = f.direction === 'LOSS_PREVENTION';
    const priorityScore = computeSafePriorityScoreBigInt(
      absMinor,
      f.currency || 'EUR',
      f.confidence,
      f.effortLevel,
      isLossPrevention
    );

    const unresolvedBlockers = Array.isArray(f.unresolvedBlockingDecisions) && f.unresolvedBlockingDecisions.length
      ? f.unresolvedBlockingDecisions
      : Array.isArray(f.metadata?.unresolvedBlockingDecisions)
      ? f.metadata.unresolvedBlockingDecisions
      : [];

    recommendations.push({
      decisionId: `DEC-${f.findingId}`,
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: f.findingId,
      engineId: f.engineId,
      processDomain: f.processDomain,
      direction: f.direction,
      title: f.title,
      actionType: mapFindingToActionType(f),
      expectedImpactFormatted: f.amountFormatted,
      expectedImpactMinor: f.amountMinor,
      currency: f.currency,
      financialState: f.financialState,
      confidence: f.confidence,
      effortLevel: f.effortLevel,
      reversibility: f.reversibility,
      urgency: isLossPrevention ? 'IMMEDIATE_PRE_PAYMENT' : 'STANDARD_REVIEW',
      priorityScore,
      whyThisMatters: f.explanation,
      recommendedAction: f.recommendedIntervention,
      supportingObjectIds: f.objectIds,
      evidenceHash: f.evidence?.evidenceHash ?? null,
      legalSignOffStatus: f.legalSignOffStatus || null,
      legalApprovalState: f.legalApprovalState || f.legalSignOffStatus || null,
      unresolvedBlockingDecisions: unresolvedBlockers,
    });
  }

  // 2. Elevate top structural process bottleneck if wait hours exceed threshold
  const allBottlenecks = [
    ...(p2pAnalytics?.bottlenecks ?? []).map((b) => ({ ...b, domain: 'PROCURE_TO_PAY' })),
    ...(o2cAnalytics?.bottlenecks ?? []).map((b) => ({ ...b, domain: 'ORDER_TO_CASH' })),
  ].sort((a, b) => b.bottleneckScore - a.bottleneckScore);

  if (allBottlenecks.length > 0 && allBottlenecks[0].totalWaitHours > 24) {
    const topB = allBottlenecks[0];
    const matchingDriver = rootCauses.flatMap((rc) => rc.drivers || [])[0] ?? null;
    recommendations.push({
      decisionId: `DEC-PROC-${topB.edgeKey}`,
      sourceKind: 'PROCESS_BOTTLENECK',
      linkedFindingId: null,
      engineId: 'process-intelligence',
      processDomain: topB.domain,
      direction: 'PROCESS_COST_SAVINGS',
      title: `Eliminate top bottleneck: ${topB.fromLabel} -> ${topB.toLabel} (${topB.medianWaitHours}h median wait)`,
      actionType: 'PROCESS_POLICY_OPTIMIZATION',
      expectedImpactFormatted: topB.affectedMoney[0]?.formatted || 'Cycle Time Reduction',
      expectedImpactMinor: topB.affectedMoney[0]?.amountMinor || '0',
      currency: topB.affectedMoney[0]?.currency || 'EUR',
      financialState: FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE,
      confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
      effortLevel: 'MEDIUM',
      reversibility: 'HIGH',
      urgency: 'PROCESS_IMPROVEMENT',
      priorityScore: Math.round(topB.bottleneckScore * 2),
      whyThisMatters: `${topB.affectedObjectCount} object(s) accumulated ${topB.totalWaitHours} total waiting hours${matchingDriver ? `; top driver is ${matchingDriver.dimension}="${matchingDriver.segmentValue}" (${matchingDriver.liftRatio}x lift)` : ''}.`,
      recommendedAction: topB.isReworkTransition
        ? 'Require mandatory PO & receipt pre-validation at intake to stop manual rework loop.'
        : 'Automate SLA escalation or pre-approved threshold routing on this handoff.',
      supportingObjectIds: topB.sampleEventPairs.map((p) => p.objectId),
      evidenceHash: null,
      legalSignOffStatus: null,
      legalApprovalState: null,
      unresolvedBlockingDecisions: [],
    });
  }

  // 3. Elevate major declarative conformance breakdown
  const worstRule = [...(conformance?.rules ?? [])].sort((a, b) => a.compliancePct - b.compliancePct)[0];
  if (worstRule && worstRule.violationCount > 0 && worstRule.compliancePct < 90) {
    recommendations.push({
      decisionId: `DEC-CONF-${worstRule.ruleId}`,
      sourceKind: 'CONFORMANCE_VIOLATION',
      linkedFindingId: null,
      engineId: 'conformance-checker',
      processDomain: worstRule.domain,
      direction: 'LOSS_PREVENTION',
      title: `Fix control breach ${worstRule.ruleId}: ${worstRule.name} (${worstRule.compliancePct}% compliant)`,
      actionType: 'CONTROL_POLICY_ENFORCEMENT',
      expectedImpactFormatted: worstRule.affectedMoney[0]?.formatted || `${worstRule.violationCount} exceptions`,
      expectedImpactMinor: worstRule.affectedMoney[0]?.amountMinor || '0',
      currency: worstRule.affectedMoney[0]?.currency || 'EUR',
      financialState: FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE,
      confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
      effortLevel: 'MEDIUM',
      reversibility: 'HIGH',
      urgency: 'CONTROL_HARDENING',
      priorityScore: worstRule.violationCount * 250,
      whyThisMatters: `${worstRule.violationCount} of ${worstRule.checkedCount} evaluated transactions violated "${worstRule.name}".`,
      recommendedAction: 'Require exception sign-off workflow before releasing settlement.',
      supportingObjectIds: worstRule.violations.map((v) => v.objectId),
      evidenceHash: null,
      legalSignOffStatus: null,
      legalApprovalState: null,
      unresolvedBlockingDecisions: [],
    });
  }

  recommendations.sort((a, b) => b.priorityScore - a.priorityScore);
  return recommendations;
}

function mapFindingToActionType(finding) {
  switch (finding.findingType) {
    case 'AP_DUPLICATE_SUPPLIER_BILL':
    case 'AP_THREE_WAY_MATCH_OVERBILLING':
    case 'AP_THREE_WAY_CROSS_CURRENCY_MISMATCH':
      return finding.direction === 'LOSS_PREVENTION' ? 'PAYMENT_HOLD_REQUEST' : 'VENDOR_DISPUTE_CREDIT_REQUEST';
    case 'AP_UNAPPLIED_SUPPLIER_CREDIT':
      return 'VENDOR_CREDIT_OFFSET';
    case 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT':
      return 'ISSUE_LEY3_CLAIM_DOSSIER';
    case 'AR_UNBILLED_DELIVERY':
      return 'ISSUE_DELAYED_INVOICE';
    case 'AR_SHORT_PAYMENT_DEDUCTION':
      return 'SHORT_PAY_FOLLOWUP';
    case 'AR_UNAPPLIED_OR_AMBIGUOUS_CASH':
      return 'CONFIRM_CASH_ALLOCATION';
    default:
      return 'PROCESS_INTERVENTION';
  }
}
