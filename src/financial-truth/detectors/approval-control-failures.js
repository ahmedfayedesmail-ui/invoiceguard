// InvoiceGuard Financial Truth — Family 3: Approval & Control Failures Detectors
// Covers CTL-01 Split Invoices/POs Circumventing Thresholds, CTL-02 Policy/Authority Limit Breach & Self-Approval,
// CTL-03 Premature Activity Before Required Approval Evidence, CTL-04 Unverified Supplier Bank-Detail (IBAN) Changes.

import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';
import {
  absDaysBetweenIso,
  createTruthLeakageFinding,
  daysBetweenIso,
  invoiceSettledAndCreditedSummary,
} from './detector-utils.js';

export function runApprovalControlFailureDetectors({ truthGraph, policyConfig = {} }) {
  const findings = [];
  const approvalThresholdMinor = BigInt(policyConfig.approvalThresholdMinor ?? 1_000_000n); // default 10,000.00
  const splitWindowDays = Number(policyConfig.splitThresholdWindowDays ?? 7);
  const hasApprovalSource = !truthGraph.coverageMatrix?.missingCategories?.includes(TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS);
  const hasSupplierMaster = !truthGraph.coverageMatrix?.missingCategories?.includes(TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER);

  const invoices = truthGraph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);

  // CTL-01: Split Invoices for Same Supplier Below Threshold Within Window Whose Sum >= Threshold
  const invBySupCur = new Map();
  for (const inv of invoices) {
    const supId = inv.attributes.supplierNodeId;
    const cur = inv.money?.currency;
    const gross = inv.money?.grossMinor ?? 0n;
    if (!supId || !cur || gross <= 0n || gross >= approvalThresholdMinor) continue;
    const key = `${supId}::${cur}`;
    if (!invBySupCur.has(key)) invBySupCur.set(key, []);
    invBySupCur.get(key).push(inv);
  }

  for (const [key, list] of invBySupCur.entries()) {
    if (list.length < 2) continue;
    const [supId, cur] = key.split('::');
    const sorted = [...list].sort((a, b) => String(a.attributes.issueDate || '').localeCompare(String(b.attributes.issueDate || '')));
    // Sliding cluster within splitWindowDays
    for (let i = 0; i < sorted.length; i++) {
      const cluster = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        const d = absDaysBetweenIso(sorted[i].attributes.issueDate, sorted[j].attributes.issueDate);
        if (d !== null && d <= splitWindowDays) cluster.push(sorted[j]);
      }
      if (cluster.length >= 2) {
        const total = cluster.reduce((acc, x) => acc + (x.money?.grossMinor ?? 0n), 0n);
        if (total >= approvalThresholdMinor) {
          const anchor = cluster[cluster.length - 1];
          const supNode = truthGraph.getNode(supId);
          findings.push(
            createTruthLeakageFinding({
              truthGraph,
              findingId: `CTL-01-${supId}-${cur}-${cluster[0].externalRef}`,
              detectorId: 'CTL-01',
              detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
              severity: FINDING_SEVERITY.HIGH,
              title: `Split invoices possibly circumventing ${formatMinorWithCurrency(approvalThresholdMinor, cur)} threshold (${cluster.length} docs totaling ${formatMinorWithCurrency(total, cur)})`,
              explanation: `${cluster.length} invoices for ${supNode?.attributes?.supplierName || supId} issued within ${splitWindowDays} days are each individually below ${formatMinorWithCurrency(approvalThresholdMinor, cur)} yet combine to ${formatMinorWithCurrency(total, cur)}.`,
              confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
              requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS],
              relatedNodeIds: [supId, ...cluster.map((c) => c.nodeId)],
              obligationAnchorId: anchor.nodeId,
              counterpartyId: supId,
              counterpartyName: supNode?.attributes?.supplierName,
              currency: cur,
              amountMinor: total,
              valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
              formulaExpression: 'sum(cluster_below_threshold_minor) >= approvalThresholdMinor',
              inputsSnapshot: {
                thresholdMinor: approvalThresholdMinor.toString(),
                windowDays: splitWindowDays,
                invoiceRefs: cluster.map((c) => c.externalRef),
                combinedMinor: total.toString(),
              },
              recommendedNextAction: 'Route combined obligation cluster for senior threshold sign-off before releasing payment.',
              preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
            })
          );
          break;
        }
      }
    }
  }

  // CTL-02 & CTL-03: Policy/Authority Breach, Self-Approval & Premature Activity Prior to Approval
  for (const inv of invoices) {
    const cur = inv.money?.currency;
    const gross = inv.money?.grossMinor ?? 0n;
    const supId = inv.attributes.supplierNodeId;
    const supNode = supId ? truthGraph.getNode(supId) : null;
    const appEdges = truthGraph.getIncomingEdges(inv.nodeId, TRUTH_EDGE_TYPE.APPROVES_DOCUMENT);
    const poEdges = truthGraph.getOutgoingEdges(inv.nodeId, TRUTH_EDGE_TYPE.MATCHES_PO);
    const approvals = appEdges.map((e) => truthGraph.getNode(e.sourceNodeId)).filter(Boolean);
    const sum = invoiceSettledAndCreditedSummary(truthGraph, inv.nodeId);

    // Check linked PO approvals as well
    const poApprovals = [];
    for (const pe of poEdges) {
      for (const pa of truthGraph.getIncomingEdges(pe.targetNodeId, TRUTH_EDGE_TYPE.APPROVES_DOCUMENT)) {
        const n = truthGraph.getNode(pa.sourceNodeId);
        if (n) poApprovals.push(n);
      }
    }
    const allApprovals = [...approvals, ...poApprovals];

    // CTL-02a: Approver policy limit exceeded or self-approval or rejected status
    for (const app of allApprovals) {
      const limitMinor = app.money?.grossMinor ?? null;
      const appCur = app.money?.currency || cur;
      const status = app.attributes.approvalStatus;
      const reqId = app.attributes.requesterId || inv.attributes.requesterId;
      const isSelfApproval = Boolean(reqId && app.attributes.approverId && String(reqId).trim().toLowerCase() === String(app.attributes.approverId).trim().toLowerCase());
      const limitExceeded = Boolean(limitMinor !== null && cur && appCur === cur && gross > limitMinor);

      if (status === 'REJECTED' || isSelfApproval || limitExceeded) {
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `CTL-02-${app.nodeId}-${inv.nodeId}`,
            detectorId: 'CTL-02',
            detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
            severity: status === 'REJECTED' ? FINDING_SEVERITY.CRITICAL : FINDING_SEVERITY.HIGH,
            title: `Approval control exception on ${inv.externalRef}: ${status === 'REJECTED' ? 'Rejected document active' : isSelfApproval ? 'Requester self-approval' : 'Approver limit exceeded'}`,
            explanation: `Approval ${app.externalRef} (${app.attributes.approverName || app.attributes.approverId || 'approver'}) on invoice ${inv.externalRef} violates policy: ${status === 'REJECTED' ? 'status is REJECTED' : isSelfApproval ? `requesterId matches approverId (${reqId})` : `amount ${formatMinorWithCurrency(gross, cur)} exceeds approver ceiling ${formatMinorWithCurrency(limitMinor, appCur)}`}.`,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
            relatedNodeIds: [app.nodeId, inv.nodeId, supId],
            obligationAnchorId: inv.nodeId,
            counterpartyId: supId,
            counterpartyName: supNode?.attributes?.supplierName,
            isCalculable: Boolean(cur && gross > 0n),
            currency: cur,
            amountMinor: gross,
            valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: status === 'REJECTED' || isSelfApproval ? 'invoice_gross_minor' : 'invoice_gross_minor - approver_limit_minor',
            inputsSnapshot: { status, isSelfApproval, limitExceeded, grossMinor: gross.toString(), limitMinor: limitMinor?.toString() ?? null },
            recommendedNextAction: 'Escalate for independent senior controller approval before allowing payment instruction execution.',
            preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
          })
        );
      }
    }

    // CTL-03a: Settlement or payment instruction BEFORE approval timestamp, or zero approval when approvals dataset exists
    if (allApprovals.length === 0 && hasApprovalSource && (sum.isSettled || sum.instructedMinor > 0n)) {
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `CTL-03-NOAPP-${inv.nodeId}`,
          detectorId: 'CTL-03',
          detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Payment activity without required approval evidence on ${inv.externalRef}`,
          explanation: `Invoice ${inv.externalRef} (${cur ? formatMinorWithCurrency(gross, cur) : '?'}) has scheduled or executed payment records despite APPROVAL_RECORDS containing zero approved workflow entries for this document or its PO.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS],
          relatedNodeIds: [inv.nodeId, ...sum.paymentTxIds, supId],
          obligationAnchorId: inv.nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          isCalculable: Boolean(cur && gross > 0n),
          currency: cur,
          amountMinor: gross,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'unapproved_obligation_gross_minor',
          inputsSnapshot: { approvalCount: 0, paymentTxCount: sum.paymentTxIds.length },
          recommendedNextAction: 'Halt further settlement and obtain documented budget-owner approval.',
          preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
        })
      );
    } else if (approvals.length > 0) {
      const latestApp = approvals[approvals.length - 1];
      for (const ptxId of sum.paymentTxIds) {
        const ptx = truthGraph.getNode(ptxId);
        const diff = daysBetweenIso(latestApp.attributes.approvedAt, ptx?.attributes?.effectivePayDate);
        if (diff !== null && diff < 0) {
          findings.push(
            createTruthLeakageFinding({
              truthGraph,
              findingId: `CTL-03-PREAPP-${ptxId}`,
              detectorId: 'CTL-03',
              detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
              severity: FINDING_SEVERITY.HIGH,
              title: `Disbursement (${ptx.attributes.effectivePayDate}) occurred ${Math.abs(diff).toFixed(0)}d before approval (${latestApp.attributes.approvedAt})`,
              explanation: `Payment transaction ${ptx.externalRef} settled invoice ${inv.externalRef} prior to recorded approval ${latestApp.externalRef}.`,
              confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
              requiredCategories: [TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS],
              relatedNodeIds: [ptxId, inv.nodeId, latestApp.nodeId, supId],
              obligationAnchorId: inv.nodeId,
              counterpartyId: supId,
              counterpartyName: supNode?.attributes?.supplierName,
              isCalculable: Boolean(ptx.money?.currency && ptx.money?.grossMinor),
              currency: ptx.money?.currency,
              amountMinor: ptx.money?.grossMinor,
              valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
              formulaExpression: 'premature_payment_gross_minor',
              inputsSnapshot: { payDate: ptx.attributes.effectivePayDate, approvedAt: latestApp.attributes.approvedAt },
              recommendedNextAction: 'Investigate retroactive approval sequencing override with treasury and AP.',
              preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
            })
          );
        }
      }
    }

    // CTL-03b: Retroactive PO (PO issueDate strictly AFTER supplier invoice issueDate)
    for (const pe of poEdges) {
      const po = truthGraph.getNode(pe.targetNodeId);
      const poDaysAfter = daysBetweenIso(inv.attributes.issueDate, po?.attributes?.issueDate);
      if (poDaysAfter !== null && poDaysAfter > 0) {
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `CTL-03-RETROPO-${inv.nodeId}-${po.nodeId}`,
            detectorId: 'CTL-03',
            detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
            severity: FINDING_SEVERITY.MEDIUM,
            title: `Retroactive PO ${po.externalRef} raised ${poDaysAfter.toFixed(0)}d after invoice ${inv.externalRef}`,
            explanation: `PO ${po.externalRef} issue date (${po.attributes.issueDate}) post-dates supplier invoice ${inv.externalRef} (${inv.attributes.issueDate}), bypassing pre-commitment spending control.`,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
            relatedNodeIds: [inv.nodeId, po.nodeId, supId],
            obligationAnchorId: inv.nodeId,
            counterpartyId: supId,
            counterpartyName: supNode?.attributes?.supplierName,
            isCalculable: Boolean(cur && gross > 0n),
            currency: cur,
            amountMinor: gross,
            valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: 'retroactive_po_invoice_gross_minor',
            inputsSnapshot: { poDate: po.attributes.issueDate, invDate: inv.attributes.issueDate, daysAfter: poDaysAfter },
            recommendedNextAction: 'Require procurement compliance review confirming goods/services were legitimately authorized.',
            preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
          })
        );
      }
    }
  }

  // CTL-04: Supplier Bank-Detail (IBAN) Change Without Independent Verification Evidence
  for (const sup of truthGraph.getNodesByType(TRUTH_NODE_TYPE.SUPPLIER)) {
    const a = sup.attributes;
    const hasChange = Boolean(a.previousIbanNormalized && a.ibanNormalized && a.previousIbanNormalized !== a.ibanNormalized);
    const unverifiedChange = hasChange && (a.bankChangeVerified !== true || !a.bankChangeVerificationRef);

    // Also scan linked invoices or payments whose beneficiary IBAN deviates from verified supplier master IBAN
    const masterIban = a.ibanNormalized;
    const deviatingDocs = [];
    for (const inv of invoices.filter((i) => i.attributes.supplierNodeId === sup.nodeId)) {
      const bIban = inv.attributes.beneficiaryIbanNormalized;
      if (masterIban && bIban && bIban !== masterIban) {
        deviatingDocs.push({ doc: inv, docIban: bIban });
      }
    }
    for (const ptx of truthGraph.getNodesByType(TRUTH_NODE_TYPE.PAYMENT_TRANSACTION).filter((p) => p.attributes.supplierNodeId === sup.nodeId)) {
      const bIban = ptx.attributes.beneficiaryIbanNormalized;
      if (masterIban && bIban && bIban !== masterIban) {
        deviatingDocs.push({ doc: ptx, docIban: bIban });
      }
    }

    if (unverifiedChange || deviatingDocs.length > 0) {
      const exposureDocs = invoices.filter((i) => i.attributes.supplierNodeId === sup.nodeId);
      const primaryInv = deviatingDocs[0]?.doc || exposureDocs[0] || null;
      const cur = primaryInv?.money?.currency || null;
      const amt = primaryInv?.money?.grossMinor ?? null;

      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `CTL-04-${sup.nodeId}`,
          detectorId: 'CTL-04',
          detectionFamily: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
          severity: FINDING_SEVERITY.CRITICAL,
          title: `Unverified supplier bank IBAN change or mismatch for ${a.supplierName || sup.externalRef}`,
          explanation: unverifiedChange
            ? `Supplier ${a.supplierName || sup.externalRef} changed IBAN from ${a.previousIbanNormalized} to ${a.ibanNormalized} (${a.bankChangeDate || 'date unspecified'}) without independent bank verification evidence (bankChangeVerified=${String(a.bankChangeVerified)}, proofRef=${a.bankChangeVerificationRef || 'NONE'}).`
            : `Document(s) [${deviatingDocs.map((d) => `${d.doc.externalRef}:${d.docIban}`).join(', ')}] specify a beneficiary IBAN differing from supplier master IBAN ${masterIban}.`,
          confidence: hasSupplierMaster ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS],
          relatedNodeIds: [sup.nodeId, ...deviatingDocs.map((d) => d.doc.nodeId), ...(primaryInv ? [primaryInv.nodeId] : [])],
          obligationAnchorId: primaryInv?.nodeId || sup.nodeId,
          counterpartyId: sup.nodeId,
          counterpartyName: a.supplierName,
          counterpartyTaxId: a.taxId,
          isCalculable: Boolean(cur && amt !== null),
          currency: cur,
          amountMinor: amt,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'at_risk_payable_gross_minor',
          inputsSnapshot: { masterIban, previousIban: a.previousIbanNormalized, verified: a.bankChangeVerified, ref: a.bankChangeVerificationRef },
          recommendedNextAction: 'Freeze all scheduled payments to this vendor immediately and perform out-of-band callback/signed bank certificate verification.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  return findings;
}
