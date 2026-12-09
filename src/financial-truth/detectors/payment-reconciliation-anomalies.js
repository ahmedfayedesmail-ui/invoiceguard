// InvoiceGuard Financial Truth — Family 4: Payment & Reconciliation Anomalies Detectors
// Covers PAY-01 Unallocated Payments, PAY-02 Partial/Excess Payments, PAY-03 Currency Mismatches,
// PAY-04 Conflicting Payment References, PAY-05 Orphan Payments/Bank Outflows, PAY-06 Timing & Round-Sum Signals.

import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';
import { createTruthLeakageFinding, invoiceSettledAndCreditedSummary } from './detector-utils.js';

function isWeekendIso(isoStr) {
  if (!isoStr || String(isoStr).length < 10) return false;
  const ms = Date.parse(`${String(isoStr).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(ms)) return false;
  const day = new Date(ms).getUTCDay();
  return day === 0 || day === 6;
}

export function runPaymentReconciliationDetectors({ truthGraph, policyConfig = {} }) {
  const findings = [];
  const paymentTxs = truthGraph.getNodesByType(TRUTH_NODE_TYPE.PAYMENT_TRANSACTION);
  const bankStmts = truthGraph.getNodesByType(TRUTH_NODE_TYPE.BANK_STATEMENT_TRANSACTION);
  const invoices = truthGraph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);

  // PAY-01 & PAY-05: Unallocated Payments & Payments Lacking Invoice / Ledger Linkage
  for (const ptx of paymentTxs) {
    const cur = ptx.money?.currency;
    const gross = ptx.money?.grossMinor ?? 0n;
    if (!cur || gross <= 0n) continue;

    const settles = truthGraph.getOutgoingEdges(ptx.nodeId, TRUTH_EDGE_TYPE.SETTLES_OBLIGATION);
    const resolvedSettles = settles.filter((e) => !e.metadata?.crossCurrencyMismatch && e.money?.currency === cur);
    const allocatedMinor = resolvedSettles.reduce((acc, e) => acc + (e.money?.amountMinor ?? 0n), 0n);
    const supId = ptx.attributes.supplierNodeId;
    const supNode = supId ? truthGraph.getNode(supId) : null;

    if (settles.length === 0) {
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-05-TX-${ptx.nodeId}`,
          detectorId: 'PAY-05',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Unlinked supplier payment transaction ${ptx.externalRef} (${formatMinorWithCurrency(gross, cur)})`,
          explanation: `Payment transaction ${ptx.externalRef} disbursed ${formatMinorWithCurrency(gross, cur)} without deterministic linkage to any supplier invoice or ambiguous-match resolution.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.AP_LEDGER],
          relatedNodeIds: [ptx.nodeId, supId],
          obligationAnchorId: ptx.nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          currency: cur,
          amountMinor: gross,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'unlinked_payment_tx_gross_minor',
          inputsSnapshot: { paymentTxId: ptx.externalRef, grossMinor: gross.toString() },
          recommendedNextAction: 'Obtain vendor invoice remittance proof or verify why disbursement exited without an AP obligation.',
          preDisbursementSignal: 'ADDITIONAL_EVIDENCE_REQUIRED',
        })
      );
    } else if (gross > allocatedMinor) {
      const unallocMinor = gross - allocatedMinor;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-01-${ptx.nodeId}`,
          detectorId: 'PAY-01',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Partially unallocated supplier payment ${ptx.externalRef}: ${formatMinorWithCurrency(unallocMinor, cur)} unexplained`,
          explanation: `Payment ${ptx.externalRef} disbursed ${formatMinorWithCurrency(gross, cur)} while allocated invoice settlements explain only ${formatMinorWithCurrency(allocatedMinor, cur)}, leaving ${formatMinorWithCurrency(unallocMinor, cur)} unallocated.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.AP_LEDGER],
          relatedNodeIds: [ptx.nodeId, ...resolvedSettles.map((e) => e.targetNodeId), supId],
          obligationAnchorId: ptx.nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          currency: cur,
          amountMinor: unallocMinor,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'payment_gross_minor - sum(allocated_invoice_minor)',
          inputsSnapshot: { grossMinor: gross.toString(), allocatedMinor: allocatedMinor.toString(), unallocatedMinor: unallocMinor.toString() },
          recommendedNextAction: 'Reconcile unapplied payment residual against open AP subledger or request vendor overpayment refund.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  // PAY-05 on orphan bank statement transactions without any linked payment tx or invoice
  for (const bs of bankStmts) {
    const out = truthGraph.getOutgoingEdges(bs.nodeId, TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT);
    const cur = bs.money?.currency;
    const amt = bs.money?.grossMinor ?? 0n;
    if (out.length === 0 && cur && amt > 0n) {
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-05-BANK-${bs.nodeId}`,
          detectorId: 'PAY-05',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.CRITICAL,
          title: `Unreconciled bank wire outflow ${bs.externalRef}: ${formatMinorWithCurrency(amt, cur)}`,
          explanation: `Bank statement debit ${bs.externalRef} (${bs.attributes.counterpartyName || bs.attributes.counterpartyIbanNormalized || 'counterparty'}, ${formatMinorWithCurrency(amt, cur)} on ${bs.attributes.valueDate || '?'}) has no matching AP payment instruction, payment run transaction, or invoice.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: [bs.nodeId],
          obligationAnchorId: bs.nodeId,
          counterpartyName: bs.attributes.counterpartyName,
          currency: cur,
          amountMinor: amt,
          valueCategory: TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT,
          formulaExpression: 'unreconciled_bank_debit_minor',
          inputsSnapshot: { statementLineId: bs.externalRef, valueDate: bs.attributes.valueDate, iban: bs.attributes.counterpartyIbanNormalized },
          recommendedNextAction: 'Investigate manual/off-run bank transfer against treasury authorization and vendor invoices immediately.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  // PAY-02: Partial or Excess Settlements on Invoices
  for (const inv of invoices) {
    const sum = invoiceSettledAndCreditedSummary(truthGraph, inv.nodeId);
    if (!sum.currency) continue;
    const effectiveSettled = sum.paidTxMinor > sum.bankSettledMinor ? sum.paidTxMinor : sum.bankSettledMinor;
    const singleExcess = effectiveSettled > sum.netObligationMinor && sum.paymentTxIds.length <= 1 && sum.bankNodeIds.length <= 1;
    if (singleExcess) {
      const overMinor = effectiveSettled - sum.netObligationMinor;
      const supId = inv.attributes.supplierNodeId;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-02-EXCESS-${inv.nodeId}`,
          detectorId: 'PAY-02',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Excess payment on ${inv.externalRef}: settled ${formatMinorWithCurrency(overMinor, sum.currency)} over net payable`,
          explanation: `Settlement of ${formatMinorWithCurrency(effectiveSettled, sum.currency)} on invoice ${inv.externalRef} exceeds net obligation ${formatMinorWithCurrency(sum.netObligationMinor, sum.currency)} by ${formatMinorWithCurrency(overMinor, sum.currency)}.`,
          confidence: sum.isBankReconciled ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS],
          relatedNodeIds: [inv.nodeId, supId, ...sum.paymentTxIds, ...sum.bankNodeIds],
          obligationAnchorId: inv.nodeId,
          counterpartyId: supId,
          counterpartyName: inv.attributes.supplierName,
          currency: sum.currency,
          amountMinor: overMinor,
          valueCategory: sum.isBankReconciled
            ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
            : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'effective_settled_minor - netObligationMinor',
          inputsSnapshot: { effectiveSettled: effectiveSettled.toString(), netObligationMinor: sum.netObligationMinor.toString() },
          recommendedNextAction: 'Reclaim vendor overpayment or offset against next open supplier invoice.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  // PAY-03 & PAY-04: Cross-Currency Mismatch & Conflicting / Unsplit Ambiguous Payment References
  for (const edge of truthGraph.edges.values()) {
    if (edge.metadata?.crossCurrencyMismatch) {
      const src = truthGraph.getNode(edge.sourceNodeId);
      const tgt = truthGraph.getNode(edge.targetNodeId);
      if (!src || !tgt) continue;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-03-${edge.edgeId}`,
          detectorId: 'PAY-03',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Currency mismatch between ${src.externalRef} (${edge.metadata.paymentCurrency}) and ${tgt.externalRef} (${edge.metadata.invoiceCurrency})`,
          explanation: `${src.nodeType} ${src.externalRef} is denominated in ${edge.metadata.paymentCurrency} whereas target invoice ${tgt.externalRef} is billed in ${edge.metadata.invoiceCurrency}. No cross-currency arithmetic was performed.`,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: [src.nodeId, tgt.nodeId],
          relatedEdgeIds: [edge.edgeId],
          obligationAnchorId: tgt.nodeId,
          counterpartyName: tgt.attributes?.supplierName,
          isCalculable: true,
          currency: edge.metadata.paymentCurrency,
          amountMinor: src.money?.grossMinor ?? 0n,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'quarantined_payment_amount_pending_fx_contract_rate',
          inputsSnapshot: edge.metadata,
          recommendedNextAction: 'Attach bank FX conversion advice before clearing obligation across currencies.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  for (let i = 0; i < truthGraph.ambiguousMatches.length; i++) {
    const amb = truthGraph.ambiguousMatches[i];
    const src = truthGraph.getNode(amb.sourceNodeId);
    findings.push(
      createTruthLeakageFinding({
        truthGraph,
        findingId: `PAY-04-AMB-${i + 1}`,
        detectorId: 'PAY-04',
        detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
        severity: FINDING_SEVERITY.MEDIUM,
        title: `Conflicting or unsplit payment allocation (${amb.ambiguityType})`,
        explanation: amb.reason,
        confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.AP_LEDGER],
        relatedNodeIds: [amb.sourceNodeId, ...(amb.candidateNodeIds || [])],
        obligationAnchorId: amb.sourceNodeId || `AMB-${i + 1}`,
        isCalculable: Boolean(amb.currency && amb.amountMinor),
        currency: amb.currency || null,
        amountMinor: amb.amountMinor ? BigInt(amb.amountMinor) : null,
        valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
        formulaExpression: 'unallocated_ambiguous_remittance_minor',
        inputsSnapshot: amb,
        recommendedNextAction: 'Supply invoice-level remittance breakdown before closing payable obligations.',
        preDisbursementSignal: 'ADDITIONAL_EVIDENCE_REQUIRED',
      })
    );
  }

  // PAY-06: Suspicious Timing (Weekend Settlement) & Recurring Round-Sum Off-PO Patterns (Observational)
  for (const ptx of [...paymentTxs, ...bankStmts]) {
    const dStr = ptx.attributes.valueDate || ptx.attributes.effectivePayDate;
    const cur = ptx.money?.currency;
    const amt = ptx.money?.grossMinor ?? 0n;
    if (dStr && isWeekendIso(dStr) && cur && amt > 0n) {
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-06-WKND-${ptx.nodeId}`,
          detectorId: 'PAY-06',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.LOW,
          title: `Weekend disbursement timing anomaly on ${ptx.externalRef} (${dStr})`,
          explanation: `Settlement transaction ${ptx.externalRef} (${formatMinorWithCurrency(amt, cur)}) carries a weekend execution/value date (${dStr}), outside typical batch treasury windows. Observational timing indicator only.`,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS],
          relatedNodeIds: [ptx.nodeId, ptx.attributes.supplierNodeId],
          obligationAnchorId: ptx.nodeId,
          counterpartyId: ptx.attributes.supplierNodeId,
          currency: cur,
          amountMinor: amt,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          epistemicMode: 'CORRELATIONAL_PATTERN_NOT_CAUSAL',
          formulaExpression: 'weekend_disbursement_minor',
          inputsSnapshot: { valueDate: dStr, grossMinor: amt.toString() },
          recommendedNextAction: 'Verify treasury batch calendar or bank timezone settlement convention.',
          preDisbursementSignal: 'NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA',
        })
      );
    }
  }

  const minRoundRepeat = Number(policyConfig.minRecurringRoundPayments ?? 3);
  const roundBuckets = new Map();
  for (const ptx of paymentTxs) {
    const cur = ptx.money?.currency;
    const amt = ptx.money?.grossMinor ?? 0n;
    const supId = ptx.attributes.supplierNodeId;
    // Exact multiple of 500.00 (50_000 minor for 2-dec)
    if (supId && cur && amt >= 50000n && amt % 50000n === 0n) {
      const k = `${supId}::${cur}::${amt.toString()}`;
      if (!roundBuckets.has(k)) roundBuckets.set(k, []);
      roundBuckets.get(k).push(ptx);
    }
  }
  for (const [k, list] of roundBuckets.entries()) {
    if (list.length >= minRoundRepeat) {
      const [supId, cur, amtStr] = k.split('::');
      const amt = BigInt(amtStr);
      const total = amt * BigInt(list.length);
      const supNode = truthGraph.getNode(supId);
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `PAY-06-RND-${supId}-${amtStr}`,
          detectorId: 'PAY-06',
          detectionFamily: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Recurring identical round-sum payments (${list.length}x ${formatMinorWithCurrency(amt, cur)}) to ${supNode?.attributes?.supplierName || supId}`,
          explanation: `${list.length} payment transactions to ${supNode?.attributes?.supplierName || supId} repeat exact round amount ${formatMinorWithCurrency(amt, cur)}. Confirm against recurring retainer contract schedule before flagging exception.`,
          confidence: CONFIDENCE_LEVEL.LOW_HEURISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER],
          relatedNodeIds: [supId, ...list.map((p) => p.nodeId)],
          obligationAnchorId: list[list.length - 1].nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          currency: cur,
          amountMinor: total,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          epistemicMode: 'CORRELATIONAL_PATTERN_NOT_CAUSAL',
          formulaExpression: 'count * repeated_round_amount_minor',
          inputsSnapshot: { count: list.length, eachMinor: amtStr, totalMinor: total.toString() },
          recommendedNextAction: 'Confirm recurring payment cadence aligns with a signed service retainer or lease schedule.',
          preDisbursementSignal: 'APPROVAL_REVIEW_REQUIRED',
        })
      );
    }
  }

  return findings;
}
