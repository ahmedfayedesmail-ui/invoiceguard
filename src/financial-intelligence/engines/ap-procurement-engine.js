// InvoiceGuard Financial Value Engine 2 — Accounts Payable & Procurement Assurance (P2P)
// Detects duplicate supplier invoices, 3-way match overbilling, unapplied vendor credit notes,
// early-payment discounts lost to approval bottlenecks, and retroactive/split-PO control bypasses.
// Cycle 2.1 Hardening:
// - Formats all monetary figures with actual currency minor-unit precision.
// - Explicitly surfaces cross-currency PO/bill mismatches rather than silently dropping them.
// - Preserves full eventIds and relationIds in evidence envelopes.

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER } from '../../domain/canonical-model.js';
import { normalizeDocRef, normalizePartyKey } from '../../domain/identity-correlation.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import {
  CONFIDENCE_LEVEL,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  subtractMinorSameCurrency,
} from '../../platform/contracts.js';
import { parseTimeMs } from '../../process-intelligence/discovery.js';
import { createFinancialFinding, FINDING_DIRECTION, HUMAN_REVIEW_STATE } from '../finding-model.js';

export const AP_PROCUREMENT_ENGINE_ID = 'ap-procurement-assurance';

function percentToBpsBigInt(pct) {
  const s = String(pct ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return 0n;
  const [whole, frac = ''] = s.split('.');
  const fracPadded = (frac + '00').slice(0, 2);
  return BigInt(whole) * 100n + BigInt(fracPadded);
}

export function runApProcurementEngine({ graph, artifacts, rulePack, tenantContext }) {
  const findings = [];
  const params = rulePack?.parameters ?? {
    duplicateDateWindowDays: 14,
    splitOrderWindowHours: 48,
    splitOrderThresholdFloorRatio: 0.75,
  };
  const supplierInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);

  // 1. Duplicate Supplier Invoices (Exact doc number OR same vendor + exact amount within 14d window)
  const seenByVendorDoc = new Map();
  const seenByVendorAmount = new Map();

  for (const inv of supplierInvs) {
    const gross = inv.money?.grossMinor;
    if (gross === null || gross === undefined || gross <= 0n) continue;
    const currency = inv.money.currency;
    const pKey = normalizePartyKey(inv.attributes?.counterpartyTaxId, inv.attributes?.counterpartyName) || 'UNKNOWN_VENDOR';
    const docNorm = normalizeDocRef(inv.attributes?.docId || inv.externalRef).replace(/[^A-Z0-9]/g, '');

    const docKey = `${pKey}::${docNorm}`;
    let dupPartner = null;
    let dupBasis = null;

    if (docNorm && seenByVendorDoc.has(docKey)) {
      dupPartner = seenByVendorDoc.get(docKey);
      dupBasis = 'SAME_VENDOR_AND_NORMALIZED_INVOICE_NUMBER';
    } else if (docNorm) {
      seenByVendorDoc.set(docKey, inv);
    }

    if (!dupPartner) {
      const amtKey = `${pKey}::${currency}::${gross.toString()}`;
      const priorList = seenByVendorAmount.get(amtKey) ?? [];
      const invMs = parseTimeMs(inv.attributes?.issueDate);
      for (const prior of priorList) {
        const priorMs = parseTimeMs(prior.attributes?.issueDate);
        if (
          invMs !== null &&
          priorMs !== null &&
          Math.abs(invMs - priorMs) / 86400000 <= params.duplicateDateWindowDays &&
          prior.objectId !== inv.objectId
        ) {
          dupPartner = prior;
          dupBasis = `SAME_VENDOR_EXACT_AMOUNT_WITHIN_${params.duplicateDateWindowDays}_DAYS`;
          break;
        }
      }
      priorList.push(inv);
      seenByVendorAmount.set(amtKey, priorList);
    }

    if (dupPartner) {
      const invEvts = graph.getEventsForObject(inv.objectId);
      const partnerEvts = graph.getEventsForObject(dupPartner.objectId);
      const payEvts = invEvts.filter((e) => e.eventType === EVENT_TYPE.PAYMENT_RELEASED.code);
      const isAlreadyPaid = payEvts.length > 0;
      findings.push(
        createFinancialFinding({
          findingId: `FND-AP-DUP-${inv.externalRef}`,
          engineId: AP_PROCUREMENT_ENGINE_ID,
          findingType: 'AP_DUPLICATE_SUPPLIER_BILL',
          direction: isAlreadyPaid ? FINDING_DIRECTION.RECOVERY_INFLOW : FINDING_DIRECTION.LOSS_PREVENTION,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'PROCURE_TO_PAY',
          objectIds: [inv.objectId, dupPartner.objectId],
          counterpartyName: inv.attributes?.counterpartyName,
          counterpartyTaxId: inv.attributes?.counterpartyTaxId,
          currency,
          amountMinor: gross,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence:
            dupBasis === 'SAME_VENDOR_AND_NORMALIZED_INVOICE_NUMBER'
              ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC
              : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `${isAlreadyPaid ? 'Duplicate AP payment recovery' : 'Hold unpaid duplicate bill'}: ${inv.externalRef} vs ${dupPartner.externalRef}`,
          explanation: `Supplier invoice ${inv.externalRef} (${formatMinorWithCurrency(gross, currency)}) from ${inv.attributes?.counterpartyName || 'Vendor'} matches ${dupPartner.externalRef} (${dupBasis}). ${isAlreadyPaid ? 'Both entries show payment release — verify duplicate disbursement and reclaim.' : 'Not yet paid — approve Payment Hold to prevent duplicate loss.'}`,
          recommendedIntervention: isAlreadyPaid
            ? 'Verify bank ledger for double payout and request vendor refund or credit offset.'
            : 'Approve immediate Payment Hold in Action Center before payment run.',
          effortLevel: 'LOW',
          reversibility: isAlreadyPaid ? 'MEDIUM' : 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AP_DUP:${inv.objectId}:${dupPartner.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: [...(inv.lineages || []), ...(dupPartner.lineages || [])],
            objectIds: [inv.objectId, dupPartner.objectId],
            eventIds: [...invEvts.map((e) => e.eventId), ...partnerEvts.map((e) => e.eventId)],
            relationIds: graph.getRelationsForObjects([inv.objectId, dupPartner.objectId]).map((r) => r.id),
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['Internal AP Control — Duplicate Disbursement Prevention'],
            formulaExpression: 'duplicate_bill_gross_minor',
            inputsSnapshot: { dupBasis, firstRef: dupPartner.externalRef, duplicateRef: inv.externalRef, isAlreadyPaid, currency },
            missingEvidence: ['Inspect PDF originals to confirm two distinct deliveries were not intentionally equal-valued'],
            confidence:
              dupBasis === 'SAME_VENDOR_AND_NORMALIZED_INVOICE_NUMBER'
                ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC
                : CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
          }),
        })
      );
    }
  }

  // 2. Three-Way Match Overbilling (PO Ceiling or Price/Qty Exceeded across 1:N / M:N bills)
  const purchaseOrders = graph.getObjectsByType(OBJECT_TYPE.PURCHASE_ORDER);
  for (const po of purchaseOrders) {
    const poCeiling = po.money?.grossMinor;
    if (poCeiling === null || poCeiling === undefined || poCeiling <= 0n) continue;
    const currency = po.money.currency;
    const billedRels = graph.getRelatedObjects(po.objectId, RELATION_QUALIFIER.BILLS_ORDER);
    const allLinkedBills = billedRels.filter((r) => r.object.objectType === OBJECT_TYPE.SUPPLIER_INVOICE);

    const matchingCurrencyRels = allLinkedBills.filter((r) => r.object.money?.currency === currency);
    const foreignCurrencyRels = allLinkedBills.filter((r) => r.object.money?.currency && r.object.money.currency !== currency);

    // Explicitly disclose foreign-currency bills linked to a PO rather than silently omitting or mixing
    if (foreignCurrencyRels.length > 0) {
      findings.push(
        createFinancialFinding({
          findingId: `FND-AP-3WAY-FX-${po.externalRef}`,
          engineId: AP_PROCUREMENT_ENGINE_ID,
          findingType: 'AP_THREE_WAY_CROSS_CURRENCY_MISMATCH',
          direction: FINDING_DIRECTION.LOSS_PREVENTION,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'PROCURE_TO_PAY',
          objectIds: [po.objectId, ...foreignCurrencyRels.map((r) => r.object.objectId)],
          counterpartyName: po.attributes?.counterpartyName,
          counterpartyTaxId: po.attributes?.counterpartyTaxId,
          currency,
          amountMinor: 0n,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `Cross-currency 3-way match review on PO ${po.externalRef}`,
          explanation: `PO ${po.externalRef} is denominated in ${currency} (${formatMinorWithCurrency(poCeiling, currency)}), but ${foreignCurrencyRels.length} linked supplier invoice(s) use foreign currency (${[...new Set(foreignCurrencyRels.map((r) => r.object.money.currency))].join(', ')}). Cross-currency arithmetic is blocked without an explicit FX evidence record.`,
          recommendedIntervention: 'Verify contractual FX rate and reconcile supplier invoice currency against PO currency before releasing payment.',
          effortLevel: 'MEDIUM',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AP_3WAY_FX:${po.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: [...(po.lineages || []), ...foreignCurrencyRels.flatMap((r) => r.object.lineages || [])],
            objectIds: [po.objectId, ...foreignCurrencyRels.map((r) => r.object.objectId)],
            eventIds: [
              ...graph.getEventsForObject(po.objectId).map((e) => e.eventId),
              ...foreignCurrencyRels.flatMap((r) => graph.getEventsForObject(r.object.objectId).map((e) => e.eventId)),
            ],
            relationIds: foreignCurrencyRels.map((r) => r.relationId).filter(Boolean),
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['Cross-Currency Arithmetic Guard — Explicit FX Evidence Required'],
            formulaExpression: 'BLOCKED: sum(foreign_currency_bills) cannot be compared to po_ceiling without evidenced FX rate',
            inputsSnapshot: {
              poCurrency: currency,
              poCeilingMinor: poCeiling.toString(),
              foreignInvoices: foreignCurrencyRels.map((r) => ({
                ref: r.object.externalRef,
                currency: r.object.money.currency,
                grossMinor: r.object.money.grossMinor?.toString(),
              })),
            },
            missingEvidence: ['Explicit evidenced FX rate and source timestamp for cross-currency PO reconciliation'],
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          }),
        })
      );
    }

    const matchingCurrencyInvs = matchingCurrencyRels.map((r) => r.object);
    if (!matchingCurrencyInvs.length) continue;

    const totalBilledMinor = matchingCurrencyInvs.reduce(
      (sum, o) => sum + (o.money?.grossMinor ?? o.money?.netMinor ?? 0n),
      0n
    );
    const excessMinor = subtractMinorSameCurrency({ amountMinor: totalBilledMinor, currency }, { amountMinor: poCeiling, currency }).amountMinor;
    if (excessMinor > 0n) {
      findings.push(
        createFinancialFinding({
          findingId: `FND-AP-3WAY-${po.externalRef}`,
          engineId: AP_PROCUREMENT_ENGINE_ID,
          findingType: 'AP_THREE_WAY_MATCH_OVERBILLING',
          direction: FINDING_DIRECTION.LOSS_PREVENTION,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'PROCURE_TO_PAY',
          objectIds: [po.objectId, ...matchingCurrencyInvs.map((i) => i.objectId)],
          counterpartyName: po.attributes?.counterpartyName,
          counterpartyTaxId: po.attributes?.counterpartyTaxId,
          currency,
          amountMinor: excessMinor,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `3-Way match variance on PO ${po.externalRef}: billed exceeds authorized PO`,
          explanation: `${matchingCurrencyInvs.length} supplier invoice(s) totaling ${formatMinorWithCurrency(totalBilledMinor, currency)} exceed PO ${po.externalRef} ceiling ${formatMinorWithCurrency(poCeiling, currency)} by ${formatMinorWithCurrency(excessMinor, currency)}.`,
          recommendedIntervention: 'Hold disputed variance and request credit note or formal PO amendment approval.',
          effortLevel: 'MEDIUM',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AP_3WAY:${po.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: [...(po.lineages || []), ...matchingCurrencyInvs.flatMap((i) => i.lineages || [])],
            objectIds: [po.objectId, ...matchingCurrencyInvs.map((i) => i.objectId)],
            eventIds: [
              ...graph.getEventsForObject(po.objectId).map((e) => e.eventId),
              ...matchingCurrencyInvs.flatMap((i) => graph.getEventsForObject(i.objectId).map((e) => e.eventId)),
            ],
            relationIds: matchingCurrencyRels.map((r) => r.relationId).filter(Boolean),
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['3-Way Match Procurement Tolerance Control (Zero Unapproved Excess)'],
            formulaExpression: 'sum(correlated_supplier_invoices_minor) - po_ceiling_minor',
            inputsSnapshot: {
              currency,
              poCeilingMinor: poCeiling.toString(),
              totalBilledMinor: totalBilledMinor.toString(),
              excessMinor: excessMinor.toString(),
              linkedInvoices: matchingCurrencyInvs.map((i) => i.externalRef),
            },
            missingEvidence: ['Verify whether freight/surcharge was approved outside base PO line'],
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          }),
        })
      );
    }
  }

  // 3. Unused / Open Supplier Credit Notes
  const creditNotes = graph.getObjectsByType(OBJECT_TYPE.CREDIT_NOTE);
  for (const cn of creditNotes) {
    if (String(cn.attributes?.direction || '').toUpperCase() !== 'AP') continue;
    const cnAmt = cn.money?.grossMinor;
    if (cnAmt === null || cnAmt === undefined || cnAmt === 0n) continue;
    const absCn = cnAmt < 0n ? -cnAmt : cnAmt;
    const adjRels = graph.getRelatedObjects(cn.objectId, RELATION_QUALIFIER.ADJUSTS_INVOICE);
    if (adjRels.length === 0) {
      findings.push(
        createFinancialFinding({
          findingId: `FND-AP-CN-${cn.externalRef}`,
          engineId: AP_PROCUREMENT_ENGINE_ID,
          findingType: 'AP_UNAPPLIED_SUPPLIER_CREDIT',
          direction: FINDING_DIRECTION.RECOVERY_INFLOW,
          tenantId: tenantContext.tenantId,
          entityId: tenantContext.legalEntityId,
          processDomain: 'PROCURE_TO_PAY',
          objectIds: [cn.objectId],
          counterpartyName: cn.attributes?.counterpartyName,
          counterpartyTaxId: cn.attributes?.counterpartyTaxId,
          currency: cn.money.currency,
          amountMinor: absCn,
          financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          title: `Unapplied vendor credit note ${cn.externalRef} (${cn.attributes?.counterpartyName || 'Vendor'})`,
          explanation: `Supplier credit note ${cn.externalRef} (${formatMinorWithCurrency(absCn, cn.money.currency)}) is recorded with no settlement offset against an open supplier invoice.`,
          recommendedIntervention: 'Deduct credit note from next vendor payment run or request cash refund.',
          effortLevel: 'LOW',
          reversibility: 'HIGH',
          evidence: createEvidenceEnvelope({
            findingKey: `AP_UNAPPLIED_CN:${cn.objectId}`,
            sourceArtifacts: artifacts,
            recordLineages: cn.lineages || [],
            objectIds: [cn.objectId],
            eventIds: graph.getEventsForObject(cn.objectId).map((e) => e.eventId),
            relationIds: graph.getRelationsForObjects([cn.objectId]).map((r) => r.id),
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalCitations: ['AP Vendor Statement Reconciliation Control'],
            formulaExpression: 'abs(open_vendor_credit_note_minor)',
            inputsSnapshot: { creditNoteRef: cn.externalRef, currency: cn.money.currency, amountMinor: absCn.toString() },
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          }),
        })
      );
    }
  }

  // 4. Process-Financial Causal Bridge: Missed Early-Payment Discounts Caused by Approval / Rework Bottleneck
  for (const inv of supplierInvs) {
    const discPct = inv.attributes?.earlyDiscountPct;
    const discDays = inv.attributes?.earlyDiscountDays;
    const gross = inv.money?.grossMinor;
    if (!discPct || !discDays || !gross || gross <= 0n) continue;

    const events = graph.getEventsForObject(inv.objectId);
    const recvEvt = events.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);
    const payEvt = events.find((e) => e.eventType === EVENT_TYPE.PAYMENT_RELEASED.code);
    const appEvt = events.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
    if (!recvEvt) continue;

    const endMs = payEvt ? parseTimeMs(payEvt.eventTime) : appEvt ? parseTimeMs(appEvt.eventTime) : null;
    const recvMs = parseTimeMs(recvEvt.eventTime);
    if (endMs === null || recvMs === null) continue;

    const cycleDays = (endMs - recvMs) / 86400000;
    if (cycleDays > discDays) {
      const bps = percentToBpsBigInt(discPct);
      const lostDiscountMinor = (gross * bps) / 10000n;
      const hadRework = events.some(
        (e) => e.eventType === EVENT_TYPE.INVOICE_BLOCKED.code || e.eventType === EVENT_TYPE.INVOICE_REWORK_EDITED.code
      );
      if (lostDiscountMinor > 0n) {
        findings.push(
          createFinancialFinding({
            findingId: `FND-AP-DISC-${inv.externalRef}`,
            engineId: AP_PROCUREMENT_ENGINE_ID,
            findingType: 'AP_MISSED_EARLY_DISCOUNT_BOTTLENECK',
            direction: FINDING_DIRECTION.PROCESS_COST_SAVINGS,
            tenantId: tenantContext.tenantId,
            entityId: tenantContext.legalEntityId,
            processDomain: 'PROCURE_TO_PAY',
            objectIds: [inv.objectId],
            counterpartyName: inv.attributes?.counterpartyName,
            counterpartyTaxId: inv.attributes?.counterpartyTaxId,
            currency: inv.money.currency,
            amountMinor: lostDiscountMinor,
            financialState: FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            humanReviewState: HUMAN_REVIEW_STATE.NOT_REQUIRED_EXPOSURE_ONLY,
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            title: `Missed ${discPct}% early-payment discount on ${inv.externalRef} due to ${cycleDays.toFixed(0)}-day approval cycle`,
            explanation: `Discount window (${discDays}d) expired during ${cycleDays.toFixed(1)}-day internal cycle${hadRework ? ' aggravated by invoice block/rework loop' : ''}, forfeiting ${formatMinorWithCurrency(lostDiscountMinor, inv.money.currency)}. Represents avoidable operating leakage if future cycle SLA is enforced.`,
            recommendedIntervention: 'Enable fast-track auto-approval on PO-matched early-discount invoices within 72h SLA.',
            effortLevel: 'MEDIUM',
            reversibility: 'HIGH',
            evidence: createEvidenceEnvelope({
              findingKey: `AP_DISC:${inv.objectId}`,
              sourceArtifacts: artifacts,
              recordLineages: inv.lineages || [],
              objectIds: [inv.objectId],
              eventIds: events.map((e) => e.eventId),
              relationIds: graph.getRelationsForObjects([inv.objectId]).map((r) => r.id),
              rulePackId: rulePack.rulePackId,
              ruleVersion: rulePack.version,
              legalCitations: ['Process-Linked Working Capital Capture — Approval Bottleneck Cost'],
              formulaExpression: 'gross_minor * early_discount_bps / 10000 where actual_cycle_days > discount_window_days',
              inputsSnapshot: {
                currency: inv.money.currency,
                discPct,
                discBps: bps.toString(),
                discDays,
                cycleDays: Number(cycleDays.toFixed(1)),
                hadRework,
                lostDiscountMinor: lostDiscountMinor.toString(),
              },
              confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            }),
          })
        );
      }
    }
  }

  // 5. Split Purchase Orders Clustering Under Approval Limit within 48h
  const posByVendor = new Map();
  for (const po of purchaseOrders) {
    const limit = po.attributes?.approvalThresholdMinor ? BigInt(po.attributes.approvalThresholdMinor) : null;
    const amt = po.money?.grossMinor;
    const pKey = normalizePartyKey(po.attributes?.counterpartyTaxId, po.attributes?.counterpartyName);
    const poMs = parseTimeMs(po.attributes?.issueDate);
    if (!limit || !amt || !pKey || poMs === null) continue;
    const floor = (limit * BigInt(Math.round(params.splitOrderThresholdFloorRatio * 100))) / 100n;
    if (amt >= floor && amt < limit) {
      const k = `${pKey}::${po.money.currency}`;
      if (!posByVendor.has(k)) posByVendor.set(k, []);
      posByVendor.get(k).push({ po, amt, limit, poMs });
    }
  }
  for (const list of posByVendor.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.poMs - b.poMs);
    for (let i = 1; i < list.length; i++) {
      const hoursApart = (list[i].poMs - list[i - 1].poMs) / 3600000;
      if (hoursApart <= params.splitOrderWindowHours) {
        const combined = list[i - 1].amt + list[i].amt;
        if (combined > list[i].limit) {
          const cur = list[i].po.money.currency;
          findings.push(
            createFinancialFinding({
              findingId: `FND-AP-SPLITPO-${list[i - 1].po.externalRef}-${list[i].po.externalRef}`,
              engineId: AP_PROCUREMENT_ENGINE_ID,
              findingType: 'AP_RETROACTIVE_PO_OR_SPLIT_ORDER',
              direction: FINDING_DIRECTION.LOSS_PREVENTION,
              tenantId: tenantContext.tenantId,
              entityId: tenantContext.legalEntityId,
              processDomain: 'PROCURE_TO_PAY',
              objectIds: [list[i - 1].po.objectId, list[i].po.objectId],
              counterpartyName: list[i].po.attributes?.counterpartyName,
              currency: cur,
              amountMinor: combined,
              financialState: FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE,
              confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
              humanReviewState: HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
              rulePackId: rulePack.rulePackId,
              ruleVersion: rulePack.version,
              title: `Potential PO splitting bypassing approval threshold (${list[i - 1].po.externalRef} + ${list[i].po.externalRef})`,
              explanation: `Two POs issued to ${list[i].po.attributes?.counterpartyName} within ${hoursApart.toFixed(0)}h sit individually just below single-order limit (${formatMinorWithCurrency(list[i].limit, cur)}) while totaling ${formatMinorWithCurrency(combined, cur)}.`,
              recommendedIntervention: 'Require consolidated approver sign-off before releasing payment.',
              effortLevel: 'LOW',
              reversibility: 'HIGH',
              evidence: createEvidenceEnvelope({
                findingKey: `AP_SPLITPO:${list[i - 1].po.objectId}:${list[i].po.objectId}`,
                sourceArtifacts: artifacts,
                recordLineages: [...(list[i - 1].po.lineages || []), ...(list[i].po.lineages || [])],
                objectIds: [list[i - 1].po.objectId, list[i].po.objectId],
                eventIds: [
                  ...graph.getEventsForObject(list[i - 1].po.objectId).map((e) => e.eventId),
                  ...graph.getEventsForObject(list[i].po.objectId).map((e) => e.eventId),
                ],
                relationIds: graph.getRelationsForObjects([list[i - 1].po.objectId, list[i].po.objectId]).map((r) => r.id),
                rulePackId: rulePack.rulePackId,
                ruleVersion: rulePack.version,
                legalCitations: ['Procurement Delegation-of-Authority Control'],
                formulaExpression: 'po_a_minor + po_b_minor > approval_threshold where dt <= 48h',
                inputsSnapshot: {
                  currency: cur,
                  poA: list[i - 1].po.externalRef,
                  poB: list[i].po.externalRef,
                  combinedMinor: combined.toString(),
                  thresholdMinor: list[i].limit.toString(),
                },
                confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
              }),
            })
          );
        }
      }
    }
  }

  return findings;
}
