// InvoiceGuard Process Intelligence V1 — Explainable Improvement Recommendations & Human-Gated Action Proposals
// Every recommendation contains all 9 transparent governance fields and can be submitted into ActionCenter
// strictly as PROPOSED for human approval — never auto-executing actions or inflating realized cash.

import { ActionCenter } from '../../actions/action-center.js';
import { FINANCIAL_VALUE_STATE } from '../../platform/contracts.js';
import { deterministicSha16, formatSerializedMoneySummary } from '../contracts.js';

function attachProposalHelper(rec, tenantContext) {
  const decisionPayload = Object.freeze({
    decisionId: `DEC-${rec.recommendationId}`,
    sourceKind: 'PROCESS_INTELLIGENCE_V1',
    urgency: 'HUMAN_GATED_PROCESS_RECOMMENDATION',
    tenantId: tenantContext?.tenantId || null,
    legalEntityId: tenantContext?.legalEntityId || null,
    linkedFindingId: rec.linkedFindingId || null,
    actionType: rec.suggestedActionType,
    processDomain: rec.domain,
    direction: rec.direction,
    title: rec.title,
    recommendedAction: rec.suggestedNextHumanStep,
    expectedImpactFormatted: rec.expectedFinancialRelevance.summaryFormatted,
    expectedImpactMinor: '0',
    currency: rec.expectedFinancialRelevance.primaryCurrency || 'EUR',
    financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
    legalSignOffStatus: null,
    unresolvedBlockingDecisions: [],
    evidenceHash: rec.evidenceHash,
  });

  return {
    ...rec,
    toGovernedActionProposal() {
      return { ...decisionPayload };
    },
  };
}

