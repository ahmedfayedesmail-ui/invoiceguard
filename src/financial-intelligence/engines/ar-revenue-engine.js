// InvoiceGuard Financial Value Engine 1 — Accounts Receivable & Revenue Assurance (O2C)
// Detects unbilled fulfilled deliveries, unapproved short payments, unallocated cash receipts,
// and chronic late-paying customer working-capital drag using ObjectCentricGraph + EvidenceEnvelope.

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER } from '../../domain/canonical-model.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import { CONFIDENCE_LEVEL, FINANCIAL_VALUE_STATE } from '../../platform/contracts.js';
import { parseTimeMs } from '../../process-intelligence/discovery.js';
import { createFinancialFinding, FINDING_DIRECTION, HUMAN_REVIEW_STATE } from '../finding-model.js';

export const AR_REVENUE_ENGINE_ID = 'ar-revenue-assurance';

export function runArRevenueEngine({ graph, artifacts, rulePack, tenantContext }) {
  const findings = [];
  const params = rulePack?.parameters ?? {
    unbilledDeliverySlaDays: 5,
    workingCapitalAnnualCostBps: 800,
    chronicLateThresholdDays: 5,
  };
  const cutoffMs = parseTimeMs(tenantContext.observationCutoffDate);

  // 1. Unbilled Fulfilled Deliveries (Revenue Leakage / Billing Lag)
  const deliveries = graph.getObjectsByType(OBJECT_TYPE.DELIVERY);
  for (const del of deliveries) {
    const billedRels = graph.getRelatedObjects(del.objectId, RELATION_QUALIFIER.BILLS_DELIVERY);
    if (billedRels.length > 0) continue;

    const delAmt = del.money?.grossMinor ?? del.money?.netMinor;
    if (delAmt === null || delAmt === undefined || delAmt <= 0n) continue;
    const delDate = del.attributes?.deliveryDate;
    const delMs = parseTimeMs(delDate);
    const daysSinceDelivery = delMs !== null && cutoffMs !== null ? Math.max(0, Math.round((cutoffMs - delMs) / 86400000)) : 0;

    if (daysSinceDelivery >= params.unbilledDeliverySlaDays) {
      findings.push(
        createFinancialFinding({
          findingId: `FND-AR-UNBILLED-${del.externalRef}`,
          engineId: AR_REVENUE_ENGINE_ID,
          findingType: 'AR_UNBILLED_DELIVERY',
          direction: FINDING_DIRECTION.RECOVERY_INFLOW,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'ORDER_TO_CASH',
          objectIds: [del.objectId],
          counterpartyName: del.attributes?.counterpartyName,
          counterpartyTaxId: del.attributes?.counterpartyTaxId,
          currency: del.money.currency,
          amountMinor: delAmt,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence: del.attributes?.performanceConfirmed
            ? CONFIDENCE_LEVEL.MEDIUM_CORRELATED
            : CONFIDENCE_LEVEL.LOW_HEURISTIC,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `Unbilled delivery ${del.externalRef} (${daysSinceDelivery} days since fulfillment)`,
          explanation: `Delivery ${del.externalRef} for ${del.attributes?.counterpartyName || 'Customer'} was confirmed on ${delDate || 'unknown date'} with no correlated customer invoice issued within ${params.unbilledDeliverySlaDays} days.`,
          recommendedIntervention: 'Verify dispatch note and issue delayed commercial invoice immediately.',
          effortLevel: 'LOW',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AR_UNBILLED:${del.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: del.lineages || [],
            objectIds: [del.objectId],
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['Commercial Billing Control — Delivery Without Invoice'],
            formulaExpression: 'delivery_amount_minor where correlated(BILLS_DELIVERY) == 0 and age >= SLA',
            inputsSnapshot: { deliveryDate: delDate, daysSinceDelivery, slaDays: params.unbilledDeliverySlaDays },
            missingEvidence: ['Confirm delivery was not consolidated on an unlisted periodic summary invoice'],
            confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          }),
        })
      );
    }
  }

  // 2. Unapproved Short Payments / Unexplained Customer Deductions & 4. Working Capital Drag
  const customerInvoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
  for (const inv of customerInvoices) {
    const gross = inv.money?.grossMinor;
    if (gross === null || gross === undefined || gross <= 0n) continue;
    const currency = inv.money.currency;

    const paymentRels = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
    const cnRels = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.ADJUSTS_INVOICE);

    // Sum non-reversed explicitly allocated payments & credit notes
    let paidMinor = 0n;
    let hasUngroupedPayment = false;
    let latestPayDate = null;
    for (const rel of paymentRels) {
      const payObj = rel.object;
      const isReversal = String(payObj.attributes?.paymentEventType || '').includes('REVERSAL');
      if (isReversal) continue;
      if (rel.metadata?.allocationBasis === 'GROUPED_REMITTANCE_UNSPLIT') {
        hasUngroupedPayment = true;
        continue;
      }
      if (rel.metadata?.allocatedMinor !== null && rel.metadata?.allocatedMinor !== undefined) {
        paidMinor += BigInt(rel.metadata.allocatedMinor);
        const dt = rel.metadata.settlementDate;
        if (dt && (!latestPayDate || dt > latestPayDate)) latestPayDate = dt;
      }
    }

    let creditMinor = 0n;
    for (const rel of cnRels) {
      const cnAmt = rel.object.money?.grossMinor;
      if (cnAmt !== null && cnAmt !== undefined) {
        creditMinor += cnAmt < 0n ? -cnAmt : cnAmt;
      }
    }

    // Check short payment only when at least one explicit settlement occurred, settlement < net collectible, and not grouped-unsplit
    const expectedNet = gross - creditMinor;
    const shortMinor = expectedNet - paidMinor;
    if (paidMinor > 0n && !hasUngroupedPayment && shortMinor > 0n && expectedNet > 0n) {
      findings.push(
        createFinancialFinding({
          findingId: `FND-AR-SHORTPAY-${inv.externalRef}`,
          engineId: AR_REVENUE_ENGINE_ID,
          findingType: 'AR_SHORT_PAYMENT_DEDUCTION',
          direction: FINDING_DIRECTION.RECOVERY_INFLOW,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'ORDER_TO_CASH',
          objectIds: [inv.objectId, ...paymentRels.map((r) => r.object.objectId)],
          counterpartyName: inv.attributes?.counterpartyName,
          counterpartyTaxId: inv.attributes?.counterpartyTaxId,
          currency,
          amountMinor: shortMinor,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `Short payment on invoice ${inv.externalRef} (${inv.attributes?.counterpartyName || 'Customer'})`,
          explanation: `Invoice ${inv.externalRef} received partial/short remittance leaving an unexplained residual of ${shortMinor.toString()} minor units after accounting for ${cnRels.length} credit note(s).`,
          recommendedIntervention: 'Request customer remittance breakdown; issue balance collection notice or authorized credit memo if agreed rebate.',
          effortLevel: 'LOW',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AR_SHORTPAY:${inv.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: inv.lineages || [],
            objectIds: [inv.objectId, ...paymentRels.map((r) => r.object.objectId)],
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['AR Cash Application Control — Residual Unsettled Balance After Receipt'],
            formulaExpression: '(invoice_gross_minor - credit_notes_minor) - explicit_paid_minor',
            inputsSnapshot: {
              grossMinor: gross.toString(),
              creditMinor: creditMinor.toString(),
              paidMinor: paidMinor.toString(),
              shortMinor: shortMinor.toString(),
            },
            missingEvidence: ['Verify whether residual is a contractual volume rebate or bank wire fee'],
            confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          }),
        })
      );
    }

    // 4. Working Capital Carrying Cost Drag (ESTIMATED_EXPOSURE — never mixed with cash recovery)
    const dueMs = parseTimeMs(inv.attributes?.dueDate);
    const settleMs = latestPayDate ? parseTimeMs(latestPayDate) : cutoffMs;
    if (dueMs !== null && settleMs !== null && settleMs > dueMs) {
      const lateDays = Math.round((settleMs - dueMs) / 86400000);
      if (lateDays >= params.chronicLateThresholdDays) {
        const bps = BigInt(params.workingCapitalAnnualCostBps);
        const carryDragMinor = (gross * bps * BigInt(lateDays)) / (10000n * 365n);
        if (carryDragMinor > 0n) {
          findings.push(
            createFinancialFinding({
              findingId: `FND-AR-WCDRAG-${inv.externalRef}`,
              engineId: AR_REVENUE_ENGINE_ID,
              findingType: 'AR_PAYMENT_TERM_DRIFT_DRAG',
              direction: FINDING_DIRECTION.WORKING_CAPITAL_UNLOCK,
              tenantId: tenantContext.tenantId,
              entityId: tenantContext.legalEntityId,
              processDomain: 'ORDER_TO_CASH',
              objectIds: [inv.objectId],
              counterpartyName: inv.attributes?.counterpartyName,
              counterpartyTaxId: inv.attributes?.counterpartyTaxId,
              currency,
              amountMinor: carryDragMinor,
              financialState: FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE,
              confidence: CONFIDENCE_LEVEL.LOW_HEURISTIC,
              humanReviewState: HUMAN_REVIEW_STATE.NOT_REQUIRED_EXPOSURE_ONLY,
              rulePackId: rulePack.rulePackId,
              ruleVersion: rulePack.version,
              title: `Working-capital drag: ${inv.externalRef} delayed ${lateDays}d beyond due date`,
              explanation: `Delayed customer payment tied up capital for ${lateDays} days past ${inv.attributes?.dueDate}, incurring estimated financing drag at ${(params.workingCapitalAnnualCostBps / 100).toFixed(2)}% WACC assumption.`,
              recommendedIntervention: 'Tighten pre-due dunning automation and review credit limit for slow-paying debtor.',
              effortLevel: 'MEDIUM',
              reversibility: 'HIGH',
              evidence: createEvidenceEnvelope({
                findingKey: `AR_WCDRAG:${inv.objectId}`,
                sourceArtifacts: artifacts,
                recordLineages: inv.lineages || [],
                objectIds: [inv.objectId],
                rulePackId: rulePack.rulePackId,
                ruleVersion: rulePack.version,
                legalCitations: ['Internal Working-Capital Financing Assumption (Non-Statutory Exposure)'],
                formulaExpression: 'gross_minor * WACC_bps * late_days / (10000 * 365)',
                inputsSnapshot: { grossMinor: gross.toString(), lateDays, waccBps: params.workingCapitalAnnualCostBps },
                assumptions: [`Assumes ${params.workingCapitalAnnualCostBps / 100}% annual working-capital cost; NOT a legal claim.`],
                confidence: CONFIDENCE_LEVEL.LOW_HEURISTIC,
              }),
            })
          );
        }
      }
    }
  }

  // 3. Unallocated / Ambiguous Cash Receipts from Identity Correlation Quarantine
  for (const amb of graph.ambiguousCorrelations) {
    if (!amb.amountMinor || !amb.currency) continue;
    const payObj = graph.objects.get(amb.paymentObjectId);
    if (!payObj || String(payObj.attributes?.direction || 'AR').toUpperCase() !== 'AR') continue;
    findings.push(
      createFinancialFinding({
        findingId: `FND-AR-UNAPPLIED-${payObj.externalRef}`,
        engineId: AR_REVENUE_ENGINE_ID,
        findingType: 'AR_UNAPPLIED_OR_AMBIGUOUS_CASH',
        direction: FINDING_DIRECTION.WORKING_CAPITAL_UNLOCK,
        tenantId: tenantContext.tenantId,
        entityId: tenantContext.legalEntityId,
        processDomain: 'ORDER_TO_CASH',
        objectIds: [payObj.objectId, ...(amb.candidateInvoiceIds || [])],
        counterpartyName: amb.counterpartyName || payObj.attributes?.counterpartyName,
        currency: amb.currency,
        amountMinor: BigInt(amb.amountMinor),
        financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
        confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        rulePackId: rulePack.rulePackId,
        ruleVersion: rulePack.version,
        title: `Unapplied / ambiguous receipt ${payObj.externalRef}`,
        explanation: amb.reason,
        recommendedIntervention: 'Review matched candidate invoice(s) and confirm cash allocation before closing ledger.',
        effortLevel: 'LOW',
        reversibility: 'HIGH',
        evidence: createEvidenceEnvelope({
          findingKey: `AR_UNAPPLIED:${payObj.objectId}`,
          sourceArtifacts: artifacts,
          recordLineages: payObj.lineages || [],
          objectIds: [payObj.objectId, ...(amb.candidateInvoiceIds || [])],
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          legalCitations: ['Art. 1173 CC Payment Imputation / AR Suspense Clearing Control'],
          formulaExpression: 'unallocated_payment_minor where allocation == AMBIGUOUS',
          inputsSnapshot: { correlationType: amb.type, candidateInvoiceIds: amb.candidateInvoiceIds || [] },
          missingEvidence: ['Written remittance advice or customer allocation confirmation'],
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        }),
      })
    );
  }

  return findings;
}
