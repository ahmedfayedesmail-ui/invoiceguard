// InvoiceGuard Financial Value Engine 1 — Accounts Receivable & Revenue Assurance (O2C)
// Detects unbilled fulfilled deliveries, unapproved short payments, unallocated/ambiguous/excessive
// cash receipts, and chronic late-paying customer working-capital drag using ObjectCentricGraph + EvidenceEnvelope.
// Cycle 2.1 Hardening:
// - Enforces strict same-currency arithmetic (never mixes currencies).
// - Excludes quarantined/ambiguous/excessive/duplicate M:N allocations from settled sums.
// - Never silently substitutes postingDate for missing bankValueDate.
// - Formats all currency values according to actual minor-unit precision.

import { OBJECT_TYPE, RELATION_QUALIFIER } from '../../domain/canonical-model.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import {
  CONFIDENCE_LEVEL,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  subtractMinorSameCurrency,
} from '../../platform/contracts.js';
import { parseTimeMs } from '../../process-intelligence/discovery.js';
import { createFinancialFinding, FINDING_DIRECTION, HUMAN_REVIEW_STATE } from '../finding-model.js';

export const AR_REVENUE_ENGINE_ID = 'ar-revenue-assurance';

const NON_SETTLED_ALLOCATION_BASES = new Set([
  'GROUPED_REMITTANCE_UNSPLIT',
  'EXCESSIVE_ALLOCATION_DISCREPANCY',
  'DUPLICATE_ALLOCATION_QUARANTINED',
  'CROSS_CURRENCY_MISMATCH_BLOCKED',
  'NEGATIVE_ALLOCATION_QUARANTINED',
]);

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
    const delEvents = graph.getEventsForObject(del.objectId);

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
            eventIds: delEvents.map((e) => e.eventId),
            relationIds: graph.getRelationsForObjects([del.objectId]).map((r) => r.id),
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['Commercial Billing Control — Delivery Without Invoice'],
            formulaExpression: 'delivery_amount_minor where correlated(BILLS_DELIVERY) == 0 and age >= SLA',
            inputsSnapshot: { deliveryDate: delDate, daysSinceDelivery, slaDays: params.unbilledDeliverySlaDays },
            missingEvidence: ['Confirm delivery was not consolidated on an unlisted periodic summary invoice'],
            confidence: del.attributes?.performanceConfirmed
              ? CONFIDENCE_LEVEL.MEDIUM_CORRELATED
              : CONFIDENCE_LEVEL.LOW_HEURISTIC,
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
    const invEvents = graph.getEventsForObject(inv.objectId);

    // Sum non-reversed, same-currency, non-quarantined explicit allocations
    let paidMinor = 0n;
    let hasUnsettledAllocationUncertainty = false;
    let latestBankOrSettlementDate = null;
    let missingBankValueDateCount = 0;
    const settledRelationIds = [];
    const settledPaymentLineages = [];

    for (const rel of paymentRels) {
      const payObj = rel.object;
      const isReversal = String(payObj.attributes?.paymentEventType || '').includes('REVERSAL');
      if (isReversal) continue;

      const basis = rel.metadata?.allocationBasis;
      if (NON_SETTLED_ALLOCATION_BASES.has(basis)) {
        hasUnsettledAllocationUncertainty = true;
        continue;
      }

      const relCurrency = rel.metadata?.currency || payObj.money?.currency;
      if (relCurrency && relCurrency !== currency) {
        hasUnsettledAllocationUncertainty = true;
        continue;
      }

      if (rel.metadata?.allocatedMinor !== null && rel.metadata?.allocatedMinor !== undefined) {
        paidMinor += BigInt(rel.metadata.allocatedMinor);
        if (rel.relationId) settledRelationIds.push(rel.relationId);
        if (payObj.lineages?.length) settledPaymentLineages.push(...payObj.lineages);

        // Strictly use bankValueDate or settlementValueDate — never silently substitute postingDate
        const bankDt = rel.metadata.bankValueDate || rel.metadata.settlementValueDate || null;
        if (bankDt) {
          if (!latestBankOrSettlementDate || bankDt > latestBankOrSettlementDate) {
            latestBankOrSettlementDate = bankDt;
          }
        } else {
          missingBankValueDateCount++;
        }
      }
    }

    let creditMinor = 0n;
    let hasCrossCurrencyCreditNote = false;
    const cnLineages = [];
    for (const rel of cnRels) {
      const cnCur = rel.object.money?.currency;
      if (cnCur && cnCur !== currency) {
        hasCrossCurrencyCreditNote = true;
        continue;
      }
      const cnAmt = rel.object.money?.grossMinor;
      if (cnAmt !== null && cnAmt !== undefined) {
        creditMinor += cnAmt < 0n ? -cnAmt : cnAmt;
        if (rel.object.lineages?.length) cnLineages.push(...rel.object.lineages);
      }
    }

    // Check short payment only when explicit same-currency settlement occurred with no ambiguous/quarantined allocations
    const expectedNet = subtractMinorSameCurrency({ amountMinor: gross, currency }, { amountMinor: creditMinor, currency }).amountMinor;
    const shortMinor = subtractMinorSameCurrency({ amountMinor: expectedNet, currency }, { amountMinor: paidMinor, currency }).amountMinor;
    if (
      paidMinor > 0n &&
      !hasUnsettledAllocationUncertainty &&
      !hasCrossCurrencyCreditNote &&
      shortMinor > 0n &&
      expectedNet > 0n
    ) {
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
          explanation: `Invoice ${inv.externalRef} received partial/short remittance leaving an unexplained residual of ${formatMinorWithCurrency(shortMinor, currency)} after accounting for ${cnRels.length} credit note(s).`,
          recommendedIntervention: 'Request customer remittance breakdown; issue balance collection notice or authorized credit memo if agreed rebate.',
          effortLevel: 'LOW',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AR_SHORTPAY:${inv.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: [...(inv.lineages || []), ...settledPaymentLineages, ...cnLineages],
            objectIds: [inv.objectId, ...paymentRels.map((r) => r.object.objectId), ...cnRels.map((r) => r.object.objectId)],
            eventIds: [
              ...invEvents.map((e) => e.eventId),
              ...paymentRels.flatMap((r) => graph.getEventsForObject(r.object.objectId).map((e) => e.eventId)),
            ],
            relationIds: [
              ...settledRelationIds,
              ...cnRels.map((r) => r.relationId).filter(Boolean),
            ],
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['AR Cash Application Control — Residual Unsettled Balance After Receipt'],
            formulaExpression: '(invoice_gross_minor - credit_notes_minor) - explicit_paid_minor',
            inputsSnapshot: {
              currency,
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
    const settleMs = latestBankOrSettlementDate ? parseTimeMs(latestBankOrSettlementDate) : paidMinor === 0n ? cutoffMs : null;
    if (dueMs !== null && settleMs !== null && settleMs > dueMs) {
      const lateDays = Math.round((settleMs - dueMs) / 86400000);
      if (lateDays >= params.chronicLateThresholdDays) {
        const bps = BigInt(params.workingCapitalAnnualCostBps);
        const carryDragMinor = (gross * bps * BigInt(lateDays)) / (10000n * 365n);
        if (carryDragMinor > 0n) {
          const missingEv = [];
          if (missingBankValueDateCount > 0) {
            missingEv.push(`${missingBankValueDateCount} linked payment(s) lacked bankValueDate/settlementValueDate; postingDate was NOT substituted.`);
          }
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
              explanation: `Delayed customer payment tied up capital for ${lateDays} days past ${inv.attributes?.dueDate}, incurring estimated financing drag of ${formatMinorWithCurrency(carryDragMinor, currency)} at ${(params.workingCapitalAnnualCostBps / 100).toFixed(2)}% WACC assumption.`,
              recommendedIntervention: 'Tighten pre-due dunning automation and review credit limit for slow-paying debtor.',
              effortLevel: 'MEDIUM',
              reversibility: 'HIGH',
              evidence: createEvidenceEnvelope({
                findingKey: `AR_WCDRAG:${inv.objectId}`,
                sourceArtifacts: artifacts,
                recordLineages: [...(inv.lineages || []), ...settledPaymentLineages],
                objectIds: [inv.objectId, ...paymentRels.map((r) => r.object.objectId)],
                eventIds: [
                  ...invEvents.map((e) => e.eventId),
                  ...paymentRels.flatMap((r) => graph.getEventsForObject(r.object.objectId).map((e) => e.eventId)),
                ],
                relationIds: settledRelationIds.length ? settledRelationIds : graph.getRelationsForObjects([inv.objectId]).map((r) => r.id),
                rulePackId: rulePack.rulePackId,
                ruleVersion: rulePack.version,
                legalCitations: ['Internal Working-Capital Financing Assumption (Non-Statutory Exposure)'],
                formulaExpression: 'gross_minor * WACC_bps * late_days / (10000 * 365)',
                inputsSnapshot: {
                  currency,
                  grossMinor: gross.toString(),
                  lateDays,
                  waccBps: params.workingCapitalAnnualCostBps,
                  settlementDateUsed: latestBankOrSettlementDate || tenantContext.observationCutoffDate,
                  dateRoleUsed: latestBankOrSettlementDate ? 'BANK_OR_SETTLEMENT_VALUE_DATE' : 'OBSERVATION_CUTOFF_DATE_OPEN_AR',
                },
                assumptions: [`Assumes ${params.workingCapitalAnnualCostBps / 100}% annual working-capital cost; NOT a legal claim.`],
                missingEvidence: missingEv,
                confidence: CONFIDENCE_LEVEL.LOW_HEURISTIC,
              }),
            })
          );
        }
      }
    }
  }

  // 3. Unallocated / Ambiguous / Excessive / Duplicate / Cross-Currency Cash Receipts from Quarantine
  for (let idx = 0; idx < graph.ambiguousCorrelations.length; idx++) {
    const amb = graph.ambiguousCorrelations[idx];
    if (!amb.amountMinor || !amb.currency) continue;
    const payObj = graph.objects.get(amb.paymentObjectId);
    if (!payObj || String(payObj.attributes?.direction || 'AR').toUpperCase() !== 'AR') continue;
    const payEvents = graph.getEventsForObject(payObj.objectId);
    const suffix = amb.type && amb.type !== 'UNMATCHED_OR_AMBIGUOUS_PAYMENT' ? `-${amb.type}` : '';
    findings.push(
      createFinancialFinding({
        findingId: `FND-AR-UNAPPLIED-${payObj.externalRef}${suffix}-${idx + 1}`,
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
        title: `Cash allocation review (${amb.type}): ${payObj.externalRef}`,
        explanation: amb.reason,
        recommendedIntervention: 'Review matched candidate invoice(s) and confirm cash allocation before closing ledger.',
        effortLevel: 'LOW',
        reversibility: 'HIGH',
        evidence: createEvidenceEnvelope({
          findingKey: `AR_UNAPPLIED:${payObj.objectId}:${amb.type}:${idx}`,
          sourceArtifacts: artifacts,
          recordLineages: payObj.lineages || [],
          objectIds: [payObj.objectId, ...(amb.candidateInvoiceIds || [])],
          eventIds: payEvents.map((e) => e.eventId),
          relationIds: graph.getRelationsForObjects([payObj.objectId]).map((r) => r.id),
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          legalCitations: ['Art. 1173 CC Payment Imputation / AR Suspense Clearing Control'],
          formulaExpression: 'quarantined_payment_minor where allocation_status requires human review',
          inputsSnapshot: { correlationType: amb.type, candidateInvoiceIds: amb.candidateInvoiceIds || [] },
          missingEvidence: ['Written remittance advice or customer allocation confirmation'],
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        }),
      })
    );
  }

  return findings;
}
