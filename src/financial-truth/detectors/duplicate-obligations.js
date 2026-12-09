// InvoiceGuard Financial Truth — Family 1: Duplicate & Repeated Obligations Detectors
// Covers DUP-01 Exact Duplicate, DUP-02 Near-Duplicate/OCR Transposition, DUP-03 Alias-Hidden Duplicate,
// DUP-04 Repeated Payment Against Same Obligation, DUP-05 Cross-Source Duplicate Submission.

import { normalizeDocRef } from '../../domain/identity-correlation.js';
import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  isNearTransposedDocNumber,
  RESOLUTION_METHOD,
  AMBIGUITY_STATE,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';
import {
  absDaysBetweenIso,
  compactRef,
  createTruthLeakageFinding,
  getSupplierAliasCluster,
  invoiceSettledAndCreditedSummary,
} from './detector-utils.js';

export function runDuplicateObligationDetectors({ truthGraph, policyConfig = {} }) {
  const findings = [];
  const nearWindowDays = Number(policyConfig.nearDuplicateWindowDays ?? 21);
  const invoices = truthGraph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);

  const flaggedPairKeys = new Set();
  const addPairFlag = (a, b) => {
    const key = [a, b].sort().join('::');
    if (flaggedPairKeys.has(key)) return false;
    flaggedPairKeys.add(key);
    return true;
  };

  // Precompute supplier clusters (including HAS_ALIAS and CANDIDATE_ALIAS_OF)
  const clusterIdBySup = new Map();
  let clusterIdx = 0;
  for (const sup of truthGraph.getNodesByType(TRUTH_NODE_TYPE.SUPPLIER)) {
    if (clusterIdBySup.has(sup.nodeId)) continue;
    clusterIdx++;
    const cid = `CLUS-${clusterIdx}`;
    for (const member of getSupplierAliasCluster(truthGraph, sup.nodeId)) {
      clusterIdBySup.set(member, cid);
    }
  }

  // Pairwise deterministic & candidate duplicate scan across INVOICE nodes
  for (let i = 0; i < invoices.length; i++) {
    for (let j = i + 1; j < invoices.length; j++) {
      const invA = invoices[i];
      const invB = invoices[j];
      const supA = invA.attributes.supplierNodeId;
      const supB = invB.attributes.supplierNodeId;
      const sameSupplier = Boolean(supA && supB && supA === supB);
      const sameAliasCluster = Boolean(
        !sameSupplier &&
          supA &&
          supB &&
          clusterIdBySup.get(supA) &&
          clusterIdBySup.get(supA) === clusterIdBySup.get(supB)
      );

      const curA = invA.money?.currency;
      const curB = invB.money?.currency;
      const grossA = invA.money?.grossMinor ?? 0n;
      const grossB = invB.money?.grossMinor ?? 0n;
      if (!curA || curA !== curB || grossA <= 0n || grossB <= 0n) continue;

      const refA = compactRef(invA.attributes.normalizedDocRef || invA.externalRef);
      const refB = compactRef(invB.attributes.normalizedDocRef || invB.externalRef);
      const exactRef = Boolean(refA && refB && refA === refB);
      const exactAmount = grossA === grossB;
      const nearCheck = !exactRef && refA && refB ? isNearTransposedDocNumber(invA.externalRef, invB.externalRef) : { match: false };
      const dayDelta = absDaysBetweenIso(invA.attributes.issueDate, invB.attributes.issueDate);

      const sumA = invoiceSettledAndCreditedSummary(truthGraph, invA.nodeId);
      const sumB = invoiceSettledAndCreditedSummary(truthGraph, invB.nodeId);
      const bothPaid = sumA.isSettled && sumB.isSettled;
      const onePaid = sumA.isSettled || sumB.isSettled;

      // DUP-01: Exact duplicate invoice on same supplier
      if (sameSupplier && exactRef && exactAmount) {
        if (!addPairFlag(invA.nodeId, invB.nodeId)) continue;
        truthGraph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.POTENTIAL_DUPLICATE_OF,
          sourceNodeId: invB.nodeId,
          targetNodeId: invA.nodeId,
          resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
          matchingEvidence: `Exact duplicate ref "${invA.externalRef}" & amount ${formatMinorWithCurrency(grossA, curA)}`,
        });
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `DUP-01-${invB.nodeId}`,
            detectorId: 'DUP-01',
            detectionFamily: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
            severity: bothPaid ? FINDING_SEVERITY.CRITICAL : FINDING_SEVERITY.HIGH,
            title: `Exact duplicate supplier invoice: ${invA.externalRef} (${formatMinorWithCurrency(grossA, curA)})`,
            explanation: `Two distinct invoice submissions (${invA.externalRef} and ${invB.externalRef}) for ${invA.attributes.supplierName || supA} carry identical normalized invoice number and exact amount ${formatMinorWithCurrency(grossA, curA)}. ${bothPaid ? 'Settlement records exist on both entries.' : onePaid ? 'One entry is already settled; hold the second entry immediately.' : 'Neither has been settled yet — prevent double payout.'}`,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS],
            relatedNodeIds: [invA.nodeId, invB.nodeId, supA, ...sumA.paymentTxIds, ...sumB.paymentTxIds],
            obligationAnchorId: invB.nodeId,
            counterpartyId: supA,
            counterpartyName: invA.attributes.supplierName,
            counterpartyTaxId: invA.attributes.taxId,
            currency: curA,
            amountMinor: grossB,
            valueCategory: bothPaid
              ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
              : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: 'duplicate_gross_minor',
            inputsSnapshot: { refA: invA.externalRef, refB: invB.externalRef, grossMinor: grossA.toString(), bothPaid, onePaid },
            recommendedNextAction: bothPaid
              ? 'Verify double payout in bank statement and issue supplier debit/refund claim.'
              : 'Place immediate pre-disbursement hold on duplicate submission before next payment run.',
            preDisbursementSignal: bothPaid ? 'HOLD_FOR_HUMAN_REVIEW' : 'HOLD_FOR_HUMAN_REVIEW',
          })
        );
        continue;
      }

      // DUP-03: Supplier alias hiding duplicate obligation across two vendor IDs sharing Tax ID / IBAN / stem
      if (sameAliasCluster && exactAmount && (exactRef || nearCheck.match || (dayDelta !== null && dayDelta <= nearWindowDays))) {
        if (!addPairFlag(invA.nodeId, invB.nodeId)) continue;
        truthGraph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.POTENTIAL_DUPLICATE_OF,
          sourceNodeId: invB.nodeId,
          targetNodeId: invA.nodeId,
          resolutionMethod: RESOLUTION_METHOD.CANDIDATE_NAME_SIMILARITY,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          ambiguityState: AMBIGUITY_STATE.CANDIDATE_CORRELATED,
          matchingEvidence: `Duplicate obligation across linked vendor alias pair (${supA} <-> ${supB})`,
        });
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `DUP-03-${invB.nodeId}`,
            detectorId: 'DUP-03',
            detectionFamily: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
            severity: bothPaid ? FINDING_SEVERITY.CRITICAL : FINDING_SEVERITY.HIGH,
            title: `Cross-alias duplicate obligation across ${invA.attributes.supplierName || supA} & ${invB.attributes.supplierName || supB}`,
            explanation: `Invoices ${invA.externalRef} (vendor ${supA}) and ${invB.externalRef} (vendor ${supB}) bill identical amount ${formatMinorWithCurrency(grossA, curA)} across linked supplier alias records (${exactRef ? 'identical doc ref' : nearCheck.match ? nearCheck.mechanism : `${dayDelta?.toFixed(0) ?? '?'}d apart`}).`,
            confidence: exactRef ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS],
            relatedNodeIds: [invA.nodeId, invB.nodeId, supA, supB],
            obligationAnchorId: invB.nodeId,
            counterpartyId: supA,
            counterpartyName: invA.attributes.supplierName,
            counterpartyTaxId: invA.attributes.taxId,
            currency: curA,
            amountMinor: grossB,
            valueCategory: bothPaid
              ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
              : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: 'alias_duplicate_gross_minor',
            inputsSnapshot: { supA, supB, refA: invA.externalRef, refB: invB.externalRef, exactRef, dayDelta },
            recommendedNextAction: 'Consolidate vendor alias cluster review and block settlement pending confirmation of separate economic deliveries.',
            preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
          })
        );
        continue;
      }

      // DUP-02: Near-duplicate invoice on same supplier (OCR/transposed number OR exact amount within window)
      if (sameSupplier && exactAmount && (nearCheck.match || (dayDelta !== null && dayDelta <= nearWindowDays && refA !== refB))) {
        if (!addPairFlag(invA.nodeId, invB.nodeId)) continue;
        truthGraph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.POTENTIAL_DUPLICATE_OF,
          sourceNodeId: invB.nodeId,
          targetNodeId: invA.nodeId,
          resolutionMethod: nearCheck.match ? RESOLUTION_METHOD.NORMALIZED_DOC_REF : RESOLUTION_METHOD.CANDIDATE_AMOUNT_WINDOW_CORRELATION,
          confidence: nearCheck.match ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          ambiguityState: AMBIGUITY_STATE.CANDIDATE_CORRELATED,
          matchingEvidence: nearCheck.match
            ? `Near/transposed doc number (${invA.externalRef} vs ${invB.externalRef}, ${nearCheck.mechanism})`
            : `Same vendor & exact amount ${formatMinorWithCurrency(grossA, curA)} within ${dayDelta?.toFixed(0)}d`,
        });
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `DUP-02-${invB.nodeId}`,
            detectorId: 'DUP-02',
            detectionFamily: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
            severity: bothPaid ? FINDING_SEVERITY.CRITICAL : FINDING_SEVERITY.HIGH,
            title: `Near-duplicate invoice: ${invB.externalRef} mirrors ${invA.externalRef} (${formatMinorWithCurrency(grossA, curA)})`,
            explanation: `Supplier ${invA.attributes.supplierName || supA} billed identical ${formatMinorWithCurrency(grossA, curA)} across ${invA.externalRef} (${invA.attributes.issueDate || '?'}) and ${invB.externalRef} (${invB.attributes.issueDate || '?'})${nearCheck.match ? ` with OCR/transposed reference (${nearCheck.mechanism})` : ` within ${dayDelta?.toFixed(0) ?? '?'} days`}.`,
            confidence: nearCheck.match ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.RECEIPTS],
            relatedNodeIds: [invA.nodeId, invB.nodeId, supA],
            obligationAnchorId: invB.nodeId,
            counterpartyId: supA,
            counterpartyName: invA.attributes.supplierName,
            counterpartyTaxId: invA.attributes.taxId,
            currency: curA,
            amountMinor: grossB,
            valueCategory: bothPaid
              ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
              : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: 'near_duplicate_gross_minor',
            inputsSnapshot: { refA: invA.externalRef, refB: invB.externalRef, nearMechanism: nearCheck.mechanism || 'AMOUNT_WINDOW', dayDelta },
            recommendedNextAction: 'Inspect underlying invoice PDFs/receipts to verify two distinct shipments before authorizing disbursement.',
            preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
          })
        );
      }
    }
  }

  // DUP-04: Repeated payment against the same economic obligation (sum settled > netObligationMinor)
  for (const inv of invoices) {
    const sum = invoiceSettledAndCreditedSummary(truthGraph, inv.nodeId);
    if (!sum.currency) continue;
    const settledEffective = sum.paidTxMinor > sum.bankSettledMinor ? sum.paidTxMinor : sum.bankSettledMinor;
    const multipleTxs = sum.paymentTxIds.length > 1 || sum.bankNodeIds.length > 1;
    if (settledEffective > sum.netObligationMinor && (multipleTxs || sum.paymentTxIds.length + sum.bankNodeIds.length >= 2)) {
      const overpaidMinor = settledEffective - sum.netObligationMinor;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `DUP-04-${inv.nodeId}`,
          detectorId: 'DUP-04',
          detectionFamily: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
          severity: FINDING_SEVERITY.CRITICAL,
          title: `Repeated payment on obligation ${inv.externalRef}: ${formatMinorWithCurrency(overpaidMinor, sum.currency)} over-settled`,
          explanation: `Multiple payment/bank settlements totaling ${formatMinorWithCurrency(settledEffective, sum.currency)} settled invoice ${inv.externalRef} against net payable ${formatMinorWithCurrency(sum.netObligationMinor, sum.currency)}.`,
          confidence: sum.isBankReconciled ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS],
          relatedNodeIds: [inv.nodeId, inv.attributes.supplierNodeId, ...sum.paymentTxIds, ...sum.bankNodeIds],
          obligationAnchorId: inv.nodeId,
          counterpartyId: inv.attributes.supplierNodeId,
          counterpartyName: inv.attributes.supplierName,
          counterpartyTaxId: inv.attributes.taxId,
          currency: sum.currency,
          amountMinor: overpaidMinor,
          valueCategory: sum.isBankReconciled
            ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
            : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'max(paidTxMinor, bankSettledMinor) - netObligationMinor',
          inputsSnapshot: {
            grossMinor: sum.grossMinor.toString(),
            creditedMinor: sum.creditedMinor.toString(),
            paidTxMinor: sum.paidTxMinor.toString(),
            bankSettledMinor: sum.bankSettledMinor.toString(),
            overpaidMinor: overpaidMinor.toString(),
          },
          recommendedNextAction: 'Reconcile multiple disbursements against bank statement and initiate vendor recovery or future offset.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  // DUP-05: Cross-source duplicate liability submissions (e.g. multiple distinct AP_LEDGER open vouchers citing the same invoice)
  const apLedgerEntries = truthGraph
    .getNodesByType(TRUTH_NODE_TYPE.LEDGER_ENTRY)
    .filter((l) => l.attributes.ledgerCategory === TRUTH_SOURCE_CATEGORY.AP_LEDGER);
  const ledgerBySupInv = new Map();
  for (const le of apLedgerEntries) {
    const invRef = normalizeDocRef(le.attributes.invoiceRef);
    const supId = le.attributes.supplierNodeId || 'ANY';
    if (!invRef) continue;
    const key = `${supId}::${invRef}`;
    if (!ledgerBySupInv.has(key)) ledgerBySupInv.set(key, []);
    ledgerBySupInv.get(key).push(le);
  }
  for (const [key, list] of ledgerBySupInv.entries()) {
    const distinctVouchers = new Set(list.map((l) => l.attributes.voucherRef || l.externalRef));
    if (list.length > 1 && distinctVouchers.size > 1) {
      const first = list[0];
      const dup = list[1];
      if (!first.money?.currency || !dup.money?.currency || first.money.currency !== dup.money.currency) continue;
      const dupAmt = dup.money.grossMinor ?? dup.money.openMinor ?? 0n;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `DUP-05-${dup.nodeId}`,
          detectorId: 'DUP-05',
          detectionFamily: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
          severity: FINDING_SEVERITY.HIGH,
          title: `Duplicate AP ledger voucher posting for invoice ${first.attributes.invoiceRef} (${key.split('::')[0]})`,
          explanation: `${list.length} distinct AP subledger entries (${[...distinctVouchers].join(', ')}) book liability for the same supplier invoice reference ${first.attributes.invoiceRef}.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.AP_LEDGER, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: list.map((x) => x.nodeId),
          obligationAnchorId: list[0].nodeId,
          counterpartyId: first.attributes.supplierNodeId,
          counterpartyName: null,
          currency: first.money.currency,
          amountMinor: dupAmt,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'duplicate_ledger_voucher_minor',
          inputsSnapshot: { vouchers: [...distinctVouchers], invoiceRef: first.attributes.invoiceRef },
          recommendedNextAction: 'Freeze open AP balance on duplicate voucher and reverse redundant AP posting.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  return findings;
}
