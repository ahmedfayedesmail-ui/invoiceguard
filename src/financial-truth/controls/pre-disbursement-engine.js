// InvoiceGuard Financial Truth — Pre-Disbursement Control Decision Layer
// Evaluates pending/unsettled invoices and scheduled payment instructions BEFORE funds leave the bank,
// emitting deterministic governance outcomes without executing live bank or ERP mutations.

import { ActionCenter } from '../../actions/action-center.js';
import { formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  DETECTION_FAMILY,
  PRE_DISBURSEMENT_OUTCOME,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
} from '../contracts.js';
import { invoiceSettledAndCreditedSummary } from '../detectors/detector-utils.js';

export function evaluatePreDisbursementControls({
  truthGraph,
  findings = [],
  cases = [],
  tenantContext,
  actionCenter = null,
} = {}) {
  const controls = [];
  const invoices = truthGraph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);
  const missingCats = new Set(truthGraph.coverageMatrix?.missingCategories || []);
  const criticalSourceGaps = [
    TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS,
    TRUTH_SOURCE_CATEGORY.RECEIPTS,
    TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS,
  ].filter((c) => missingCats.has(c));

  const findingsByNode = new Map();
  for (const f of findings) {
    for (const nid of f.relatedNodeIds || []) {
      if (!findingsByNode.has(nid)) findingsByNode.set(nid, []);
      findingsByNode.get(nid).push(f);
    }
  }
  const caseByFinding = new Map();
  for (const c of cases) {
    for (const fid of c.findingIds || []) {
      caseByFinding.set(fid, c);
    }
  }

  for (const inv of invoices) {
    const sum = invoiceSettledAndCreditedSummary(truthGraph, inv.nodeId);
    const cur = sum.currency || tenantContext.baseCurrency || 'EUR';
    const remainingPayable =
      sum.netObligationMinor > sum.paidTxMinor ? sum.netObligationMinor - sum.paidTxMinor : 0n;

    // Inspect pending instructions or unpaid / partially unpaid payables prior to final bank settlement
    const isPendingOrUnpaid = remainingPayable > 0n || sum.instructedMinor > sum.paidTxMinor;
    if (!isPendingOrUnpaid) continue;

    const supId = inv.attributes.supplierNodeId;
    const directFindings = findingsByNode.get(inv.nodeId) || [];
    const supIbanFindings = (supId ? findingsByNode.get(supId) || [] : []).filter(
      (f) => f.detectorId === 'CTL-04'
    );
    const matchingFindings = [...new Set([...directFindings, ...supIbanFindings])];

    const linkedCases = [
      ...new Set(matchingFindings.map((f) => caseByFinding.get(f.findingId)).filter(Boolean)),
    ];

    let outcome = PRE_DISBURSEMENT_OUTCOME.NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA;
    const holdSignals = matchingFindings.filter((f) => f.preDisbursementSignal === 'HOLD_FOR_HUMAN_REVIEW');
    const approvalSignals = matchingFindings.filter((f) => f.preDisbursementSignal === 'APPROVAL_REVIEW_REQUIRED');
    const evidenceSignals = matchingFindings.filter((f) => f.preDisbursementSignal === 'ADDITIONAL_EVIDENCE_REQUIRED');

    if (holdSignals.length > 0) {
      outcome = PRE_DISBURSEMENT_OUTCOME.HOLD_FOR_HUMAN_REVIEW;
    } else if (approvalSignals.length > 0) {
      outcome = PRE_DISBURSEMENT_OUTCOME.APPROVAL_REVIEW_REQUIRED;
    } else if (evidenceSignals.length > 0 || (remainingPayable >= 100000n && criticalSourceGaps.length >= 2)) {
      outcome = PRE_DISBURSEMENT_OUTCOME.ADDITIONAL_EVIDENCE_REQUIRED;
    }

    const instrEdges = truthGraph.getIncomingEdges(inv.nodeId, TRUTH_EDGE_TYPE.INSTRUCTS_PAYMENT_FOR);
    const instrIds = instrEdges.map((e) => e.sourceNodeId);

    const controlId = `CTRL-PAY-${inv.nodeId}`;
    const reasoning =
      matchingFindings.length > 0
        ? matchingFindings.map((f) => `[${f.detectorId}] ${f.title}`).join(' | ')
        : criticalSourceGaps.length > 0
          ? `No direct conflict detected across loaded files, though missing categories [${criticalSourceGaps.join(', ')}] prevent full 3-way & approval certification.`
          : 'No anomaly or control breach observed across PO, receipt, approval, and ledger checks.';

    controls.push({
      controlId,
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId || null,
      clientWorkspaceId: truthGraph.clientWorkspaceId || tenantContext.tenantId,
      targetInvoiceNodeId: inv.nodeId,
      targetInvoiceRef: inv.externalRef,
      scheduledInstructionIds: instrIds,
      supplierNodeId: supId,
      supplierName: inv.attributes.supplierName || null,
      currency: cur,
      grossPayableMinor: remainingPayable.toString(),
      grossPayableFormatted: formatMinorWithCurrency(remainingPayable, cur),
      recommendedOutcome: outcome,
      reviewStatus: outcome === PRE_DISBURSEMENT_OUTCOME.NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA ? 'AUTO_CLEARED_ADVISORY' : 'PENDING_HUMAN_REVIEW',
      triggeringFindingIds: matchingFindings.map((f) => f.findingId),
      triggeringCaseIds: linkedCases.map((c) => c.caseId),
      detectionFamilies: [...new Set(matchingFindings.map((f) => f.detectionFamily))],
      missingCoverageCategories: criticalSourceGaps,
      reasoning,
      evidenceHashes: linkedCases.map((c) => c.evidenceHash),
      externalSystemEffect: 'NONE_ADVISORY_GOVERNANCE_ONLY',
      paymentExecutionBlockedExternally: false,
      advisoryNotice:
        'InvoiceGuard does NOT initiate transfers or block external ERP/bank runs directly; export or act via human-approved treasury workflow.',
    });
  }

  const orderRank = {
    [PRE_DISBURSEMENT_OUTCOME.HOLD_FOR_HUMAN_REVIEW]: 4,
    [PRE_DISBURSEMENT_OUTCOME.APPROVAL_REVIEW_REQUIRED]: 3,
    [PRE_DISBURSEMENT_OUTCOME.ADDITIONAL_EVIDENCE_REQUIRED]: 2,
    [PRE_DISBURSEMENT_OUTCOME.NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA]: 1,
  };
  controls.sort((a, b) => (orderRank[b.recommendedOutcome] ?? 0) - (orderRank[a.recommendedOutcome] ?? 0));

  if (actionCenter && ActionCenter.isTrustedInstance(actionCenter)) {
    return actionCenter.registerPreDisbursementControls(controls, tenantContext);
  }
  return controls;
}
