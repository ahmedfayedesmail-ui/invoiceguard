// InvoiceGuard Financial Truth — Family 2: Commercial Discrepancies Detectors
// Covers COM-01 Qty > Received, COM-02 Qty > Ordered, COM-03 Unit Price / PO Ceiling Variance,
// COM-04 Repeated Additional Charges, COM-05 Unmatched Non-PO Exposure, COM-06 Unapplied Credit Notes.

import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  formatMicroQuantity,
  multiplyMicroQtyByUnitPriceMinor,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';
import { createTruthLeakageFinding, invoiceSettledAndCreditedSummary } from './detector-utils.js';

export function runCommercialDiscrepancyDetectors({ truthGraph, policyConfig = {} }) {
  const findings = [];
  const nonPoMaterialityMinor = BigInt(policyConfig.nonPoMaterialityMinor ?? 50000n); // default 500.00 EUR/cur
  const hasReceiptsCat = !truthGraph.coverageMatrix?.missingCategories?.includes(TRUTH_SOURCE_CATEGORY.RECEIPTS);
  const hasPoCat = !truthGraph.coverageMatrix?.missingCategories?.includes(TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS);

  const poLines = truthGraph.getNodesByType(TRUTH_NODE_TYPE.PURCHASE_ORDER_LINE);
  const purchaseOrders = truthGraph.getNodesByType(TRUTH_NODE_TYPE.PURCHASE_ORDER);
  const invoices = truthGraph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);

  // Line-level 3-way quantity & unit-price checks (COM-01, COM-02, COM-03)
  for (const poLine of poLines) {
    const qtyOrderedMicro = poLine.quantities?.qtyOrderedMicro ?? null;
    const poUnitPriceMinor = poLine.money?.unitPriceMinor ?? null;
    const currency = poLine.money?.currency || null;
    const poNode = poLine.attributes.poNodeId ? truthGraph.getNode(poLine.attributes.poNodeId) : null;
    const supId = poNode?.attributes?.supplierNodeId || null;
    const supNode = supId ? truthGraph.getNode(supId) : null;

    // Aggregate received qty across matching RECEIPT nodes
    const recEdges = truthGraph.getIncomingEdges(poLine.nodeId, TRUTH_EDGE_TYPE.FULFILLS_PO_LINE);
    let qtyReceivedMicro = 0n;
    const receiptNodeIds = [];
    for (const re of recEdges) {
      const rec = truthGraph.getNode(re.sourceNodeId);
      if (rec?.quantities?.qtyReceivedMicro !== undefined && rec?.quantities?.qtyReceivedMicro !== null) {
        qtyReceivedMicro += BigInt(rec.quantities.qtyReceivedMicro);
        receiptNodeIds.push(rec.nodeId);
      }
    }

    // Aggregate invoiced qty & prices across matched INVOICE_LINEs
    const invLineEdges = truthGraph.getIncomingEdges(poLine.nodeId, TRUTH_EDGE_TYPE.MATCHES_PO_LINE);
    let qtyInvoicedMicro = 0n;
    const invLineIds = [];
    const parentInvIds = [];
    for (const ile of invLineEdges) {
      const il = truthGraph.getNode(ile.sourceNodeId);
      if (!il) continue;
      invLineIds.push(il.nodeId);
      if (il.attributes.invoiceNodeId) parentInvIds.push(il.attributes.invoiceNodeId);

      const lineQty = il.quantities?.qtyInvoicedMicro ?? 0n;
      qtyInvoicedMicro += BigInt(lineQty);

      // COM-03: Unit-price variance against PO line unit price
      const billedPrice = il.money?.unitPriceMinor ?? null;
      if (
        billedPrice !== null &&
        poUnitPriceMinor !== null &&
        currency &&
        il.money?.currency === currency &&
        billedPrice > poUnitPriceMinor
      ) {
        const diffPerUnit = billedPrice - poUnitPriceMinor;
        const effectiveQty = lineQty > 0n ? BigInt(lineQty) : 1_000_000n;
        const overchargeMinor = multiplyMicroQtyByUnitPriceMinor(effectiveQty, diffPerUnit);
        const parentInv = truthGraph.getNode(il.attributes.invoiceNodeId);
        const sum = parentInv ? invoiceSettledAndCreditedSummary(truthGraph, parentInv.nodeId) : null;

        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `COM-03-${il.nodeId}`,
            detectorId: 'COM-03',
            detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
            severity: overchargeMinor >= 100000n ? FINDING_SEVERITY.HIGH : FINDING_SEVERITY.MEDIUM,
            title: `Unit-price deviation on ${il.externalRef}: billed ${formatMinorWithCurrency(billedPrice, currency)} vs PO ${formatMinorWithCurrency(poUnitPriceMinor, currency)}`,
            explanation: `Invoice line ${il.externalRef} billed unit price ${formatMinorWithCurrency(billedPrice, currency)} against PO line ${poLine.externalRef} authorized price ${formatMinorWithCurrency(poUnitPriceMinor, currency)} over ${formatMicroQuantity(effectiveQty)} units, creating ${formatMinorWithCurrency(overchargeMinor, currency)} overcharge.`,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
            relatedNodeIds: [il.nodeId, poLine.nodeId, il.attributes.invoiceNodeId, poNode?.nodeId, supId],
            obligationAnchorId: il.attributes.invoiceNodeId || il.nodeId,
            counterpartyId: supId,
            counterpartyName: supNode?.attributes?.supplierName,
            counterpartyTaxId: supNode?.attributes?.taxId,
            currency,
            amountMinor: overchargeMinor,
            valueCategory: sum?.isBankReconciled
              ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
              : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: '(billedUnitPriceMinor - poUnitPriceMinor) * (qtyInvoicedMicro / 1e6)',
            inputsSnapshot: {
              poUnitPriceMinor: poUnitPriceMinor.toString(),
              billedPriceMinor: billedPrice.toString(),
              qtyInvoicedMicro: effectiveQty.toString(),
              overchargeMinor: overchargeMinor.toString(),
            },
            recommendedNextAction: 'Hold invoice balance equal to price variance and request vendor credit memo or PO price amendment.',
            preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
          })
        );
      }
    }

    // COM-01: Billed quantity exceeds received quantity (requires RECEIPTS source & line receipts)
    if (invLineIds.length > 0 && hasReceiptsCat && recEdges.length > 0 && qtyInvoicedMicro > qtyReceivedMicro) {
      const excessQty = qtyInvoicedMicro - qtyReceivedMicro;
      const calcPrice = poUnitPriceMinor ?? truthGraph.getNode(invLineIds[0])?.money?.unitPriceMinor ?? null;
      const excessMinor = calcPrice !== null && currency ? multiplyMicroQtyByUnitPriceMinor(excessQty, calcPrice) : null;
      const parentInvId = parentInvIds[0] || poLine.nodeId;
      const sum = truthGraph.getNode(parentInvId) ? invoiceSettledAndCreditedSummary(truthGraph, parentInvId) : null;

      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `COM-01-${poLine.nodeId}`,
          detectorId: 'COM-01',
          detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Billed qty exceeds received qty on PO line ${poLine.externalRef}`,
          explanation: `Invoiced quantity ${formatMicroQuantity(qtyInvoicedMicro)} exceeds goods/service receipt quantity ${formatMicroQuantity(qtyReceivedMicro)} by ${formatMicroQuantity(excessQty)} unit(s)${excessMinor !== null ? ` (${formatMinorWithCurrency(excessMinor, currency)})` : ''}.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.RECEIPTS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: [poLine.nodeId, ...invLineIds, ...parentInvIds, ...receiptNodeIds, supId],
          obligationAnchorId: parentInvId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          counterpartyTaxId: supNode?.attributes?.taxId,
          isCalculable: excessMinor !== null,
          currency,
          amountMinor: excessMinor,
          valueCategory: sum?.isBankReconciled
            ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
            : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: '(qtyInvoicedMicro - qtyReceivedMicro) * unitPriceMinor',
          inputsSnapshot: {
            qtyInvoicedMicro: qtyInvoicedMicro.toString(),
            qtyReceivedMicro: qtyReceivedMicro.toString(),
            excessQtyMicro: excessQty.toString(),
          },
          recommendedNextAction: 'Hold payment on unreceived units and request delivery proof or supplier credit note.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }

    // COM-02: Billed quantity exceeds ordered quantity
    if (invLineIds.length > 0 && qtyOrderedMicro !== null && qtyInvoicedMicro > qtyOrderedMicro) {
      const overOrderedQty = qtyInvoicedMicro - qtyOrderedMicro;
      const calcPrice = poUnitPriceMinor ?? truthGraph.getNode(invLineIds[0])?.money?.unitPriceMinor ?? null;
      const overOrderedMinor = calcPrice !== null && currency ? multiplyMicroQtyByUnitPriceMinor(overOrderedQty, calcPrice) : null;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `COM-02-${poLine.nodeId}`,
          detectorId: 'COM-02',
          detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Billed qty exceeds ordered qty on PO line ${poLine.externalRef}`,
          explanation: `Invoiced quantity ${formatMicroQuantity(qtyInvoicedMicro)} exceeds ordered quantity ${formatMicroQuantity(qtyOrderedMicro)} by ${formatMicroQuantity(overOrderedQty)} unit(s).`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: [poLine.nodeId, ...invLineIds, ...parentInvIds, supId],
          obligationAnchorId: parentInvIds[0] || poLine.nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          counterpartyTaxId: supNode?.attributes?.taxId,
          isCalculable: overOrderedMinor !== null,
          currency,
          amountMinor: overOrderedMinor,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: '(qtyInvoicedMicro - qtyOrderedMicro) * unitPriceMinor',
          inputsSnapshot: { qtyInvoicedMicro: qtyInvoicedMicro.toString(), qtyOrderedMicro: qtyOrderedMicro.toString() },
          recommendedNextAction: 'Verify quantity over-delivery authorization or short-pay excess quantity.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  // PO-level ceiling overrun check (when multiple invoices bill one PO above poTotalAmount) & COM-04 repeated surcharges
  for (const po of purchaseOrders) {
    const cur = po.money?.currency;
    const poCeiling = po.money?.grossMinor ?? null;
    if (!cur || poCeiling === null || poCeiling <= 0n) continue;

    const invEdges = truthGraph.getIncomingEdges(po.nodeId, TRUTH_EDGE_TYPE.MATCHES_PO);
    const sameCurInvs = invEdges
      .map((e) => truthGraph.getNode(e.sourceNodeId))
      .filter((n) => n && n.money?.currency === cur);
    if (!sameCurInvs.length) continue;

    const sumInvoiced = sameCurInvs.reduce((acc, inv) => acc + (inv.money?.grossMinor ?? 0n), 0n);
    if (sumInvoiced > poCeiling) {
      const excessMinor = sumInvoiced - poCeiling;
      const supId = po.attributes.supplierNodeId;
      const supNode = supId ? truthGraph.getNode(supId) : null;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `COM-03-PO-${po.nodeId}`,
          detectorId: 'COM-03',
          detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
          severity: FINDING_SEVERITY.HIGH,
          title: `Aggregate invoices exceed PO ${po.externalRef} ceiling by ${formatMinorWithCurrency(excessMinor, cur)}`,
          explanation: `${sameCurInvs.length} invoice(s) totaling ${formatMinorWithCurrency(sumInvoiced, cur)} exceed PO ${po.externalRef} authorized ceiling ${formatMinorWithCurrency(poCeiling, cur)}.`,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
          relatedNodeIds: [po.nodeId, ...sameCurInvs.map((i) => i.nodeId), supId],
          obligationAnchorId: sameCurInvs[sameCurInvs.length - 1].nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          counterpartyTaxId: supNode?.attributes?.taxId,
          currency: cur,
          amountMinor: excessMinor,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'sum(matched_invoice_gross_minor) - po_ceiling_minor',
          inputsSnapshot: { sumInvoiced: sumInvoiced.toString(), poCeiling: poCeiling.toString(), excessMinor: excessMinor.toString() },
          recommendedNextAction: 'Hold disbursement above PO ceiling unless approved via documented contract addendum.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }

    // COM-04: Repeated additional charges (FREIGHT / SURCHARGE / HANDLING lines across invoices on same PO or unauthorized fees)
    const feeLines = [];
    for (const inv of sameCurInvs) {
      for (const le of truthGraph.getOutgoingEdges(inv.nodeId, TRUTH_EDGE_TYPE.HAS_INVOICE_LINE)) {
        const ln = truthGraph.getNode(le.targetNodeId);
        const ct = String(ln?.attributes?.chargeType || '').toUpperCase();
        if (ct && (ct.includes('FREIGHT') || ct.includes('SURCHARGE') || ct.includes('HANDLING') || ct.includes('FEE'))) {
          feeLines.push({ ln, inv });
        }
      }
    }
    if (feeLines.length >= 2) {
      const extraFeeTotal = feeLines.slice(1).reduce((a, x) => a + (x.ln.money?.grossMinor ?? 0n), 0n);
      if (extraFeeTotal > 0n) {
        const supId = po.attributes.supplierNodeId;
        const supNode = supId ? truthGraph.getNode(supId) : null;
        findings.push(
          createTruthLeakageFinding({
            truthGraph,
            findingId: `COM-04-${po.nodeId}`,
            detectorId: 'COM-04',
            detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
            severity: FINDING_SEVERITY.MEDIUM,
            title: `Repeated additional charges across invoices for PO ${po.externalRef} (${formatMinorWithCurrency(extraFeeTotal, cur)})`,
            explanation: `${feeLines.length} surcharge/freight fee lines appear across invoices tied to PO ${po.externalRef}; recurring additional fee exposure after initial charge totals ${formatMinorWithCurrency(extraFeeTotal, cur)}.`,
            confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
            requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES],
            relatedNodeIds: [po.nodeId, ...feeLines.map((x) => x.ln.nodeId), ...feeLines.map((x) => x.inv.nodeId), supId],
            obligationAnchorId: feeLines[feeLines.length - 1].inv.nodeId,
            counterpartyId: supId,
            counterpartyName: supNode?.attributes?.supplierName,
            currency: cur,
            amountMinor: extraFeeTotal,
            valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
            formulaExpression: 'sum(repeated_surcharge_lines_excluding_first)',
            inputsSnapshot: { count: feeLines.length, repeatedFeeMinor: extraFeeTotal.toString() },
            recommendedNextAction: 'Confirm contract freight allowance before paying repeated ancillary charges on split deliveries.',
            preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
          })
        );
      }
    }
  }

  // COM-05: Unmatched invoices & Non-PO maverick exposure
  for (const inv of invoices) {
    const hasPoMatch = truthGraph.getOutgoingEdges(inv.nodeId, TRUTH_EDGE_TYPE.MATCHES_PO).length > 0 || Boolean(inv.attributes.poRef);
    const hasContractMatch = truthGraph.getIncomingEdges(inv.nodeId, TRUTH_EDGE_TYPE.OPERATES_UNDER_CONTRACT).length > 0 || Boolean(inv.attributes.contractRef);
    const cur = inv.money?.currency;
    const gross = inv.money?.grossMinor ?? 0n;
    if (!hasPoMatch && !hasContractMatch && cur && gross >= nonPoMaterialityMinor) {
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `COM-05-${inv.nodeId}`,
          detectorId: 'COM-05',
          detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Non-PO / Unmatched supplier invoice exposure: ${inv.externalRef} (${formatMinorWithCurrency(gross, cur)})`,
          explanation: `Invoice ${inv.externalRef} (${formatMinorWithCurrency(gross, cur)}) has no linked purchase order or framework contract${hasPoCat ? '' : ' (and PURCHASE_ORDERS export was not supplied)'}.`,
          confidence: hasPoCat ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.LOW_HEURISTIC,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, TRUTH_SOURCE_CATEGORY.RECEIPTS],
          relatedNodeIds: [inv.nodeId, inv.attributes.supplierNodeId],
          obligationAnchorId: inv.nodeId,
          counterpartyId: inv.attributes.supplierNodeId,
          counterpartyName: inv.attributes.supplierName,
          counterpartyTaxId: inv.attributes.taxId,
          currency: cur,
          amountMinor: gross,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'non_po_invoice_gross_minor',
          inputsSnapshot: { hasPoSource: hasPoCat, materialityThresholdMinor: nonPoMaterialityMinor.toString() },
          recommendedNextAction: 'Require retroactive department-head authorization and proof of service before settlement.',
          preDisbursementSignal: hasPoCat ? 'APPROVAL_REVIEW_REQUIRED' : 'ADDITIONAL_EVIDENCE_REQUIRED',
        })
      );
    }
  }

  // COM-06: Credit notes not reflected in payable or already disbursed in full
  for (const cn of truthGraph.getNodesByType(TRUTH_NODE_TYPE.CREDIT_NOTE)) {
    const cnCur = cn.money?.currency;
    const cnAmt = cn.money?.grossMinor ?? 0n;
    if (!cnCur || cnAmt <= 0n) continue;

    const credEdges = truthGraph.getOutgoingEdges(cn.nodeId, TRUTH_EDGE_TYPE.CREDITS_INVOICE);
    if (credEdges.length > 0) {
      for (const ce of credEdges) {
        const inv = truthGraph.getNode(ce.targetNodeId);
        if (!inv || inv.money?.currency !== cnCur) continue;
        const sum = invoiceSettledAndCreditedSummary(truthGraph, inv.nodeId);
        const settled = sum.paidTxMinor > sum.bankSettledMinor ? sum.paidTxMinor : sum.bankSettledMinor;
        const instructedWithoutCredit = sum.instructedMinor >= sum.grossMinor && sum.grossMinor > sum.netObligationMinor;
        const paidWithoutCredit = settled > sum.netObligationMinor;

        if (paidWithoutCredit || instructedWithoutCredit) {
          const lossMinor = paidWithoutCredit
            ? (settled - sum.netObligationMinor > cnAmt ? cnAmt : settled - sum.netObligationMinor)
            : cnAmt;
          findings.push(
            createTruthLeakageFinding({
              truthGraph,
              findingId: `COM-06-${cn.nodeId}-${inv.nodeId}`,
              detectorId: 'COM-06',
              detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
              severity: FINDING_SEVERITY.HIGH,
              title: `Credit note ${cn.externalRef} (${formatMinorWithCurrency(lossMinor, cnCur)}) omitted from payment on ${inv.externalRef}`,
              explanation: `Credit note ${cn.externalRef} adjusts invoice ${inv.externalRef} down to ${formatMinorWithCurrency(sum.netObligationMinor, cnCur)}, yet ${paidWithoutCredit ? `payment settled ${formatMinorWithCurrency(settled, cnCur)}` : `payment instruction queued gross ${formatMinorWithCurrency(sum.instructedMinor, cnCur)}`}.`,
              confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
              requiredCategories: [TRUTH_SOURCE_CATEGORY.CREDIT_NOTES, TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS],
              relatedNodeIds: [cn.nodeId, inv.nodeId, inv.attributes.supplierNodeId, ...sum.paymentTxIds],
              obligationAnchorId: inv.nodeId,
              counterpartyId: inv.attributes.supplierNodeId,
              counterpartyName: inv.attributes.supplierName,
              currency: cnCur,
              amountMinor: lossMinor,
              valueCategory: paidWithoutCredit && sum.isBankReconciled
                ? TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
                : TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
              formulaExpression: 'min(credit_note_minor, settled_or_instructed - netObligationMinor)',
              inputsSnapshot: { creditNoteMinor: cnAmt.toString(), invoiceGrossMinor: sum.grossMinor.toString(), settledMinor: settled.toString() },
              recommendedNextAction: paidWithoutCredit
                ? 'Apply uncollected credit balance against next vendor remittance or request cash refund.'
                : 'Adjust scheduled payment instruction to net payable before release.',
              preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
            })
          );
        }
      }
    } else {
      // Unlinked standalone credit note never attached to any open invoice
      const supId = cn.attributes.supplierNodeId;
      const supNode = supId ? truthGraph.getNode(supId) : null;
      findings.push(
        createTruthLeakageFinding({
          truthGraph,
          findingId: `COM-06-ORPHAN-${cn.nodeId}`,
          detectorId: 'COM-06',
          detectionFamily: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
          severity: FINDING_SEVERITY.MEDIUM,
          title: `Unapplied vendor credit note ${cn.externalRef}: ${formatMinorWithCurrency(cnAmt, cnCur)}`,
          explanation: `Credit note ${cn.externalRef} (${formatMinorWithCurrency(cnAmt, cnCur)}) could not be deterministically offset against an active invoice or payment instruction.`,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          requiredCategories: [TRUTH_SOURCE_CATEGORY.CREDIT_NOTES, TRUTH_SOURCE_CATEGORY.AP_LEDGER],
          relatedNodeIds: [cn.nodeId, supId],
          obligationAnchorId: cn.nodeId,
          counterpartyId: supId,
          counterpartyName: supNode?.attributes?.supplierName,
          currency: cnCur,
          amountMinor: cnAmt,
          valueCategory: TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
          formulaExpression: 'unapplied_credit_note_minor',
          inputsSnapshot: { creditNoteRef: cn.externalRef, amountMinor: cnAmt.toString() },
          recommendedNextAction: 'Match vendor credit memo to open AP balance before releasing further supplier payments.',
          preDisbursementSignal: 'HOLD_FOR_HUMAN_REVIEW',
        })
      );
    }
  }

  return findings;
}
