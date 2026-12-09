// InvoiceGuard Financial Truth — Family 5: Process-Driven Financial Leakage Detectors
// Correlates Process Intelligence V1 structural variants, rework loops, approval bottlenecks, and conformance failures
// against reconstructed financial exposure strictly as CORRELATIONAL_PATTERN_NOT_CAUSAL (never causal claims).

import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  addMoneyMinorToMap,
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';
import { createTruthLeakageFinding } from './detector-utils.js';

export function runProcessDrivenLeakageDetectors({
  truthGraph,
  processIntelligenceV1 = null,
  priorFindings = [],
}) {
  const findings = [];
  if (!processIntelligenceV1 || !processIntelligenceV1.performance) return findings;

  const perf = processIntelligenceV1.performance;
  const conf = processIntelligenceV1.conformance;

  // Map existing commercial/duplicate/control findings by linked node/object ID for strict overlap intersection
  const findingsByObjId = new Map();
  for (const f of priorFindings) {
    if (f.detectionFamily === DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE) continue;
    for (const nid of f.relatedNodeIds || []) {
      if (!findingsByObjId.has(nid)) findingsByObjId.set(nid, []);
      findingsByObjId.get(nid).push(f);
    }
  }

  // PRC-01: Operational Process Variants Concentrated with Financial Discrepancy Findings
  for (const variant of perf.variants || []) {
    const objIds = variant.sampleObjectIds || [];
    const matchedFindings = [];
    const seenIds = new Set();
    for (const oid of objIds) {
      for (const f of findingsByObjId.get(oid) || []) {
        if (!seenIds.has(f.findingId)) {
          seenIds.add(f.findingId);
          matchedFindings.push(f);
        }
      }
    }
    if (matchedFindings.length >= 2) {
      const bucketByCur = new Map();
      for (const mf of matchedFindings) {
        if (mf.exposure.isCalculable && mf.exposure.currency && mf.exposure.amountMinor) {
          addMoneyMinorToMap(bucketByCur, mf.exposure.currency, BigInt(mf.exposure.amountMinor));
        }
      }
      for (const [cur, minor] of bucketByCur.entries()) {
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `PRC-01-${variant.variantId}-${cur}`,
            detectorId: 'PRC-01',
            detectionFamily: DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE,
            severity: FINDING_SEVERITY.MEDIUM,
            title: `Process variant ${variant.variantId} concentrates ${matchedFindings.length} financial anomalies (${formatMinorWithCurrency(minor, cur)})`,
            explanation: `Observed execution path "${variant.signature}" (${variant.caseCount} case(s), ${variant.sharePct}% share) co-occurs with ${matchedFindings.length} financial findings totaling ${formatMinorWithCurrency(minor, cur)}. Association does not prove variant caused the leakage.`,
            confidence: variant.caseCount >= 3 ? CONFIDENCE_LEVEL.MEDIUM_CORRELATED : CONFIDENCE_LEVEL.LOW_HEURISTIC,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS],
            relatedNodeIds: objIds,
            obligationAnchorId: `PRC-VARIANT-${variant.variantId}-${cur}`,
            currency: cur,
            amountMinor: minor,
            valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            epistemicMode: 'CORRELATIONAL_PATTERN_NOT_CAUSAL',
            formulaExpression: 'sum(distinct_findings_cooccurring_in_variant_cohort)',
            inputsSnapshot: { variantId: variant.variantId, signature: variant.signature, caseCount: variant.caseCount, findingIds: [...seenIds] },
            recommendedNextAction: 'Audit entry/exception controls along this specific workflow path in Process Workspace V1.',
            preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
          })
        );
      }
    }
  }

  // PRC-02: Rework Loops Associated with Duplicate or Corrected Invoices
  const reworkCases = perf.reworkSummary?.reworkCaseCount ?? 0;
  if (reworkCases > 0) {
    const reworkTraceIds = (processIntelligenceV1.perspectiveProjection?.traces || [])
      .filter((t) => t.reworkTouches > 0)
      .map((t) => t.objectId);
    const dupFindings = reworkTraceIds.flatMap((oid) =>
      (findingsByObjId.get(oid) || []).filter(
        (f) =>
          f.detectionFamily === DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS ||
          f.detectionFamily === DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES
      )
    );
    if (dupFindings.length > 0) {
      const f0 = dupFindings[0];
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PRC-02-REWORK-${reworkCases}`,
          detectorId: 'PRC-02',
          detectionFamily: DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Rework / block-edit loops co-occur with ${dupFindings.length} duplicate/commercial anomalies`,
          explanation: `${reworkCases} case(s) exhibit block/rework cycles (~${perf.reworkSummary.estimatedReworkTouchHours}h estimated effort) alongside ${dupFindings.length} duplicate or commercial discrepancy findings. Correlational pattern only.`,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          relatedNodeIds: reworkTraceIds,
          obligationAnchorId: `PRC-REWORK-${reworkCases}`,
          isCalculable: f0.exposure.isCalculable,
          currency: f0.exposure.currency,
          amountMinor: f0.exposure.amountMinor ? BigInt(f0.exposure.amountMinor) : null,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          epistemicMode: 'CORRELATIONAL_PATTERN_NOT_CAUSAL',
          formulaExpression: 'rework_overlap_sample_exposure_minor',
          inputsSnapshot: { reworkCases, overlappingFindingIds: dupFindings.map((d) => d.findingId) },
          recommendedNextAction: 'Tighten invoice intake validation rules so exceptions trigger vendor resubmission instead of manual overrides.',
          preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
        })
      );
    }
  }

  // PRC-03: Approval / Queue Bottlenecks Co-Occurring with Cross-Object Cascades or Financial Exposure
  for (const cascade of perf.cascades || []) {
    if ((cascade.coOccurringCases ?? 0) > 0 && (cascade.affectedMoney || []).length > 0) {
      const m = cascade.affectedMoney[0];
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PRC-03-${cascade.cascadeId}`,
          detectorId: 'PRC-03',
          detectionFamily: DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Process bottleneck cascade associated with ${m.formatted} at-risk volume (${cascade.coOccurringCases} cases)`,
          explanation: `${cascade.title}: ${cascade.comparisonNote} Observational cross-object timing association — not proof of causal damages.`,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          relatedNodeIds: cascade.sampleObjectIds || [],
          obligationAnchorId: `PRC-CASCADE-${cascade.cascadeId}`,
          currency: m.currency,
          amountMinor: BigInt(m.amountMinor),
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          epistemicMode: 'CORRELATIONAL_PATTERN_NOT_CAUSAL',
          formulaExpression: 'cascade_cohort_document_volume_minor',
          inputsSnapshot: { cascadeId: cascade.cascadeId, coOccurringCases: cascade.coOccurringCases, pearsonR: cascade.pearsonR },
          recommendedNextAction: 'Simulate queue wait reduction in Process Intelligence What-If Lab before reallocating approver capacity.',
          preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
        })
      );
    }
  }

  // PRC-04: Recurring Declarative Conformance Breaches Tied to Quantifiable Volume
  for (const rule of conf?.rules || []) {
    if (rule.trueViolationCount > 0 && (rule.trueViolationMoney || []).length > 0) {
      const m = rule.trueViolationMoney[0];
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PRC-04-${rule.ruleId}`,
          detectorId: 'PRC-04',
          detectionFamily: DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE,
          severity: rule.trueViolationCount >= 3 ? FINDING_SEVERITY.HIGH : FINDING_SEVERITY.MEDIUM,
          title: `Recurring conformance failure ${rule.ruleId} across ${rule.trueViolationCount} records (${m.formatted})`,
          explanation: `Declarative rule "${rule.name}" (${rule.ruleOrigin}) recorded ${rule.trueViolationCount} TRUE_VIOLATION cases out of ${rule.evaluableCount} evaluable documents totaling ${m.formatted}.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          relatedNodeIds: (rule.deviations || []).map((d) => d.objectId),
          obligationAnchorId: `PRC-CONF-${rule.ruleId}`,
          currency: m.currency,
          amountMinor: BigInt(m.amountMinor),
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          epistemicMode: 'POLICY_CONTROL_EXCEPTION',
          formulaExpression: 'sum(true_violation_document_gross_minor)',
          inputsSnapshot: { ruleId: rule.ruleId, ruleOrigin: rule.ruleOrigin, trueViolations: rule.trueViolationCount, compliancePct: rule.compliancePct },
          recommendedNextAction: 'Require strict pre-disbursement gate confirmation on every payment originating from non-conformant lifecycles.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  return findings;
}
