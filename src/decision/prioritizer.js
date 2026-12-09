// InvoiceGuard Decision & Prioritization Engine
// Connects Process Bottlenecks + Root-Cause Lift + Financial Value Findings into ranked executive interventions.

import { CONFIDENCE_LEVEL, FINANCIAL_VALUE_STATE } from '../platform/contracts.js';

const CONFIDENCE_WEIGHT = Object.freeze({
  [CONFIDENCE_LEVEL.HIGH_DETERMINISTIC]: 1.0,
  [CONFIDENCE_LEVEL.MEDIUM_CORRELATED]: 0.75,
  [CONFIDENCE_LEVEL.LOW_HEURISTIC]: 0.45,
  [CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW]: 0.55,
});

const EFFORT_DIVISOR = Object.freeze({
  LOW: 1.0,
  MEDIUM: 1.6,
  HIGH: 2.5,
});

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
    const absNum = Number(BigInt(f.amountMinor) > 0n ? BigInt(f.amountMinor) : 0n);
    if (absNum === 0 && f.financialState !== FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY) continue;
    const cw = CONFIDENCE_WEIGHT[f.confidence] ?? 0.5;
    const ed = EFFORT_DIVISOR[f.effortLevel] ?? 1.3;
    const isLossPrevention = f.direction === 'LOSS_PREVENTION';
    const urgencyBonus = isLossPrevention ? 1.35 : 1.0;
    const priorityScore = Math.round(((absNum / 100) * cw * urgencyBonus) / ed);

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
    });
  }

  recommendations.sort((a, b) => b.priorityScore - a.priorityScore);
  return recommendations;
}

function mapFindingToActionType(finding) {
  switch (finding.findingType) {
    case 'AP_DUPLICATE_SUPPLIER_BILL':
    case 'AP_THREE_WAY_MATCH_OVERBILLING':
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