export function generateImprovementRecommendationsV1({
  readiness,
  ocDiscovery,
  performance,
  conformance,
  diagnostics,
  simulation,
  findings = [],
  tenantContext = null,
} = {}) {
  const recs = [];
  const bottlenecks = performance?.bottlenecks ?? [];
  const topBottleneck = bottlenecks[0] || null;
  const rules = conformance?.rules ?? [];

  // 1. Primary Bottleneck Intervention Recommendation
  if (topBottleneck && topBottleneck.totalWaitHours > 0) {
    const recId = `REC-BOTTLENECK-${deterministicSha16(topBottleneck.edgeKey).slice(0, 8).toUpperCase()}`;
    const simDeltaHours = simulation?.deltas?.projectedWaitHoursSaved ?? Number((topBottleneck.totalWaitHours * 0.5).toFixed(1));
    const impactList = topBottleneck.affectedMoney || [];
    recs.push({
      recommendationId: recId,
      priorityRank: 1,
      category: 'BOTTLENECK_WAIT_REDUCTION',
      domain: topBottleneck.objectType === 'SUPPLIER_INVOICE' || topBottleneck.objectType === 'PURCHASE_ORDER' ? 'P2P' : 'O2C',
      direction: 'CASH_ACCELERATION',
      suggestedActionType: 'REVIEW_PROCESS_BOTTLENECK_INTERVENTION',
      title: `Eliminate Queue Delay on ${topBottleneck.fromLabel} -> ${topBottleneck.toLabel}`,
      targetProcessArea: topBottleneck.edgeKey,
      triggeringEvidenceSummary: `${topBottleneck.affectedCaseCount} case(s) traversed this edge accumulating ${topBottleneck.totalWaitHours}h total wait (median ${topBottleneck.medianWaitHours}h, P90 ${topBottleneck.p90WaitHours}h).`,
      affectedCaseCount: topBottleneck.affectedCaseCount,
      sampleObjectIds: topBottleneck.sampleObjectIds.slice(0, 10),
      expectedOperationalEffect: `Targeting 50% queue reduction is modeled to cut ~${simDeltaHours}h cumulative wait (${simulation?.deltas?.projectedStaffHoursSaved ?? 0}h estimated internal rework/handling release).`,
      expectedFinancialRelevance: {
        status: 'CANDIDATE_AND_SIMULATED_NOT_REALIZED_CASH',
        primaryCurrency: impactList[0]?.currency || 'EUR',
        observedVolumeAtRiskByCurrency: impactList,
        summaryFormatted: `Observed exposure volume: ${formatSerializedMoneySummary(impactList)} (Simulation capacity only — non-cash)`,
      },
      implementationEffort: topBottleneck.isReworkTransition ? 'MEDIUM' : 'LOW',
      ownerRole: 'Finance Operations Lead',
      confidenceLevel: topBottleneck.waitQuantilesHours?.isReliableP90 ? 'HIGH' : 'MEDIUM',
      assumptionsAndDisclosures: [
        'Queue wait reflects elapsed calendar timestamps, not pure active staff time.',
        'Simulated capacity release is contingent on shifting bottleneck staffing without creating downstream queues.',
      ],
      suggestedNextHumanStep: 'Inspect the sample object timelines in Evidence Explorer and confirm SLA ownership for this transition.',
      governanceState: 'PROPOSED_FOR_HUMAN_REVIEW_ONLY',
      linkedFindingId: findings[0]?.findingId || null,
      evidenceHash: deterministicSha16({ recId, edge: topBottleneck.edgeKey, count: topBottleneck.affectedCaseCount }),
    });
  }

  // 2. Rework & Exception Loop Recommendation
  const reworkCount = performance?.reworkSummary?.reworkCaseCount ?? 0;
  if (reworkCount > 0) {
    const recId = `REC-REWORK-${deterministicSha16({ reworkCount, pct: performance.reworkSummary.reworkRatePct }).slice(0, 8).toUpperCase()}`;
    recs.push({
      recommendationId: recId,
      priorityRank: recs.length + 1,
      category: 'REWORK_ELIMINATION',
      domain: performance?.perspectiveId?.startsWith('P2P') ? 'P2P' : 'O2C',
      direction: 'OPERATIONAL_EFFICIENCY',
      suggestedActionType: 'REVIEW_REWORK_ROOT_CAUSES',
      title: `Reduce Repeat Blocks, Edits & Backflow Rework (${performance.reworkSummary.reworkRatePct}% of cases)`,
      targetProcessArea: 'STRUCTURAL_REWORK_MOTIFS',
      triggeringEvidenceSummary: `${reworkCount} case(s) incurred ${performance.reworkSummary.totalReworkTouches} rework touch(es) (~${performance.reworkSummary.estimatedReworkTouchHours}h estimated effort at ${performance.reworkSummary.assumedMinutesPerReworkTouch} min/touch).`,
      affectedCaseCount: reworkCount,
      sampleObjectIds: (ocDiscovery?.motifs?.selfLoops?.[0]?.sampleObjectIds || []).slice(0, 10),
      expectedOperationalEffect: `Cutting preventable mismatch edits by 40% is modeled to reclaim ~${Number((performance.reworkSummary.estimatedReworkTouchHours * 0.4).toFixed(1))}h internal effort per period.`,
      expectedFinancialRelevance: {
        status: 'ESTIMATED_CAPACITY_ONLY',
        primaryCurrency: 'EUR',
        observedVolumeAtRiskByCurrency: [],
        summaryFormatted: `Estimated rework capacity release (~${performance.reworkSummary.estimatedReworkTouchHours}h baseline; non-cash until redeployed)`,
      },
      implementationEffort: 'MEDIUM',
      ownerRole: 'AP/AR Team Lead',
      confidenceLevel: reworkCount >= 5 ? 'HIGH' : 'MEDIUM',
      assumptionsAndDisclosures: [
        `Work hours rely on ${performance.reworkSummary.assumedMinutesPerReworkTouch} min/touch assumption; update assumption in What-If Lab for local team rates.`,
      ],
      suggestedNextHumanStep: 'Review rework variants in Variant Explorer and verify whether vendor price/qty tolerances cause repeat INVOICE_BLOCKED touches.',
      governanceState: 'PROPOSED_FOR_HUMAN_REVIEW_ONLY',
      linkedFindingId: null,
      evidenceHash: deterministicSha16({ recId, reworkCount, touches: performance.reworkSummary.totalReworkTouches }),
    });
  }

  // 3. Conformance True Violations (3-Way Match, Overdue Collection, Unapproved Payments)
  const violatingRules = rules
    .filter((r) => r.trueViolationCount > 0)
    .sort((a, b) => b.trueViolationCount - a.trueViolationCount);
  for (const rule of violatingRules.slice(0, 2)) {
    const recId = `REC-CONF-${rule.ruleId}`;
    const affectedMoney = rule.trueViolationMoney || [];
    recs.push({
      recommendationId: recId,
      priorityRank: recs.length + 1,
      category: rule.domain === 'P2P' ? 'THREE_WAY_MATCH_CONTROL' : 'STATUTORY_CLOCK_DISCIPLINE',
      domain: rule.domain,
      direction: rule.domain === 'P2P' ? 'LOSS_PREVENTION' : 'ENTITLEMENT_READINESS',
      suggestedActionType: `REVIEW_CONFORMANCE_${rule.ruleId.replace(/[^A-Z0-9]/g, '_')}`,
      title: `Remediate Conformance Violations: ${rule.name}`,
      targetProcessArea: rule.ruleId,
      triggeringEvidenceSummary: `${rule.trueViolationCount} confirmed violation(s) out of ${rule.evaluableCount} evaluable records (${rule.compliancePct}% compliance; rule origin: ${rule.ruleOrigin}).`,
      affectedCaseCount: rule.trueViolationCount,
      sampleObjectIds: (rule.deviations || []).map((d) => d.objectId).slice(0, 10),
      expectedOperationalEffect: `Prevents unverified approvals, retroactive POs, or lost statutory entitlement evidentiary chain on affected documents.`,
      expectedFinancialRelevance: {
        status: 'OBSERVED_VIOLATION_VOLUME_NOT_REALIZED',
        primaryCurrency: affectedMoney[0]?.currency || 'EUR',
        observedVolumeAtRiskByCurrency: affectedMoney,
        summaryFormatted: `Affected document volume: ${formatSerializedMoneySummary(affectedMoney)} (requires human review & source verification)`,
      },
      implementationEffort: 'LOW',
      ownerRole: rule.domain === 'P2P' ? 'Procurement & AP Controller' : 'Credit & Collections Manager',
      confidenceLevel: rule.evaluableCount >= 5 ? 'HIGH' : 'MEDIUM',
      assumptionsAndDisclosures: [
        `Rule evaluation origin: ${rule.ruleOrigin}. Confirm internal SOP thresholds match default templates before policy enforcement.`,
      ],
      suggestedNextHumanStep: `Open rule ${rule.ruleId} deviations in Conformance tab and resolve top 5 exceptions with counterparty/GRN backup.`,
      governanceState: 'PROPOSED_FOR_HUMAN_REVIEW_ONLY',
      linkedFindingId: findings.find((f) => (f.evidenceObjectIds || []).some((id) => rule.deviations.some((d) => d.objectId === id)))?.findingId || null,
      evidenceHash: deterministicSha16({ recId, count: rule.trueViolationCount, ruleOrigin: rule.ruleOrigin }),
    });
  }

  // 4. Data Readiness / Statutory Clock Upgrade Recommendation
  const highGaps = (readiness?.gaps || []).filter((g) => g.severity === 'HIGH' || g.severity === 'CRITICAL');
  if (highGaps.length > 0) {
    const g = highGaps[0];
    const recId = `REC-DATA-${g.gapId}`;
    recs.push({
      recommendationId: recId,
      priorityRank: recs.length + 1,
      category: 'STATUTORY_CLOCK_DISCIPLINE',
      domain: 'CROSS',
      direction: 'EVIDENCE_QUALITY_UPGRADE',
      suggestedActionType: 'UPGRADE_SOURCE_TIMESTAMP_PROVENANCE',
      title: `Close Data Quality Gap: ${g.title}`,
      targetProcessArea: g.gapId,
      triggeringEvidenceSummary: g.detail,
      affectedCaseCount: g.affectedCount,
      sampleObjectIds: [],
      expectedOperationalEffect: 'Upgrades INSUFFICIENT_DATA / POSSIBLE_VIOLATION rows to deterministic verification and prevents accounting posting dates from masquerading as bank value dates.',
      expectedFinancialRelevance: {
        status: 'EVIDENCE_READINESS_PREREQUISITE',
        primaryCurrency: 'EUR',
        observedVolumeAtRiskByCurrency: [],
        summaryFormatted: 'Unlocks verified Ley 3/2004 and P2P 3-way match auditability (no direct monetary claim)',
      },
      implementationEffort: 'LOW',
      ownerRole: 'Accounting / Gestoría Data Steward',
      confidenceLevel: 'HIGH',
      assumptionsAndDisclosures: [
        'Upgrading clock inputs never fabricates missing legal eligibility automatically; records still undergo rule verification.',
      ],
      suggestedNextHumanStep: g.remediation,
      governanceState: 'PROPOSED_FOR_HUMAN_REVIEW_ONLY',
      linkedFindingId: null,
      evidenceHash: deterministicSha16({ recId, affectedCount: g.affectedCount }),
    });
  }

  // 5. Observational Candidate Driver Follow-up
  const strongDrivers = (diagnostics?.candidateDrivers || []).filter(
    (d) => d.classification === 'CANDIDATE_DRIVER_OBSERVATIONAL' && (d.liftRatio ?? 0) >= 1.5
  );
  if (strongDrivers.length > 0) {
    const drv = strongDrivers[0];
    const recId = `REC-DRV-${deterministicSha16(drv.driverId).slice(0, 8).toUpperCase()}`;
    recs.push({
      recommendationId: recId,
      priorityRank: recs.length + 1,
      category: 'BILLING_ACCELERATION',
      domain: performance?.perspectiveId?.startsWith('P2P') ? 'P2P' : 'O2C',
      direction: 'PROCESS_HYPOTHESIS_TESTING',
      suggestedActionType: 'INVESTIGATE_ASSOCIATIONAL_DRIVER',
      title: `Investigate Observational Driver: ${drv.factorLabel}`,
      targetProcessArea: drv.driverId,
      triggeringEvidenceSummary: drv.explanation,
      affectedCaseCount: drv.exposedOutcomeCount,
      sampleObjectIds: drv.sampleObjectIds.slice(0, 10),
      expectedOperationalEffect: `Cohort shows ${drv.liftRatio}x higher rate of ${drv.outcomeLabel}; confirming underlying root cause could curb outlier delays.`,
      expectedFinancialRelevance: {
        status: 'OBSERVATIONAL_HYPOTHESIS_NO_MONETARY_CLAIM',
        primaryCurrency: 'EUR',
        observedVolumeAtRiskByCurrency: [],
        summaryFormatted: 'Observational cohort association (requires domain validation before claiming financial upside)',
      },
      implementationEffort: 'LOW',
      ownerRole: 'Process Analyst / Gestoría Manager',
      confidenceLevel: drv.exposedCohortSize >= 8 ? 'MEDIUM' : 'LOW',
      assumptionsAndDisclosures: [
        'Marked ASSOCIATIONAL_OBSERVATION_ONLY: co-occurring cohort rates may reflect confounding mix effects.',
      ],
      suggestedNextHumanStep: 'Inspect linked counterparty/segment traces before changing operational SLA or credit rules.',
      governanceState: 'PROPOSED_FOR_HUMAN_REVIEW_ONLY',
      linkedFindingId: null,
      evidenceHash: deterministicSha16({ recId, driverId: drv.driverId, lift: drv.liftRatio }),
    });
  }

  return recs
    .map((r, idx) => attachProposalHelper({ ...r, priorityRank: idx + 1 }, tenantContext));
}

export function submitRecommendationToActionCenter({
  recommendation,
  actionCenter,
  tenantContext = null,
} = {}) {
  if (!recommendation || typeof recommendation.toGovernedActionProposal !== 'function') {
    const err = new Error('ERR_INVALID_PROCESS_RECOMMENDATION');
    err.code = 'ERR_INVALID_PROCESS_RECOMMENDATION';
    throw err;
  }
  if (!ActionCenter.isTrustedInstance(actionCenter)) {
    const err = new Error('ERR_UNTRUSTED_ACTION_CENTER_INSTANCE');
    err.code = 'ERR_UNTRUSTED_ACTION_CENTER_INSTANCE';
    throw err;
  }
  const proposal = recommendation.toGovernedActionProposal();
  return actionCenter.syncFromDecisions([proposal], tenantContext);
}
