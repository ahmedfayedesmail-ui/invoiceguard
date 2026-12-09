// InvoiceGuard Financial Engine Adapter — Bounded Integration of Phase 1 Spanish Entitlement Registry
// Hardened Cycle 2.1 controls:
// 1. Independent platform legal clearance gate (DEC-01..DEC-11): engine "VERIFIED" never bypasses legal blocks.
// 2. Missing or unknown debtor_type fails closed (NEVER defaults to PRIVATE_COMMERCIAL).
// 3. Full M:N payment allocation preservation (never drops secondary invoices sharing a payment).
// 4. Zero unsafe BigInt -> Number conversions in financial amounts.
// 5. Bank value date strictly separated from posting date (never silently substituted).
// 6. Content-derived source SHA-256 provenance preserved on every finding.

import { OBJECT_TYPE, RELATION_QUALIFIER } from '../../domain/canonical-model.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import {
  CONFIDENCE_LEVEL,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  LEGAL_APPROVAL_STATE,
} from '../../platform/contracts.js';
import { evaluateRulePackLegalClearance } from '../../rules/rule-engine.js';
import { createFinancialFinding, FINDING_DIRECTION, HUMAN_REVIEW_STATE } from '../finding-model.js';

export const ES_ENTITLEMENT_ENGINE_ID = 'es-ley-3-2004-entitlement-adapter';

const KNOWN_DEBTOR_TYPES = new Set(['PRIVATE_COMMERCIAL', 'CONSUMER', 'PUBLIC_ADMINISTRATION']);

function diffUtcDaysIso(aIso, bIso) {
  const ma = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(aIso || ''));
  const mb = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(bIso || ''));
  if (!ma || !mb) return null;
  const ta = Date.UTC(+ma[1], +ma[2] - 1, +ma[3]);
  const tb = Date.UTC(+mb[1], +mb[2] - 1, +mb[3]);
  return Math.floor((tb - ta) / 86400000);
}

function addUtcDaysIso(iso, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days)).toISOString().slice(0, 10);
}

function roundHalfUpBigInt(num, den) {
  if (den <= 0n) throw new Error('ERR_ZERO_DENOMINATOR');
  const q = num / den;
  const r = num % den;
  return r * 2n >= den ? q + 1n : q;
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function normalizeApplicableLaw(governingLaw, jurisdiction) {
  const gl = String(governingLaw ?? '').trim().toUpperCase();
  if (gl === 'ES' || gl === 'SPANISH_LAW' || gl === 'ESPANA' || gl === 'SPAIN') return 'ES';
  if (gl) return gl;
  const jur = String(jurisdiction ?? '').trim().toUpperCase();
  if (jur && jur !== 'ES') return jur;
  return 'UNCERTAIN';
}

function normalizePaymentInstrumentForPhase1(regime) {
  const r = String(regime ?? 'STANDARD_TRANSFER').trim().toUpperCase();
  if (r === 'BANK_TRANSFER' || r === 'SEPA' || r === 'SEPA_TRANSFER' || r === 'WIRE' || r === 'STANDARD_TRANSFER') {
    return 'STANDARD_TRANSFER';
  }
  return r;
}

/**
 * Dynamically resolves Phase 1 Node runtime if present (without static browser JSON import breakage),
 * else uses the embedded isomorphic evaluator sharing ES-LEY-3-2004-v1.1.0 rate intervals.
 */
export async function resolvePhase1Runtime(injectedRuntime = null) {
  if (injectedRuntime?.evaluateDatasetEntitlements && injectedRuntime?.aggregateOfficePortfolio) {
    return { mode: 'INJECTED_PHASE_1_ENGINE', ...injectedRuntime };
  }
  const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (isNode) {
    try {
      const [{ evaluateDatasetEntitlements }, { aggregateOfficePortfolio }] = await Promise.all([
        import('../../entitlement/engine.js'),
        import('../../entitlement/office-aggregator.js'),
      ]);
      return { mode: 'NODE_PHASE_1_ENGINE_ADAPTER', evaluateDatasetEntitlements, aggregateOfficePortfolio };
    } catch {
      // Fall through cleanly if bounded module cannot load in restricted context
    }
  }
  return null;
}

/**
 * Adapts ObjectCentricGraph into Phase 1 Spanish Entitlement Engine inputs.
 * - Preserves exact BigInt minor units (zero Number() casts on money).
 * - Never defaults unknown/missing debtorType to PRIVATE_COMMERCIAL.
 * - Preserves every M:N per-invoice payment allocation without dropping secondary invoices.
 * - Keeps bank value date strictly distinct from posting date.
 */
export function adaptGraphToPhase1Dataset(graph, tenantContext) {
  const arInvoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
  const invoicesOut = [];
  const paymentsOut = [];
  const unknownDebtorInvoices = [];
  const dateUncertainByInvoice = new Map();
  const ambiguousPaymentByInvoice = new Map();

  for (const inv of arInvoices) {
    const a = inv.attributes || {};
    const rawDebtor = a.debtorType ? String(a.debtorType).trim().toUpperCase() : null;
    const isUnknownDebtor = !rawDebtor || !KNOWN_DEBTOR_TYPES.has(rawDebtor);
    const grossMinor = inv.money?.grossMinor !== null && inv.money?.grossMinor !== undefined ? BigInt(inv.money.grossMinor) : null;
    const netMinor = inv.money?.netMinor !== null && inv.money?.netMinor !== undefined ? BigInt(inv.money.netMinor) : null;
    const taxMinor = inv.money?.taxMinor !== null && inv.money?.taxMinor !== undefined ? BigInt(inv.money.taxMinor) : 0n;
    const irpfMinor = inv.money?.irpfMinor !== null && inv.money?.irpfMinor !== undefined ? BigInt(inv.money.irpfMinor) : 0n;

    const performanceStatus = a.performanceStatus
      ? String(a.performanceStatus).trim().toUpperCase()
      : a.performanceConfirmed === true
        ? 'CREDITOR_PERFORMANCE_CONFIRMED'
        : a.performanceConfirmed === false
          ? 'CREDITOR_PERFORMANCE_NOT_CONFIRMED'
          : 'UNSPECIFIED';

    const contractualInterestStatus = a.contractualInterestStatus
      ? String(a.contractualInterestStatus).trim().toUpperCase()
      : a.contractInterestPct !== null && a.contractInterestPct !== undefined && String(a.contractInterestPct).trim() !== ''
        ? 'APPROVED_CONTRACTUAL_FIXED'
        : a.noContractualInterestConfirmed === true
          ? 'CONFIRMED_NO_AGREEMENT'
          : 'UNKNOWN';

    const invRelsAll = graph.getRelationsForObjects([inv.objectId]).map((r) => r.id);
    const hasConsistentNetAndTax = netMinor !== null && grossMinor !== null && netMinor + taxMinor === grossMinor;

    const invRecord = {
      office_id: a.officeId || tenantContext.tenantId,
      end_client_id: a.counterpartyId || inv.attributes?.channel || 'CLIENT_DEFAULT',
      creditor_id: a.officeId || tenantContext.tenantId,
      invoice_id: inv.externalRef,
      invoice_number: a.docId || inv.externalRef,
      currency: inv.money?.currency || tenantContext.baseCurrency,
      invoice_amount_cents: grossMinor !== null ? grossMinor.toString() : null,
      ...(hasConsistentNetAndTax ? { net_amount_cents: netMinor.toString() } : {}),
      tax_amount_cents: taxMinor.toString(),
      irpf_withheld_cents: irpfMinor.toString(),
      invoice_issue_date: a.issueDate || null,
      invoice_receipt_date: a.invoiceReceivedDate || null,
      goods_or_service_receipt_date: a.deliveryDate || null,
      acceptance_date: a.acceptanceDate || null,
      contractual_due_date: a.dueDate || null,
      contractual_payment_terms_days: a.paymentTermsDays ?? null,
      contractual_interest_status: contractualInterestStatus,
      contractual_interest_rate_pct: a.contractInterestPct ?? null,
      performance_status: performanceStatus,
      transaction_jurisdiction: a.jurisdiction || tenantContext.jurisdiction,
      applicable_law: normalizeApplicableLaw(a.governingLaw, a.jurisdiction || tenantContext.jurisdiction),
      debtor_type: rawDebtor || 'UNKNOWN',
      creditor_performance_confirmed: a.performanceConfirmed,
      payment_instrument_regime: normalizePaymentInstrumentForPhase1(a.paymentInstrumentRegime),
      source_file_id: inv.lineages?.[0]?.sourceSha256 || inv.lineages?.[0]?.sourceId || null,
      _sourceObjectId: inv.objectId,
      _counterpartyName: a.counterpartyName,
      _lineages: inv.lineages || [],
      _eventIds: graph.getEventsForObject(inv.objectId).map((e) => e.eventId),
      _relationIds: invRelsAll,
    };

    if (isUnknownDebtor && invRecord.transaction_jurisdiction === 'ES' && invRecord.currency === 'EUR') {
      unknownDebtorInvoices.push(invRecord);
      continue;
    }

    invoicesOut.push(invRecord);

    // M:N Payment Adaptation: process EVERY SETTLES_INVOICE relation for THIS invoice
    // Preserves native Phase 1 engine.js field contract and binds allocation records to bank_transaction_id.
    const payRels = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
    for (const rel of payRels) {
      const p = rel.object;
      const meta = rel.metadata || {};
      const basis = meta.allocationBasis || 'EXPLICIT_REFERENCE';
      const payEvts = graph.getEventsForObject(p.objectId).map((e) => e.eventId);
      if (rel.relationId && !invRecord._relationIds.includes(rel.relationId)) {
        invRecord._relationIds.push(rel.relationId);
      }

      const bankValueDate = meta.bankValueDate || null;
      const settlementDate = meta.settlementDate || null;
      const postingDate = meta.postingDate || null;
      const isReversal = String(p.attributes?.paymentEventType || '').toUpperCase().includes('REVERSAL');
      const bankTxId = p.attributes?.bankTransactionId || p.externalRef;

      if (meta.missingBankValueDate || (!bankValueDate && !settlementDate)) {
        dateUncertainByInvoice.set(inv.externalRef, [
          ...(dateUncertainByInvoice.get(inv.externalRef) || []),
          `Payment ${p.externalRef} lacks bank value date / settlement date (posting date ${postingDate || 'none'} NOT substituted)`,
        ]);
      }

      if (
        basis === 'GROUPED_REMITTANCE_UNSPLIT' ||
        basis === 'EXCESSIVE_ALLOCATION_DISCREPANCY' ||
        basis === 'CROSS_CURRENCY_MISMATCH_BLOCKED' ||
        basis === 'NEGATIVE_ALLOCATION_QUARANTINED' ||
        meta.allocatedMinor === null ||
        meta.allocatedMinor === undefined
      ) {
        ambiguousPaymentByInvoice.set(inv.externalRef, [
          ...(ambiguousPaymentByInvoice.get(inv.externalRef) || []),
          `${basis}:${p.externalRef}`,
        ]);
        paymentsOut.push({
          payment_event_id: `${p.externalRef}::AMBIG::${inv.externalRef}`,
          parent_payment_event_id: p.externalRef,
          bank_transaction_id: bankTxId,
          office_id: invRecord.office_id,
          end_client_id: invRecord.end_client_id,
          invoice_reference: a.docId || inv.externalRef,
          payment_amount_cents: '0',
          payment_currency: meta.currency || p.money?.currency || invRecord.currency,
          // Strictly NEVER substitute postingDate for value_date or payment_date!
          value_date: bankValueDate,
          payment_date: settlementDate || bankValueDate || null,
          posting_date: postingDate,
          reversal_status: isReversal ? 'REVERSED' : 'NONE',
          allocation_evidence: 'UNALLOCATED_AMBIGUOUS',
          _paymentObjectId: p.objectId,
          _relationId: rel.relationId || null,
          _eventIds: payEvts,
          _lineages: p.lineages || [],
        });
        continue;
      }

      const allocMinor = BigInt(meta.allocatedMinor);
      paymentsOut.push({
        payment_event_id: `${p.externalRef}::ALLOC::${inv.externalRef}`,
        parent_payment_event_id: p.externalRef,
        bank_transaction_id: bankTxId,
        office_id: invRecord.office_id,
        end_client_id: invRecord.end_client_id,
        invoice_reference: a.docId || inv.externalRef,
        payment_amount_cents: allocMinor.toString(),
        payment_currency: meta.currency || p.money?.currency || invRecord.currency,
        // Strictly use bankValueDate or explicit settlementDate — NEVER substitute postingDate!
        value_date: bankValueDate,
        payment_date: settlementDate || bankValueDate || null,
        posting_date: postingDate,
        reversal_status: isReversal ? 'REVERSED' : 'NONE',
        allocation_evidence: 'EXPLICIT_INVOICE_MATCH',
        _paymentObjectId: p.objectId,
        _relationId: rel.relationId || null,
        _eventIds: payEvts,
        _lineages: p.lineages || [],
      });
    }
  }

  return {
    invoices: invoicesOut,
    payments: paymentsOut,
    unknownDebtorInvoices,
    dateUncertainByInvoice,
    ambiguousPaymentByInvoice,
  };
}

/**
 * Evaluates ES Ley 3/2004 late-payment interest & €40 compensation findings through the bounded Phase 1 adapter
 * with independent platform legal clearance enforcement (DEC-01..DEC-11).
 */
export async function runEsLatePaymentAdapter({
  graph,
  artifacts,
  rulePack,
  tenantContext,
  entitlementRuntime = null,
}) {
  const legalClearance = evaluateRulePackLegalClearance(rulePack, tenantContext.legalApprovals);
  const {
    invoices,
    payments,
    unknownDebtorInvoices,
    dateUncertainByInvoice,
    ambiguousPaymentByInvoice,
  } = adaptGraphToPhase1Dataset(graph, tenantContext);

  const findings = [];

  // Always emit explicit review findings for ES/EUR invoices missing debtor_type (NEVER assume PRIVATE_COMMERCIAL)
  for (const unk of unknownDebtorInvoices) {
    findings.push(
      buildMissingEvidenceFinding(
        unk,
        'UNKNOWN_OR_MISSING_DEBTOR_TYPE',
        'Debtor type is missing or unrecognized; platform refuses to assume PRIVATE_COMMERCIAL (could be CONSUMER or PUBLIC_ADMINISTRATION excluded under Ley 3/2004 Art. 3).',
        rulePack,
        legalClearance,
        artifacts,
        tenantContext
      )
    );
  }

  if (!invoices.length) {
    return {
      findings,
      adapterMode: unknownDebtorInvoices.length ? 'DEBTOR_TYPE_REVIEW_ONLY' : 'NO_AR_INVOICES',
      officeSummary: null,
      legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
      isLegallyCleared: legalClearance.isLegallyCleared,
      blockingDecisions: legalClearance.unresolvedBlockingDecisions,
    };
  }

  const runtime = await resolvePhase1Runtime(entitlementRuntime);
  const cutoff = tenantContext.observationCutoffDate;

  if (runtime) {
    try {
      const cleanInvoices = invoices.map(
        ({ _sourceObjectId, _counterpartyName, _lineages, _eventIds, _relationIds, ...clean }) => clean
      );
      const cleanPayments = payments.map(({ _paymentObjectId, _relationId, _eventIds, _lineages, ...clean }) => clean);

      const evalResult = runtime.evaluateDatasetEntitlements({
        consent_granted: tenantContext.consentGranted,
        calculation_cutoff_date: cutoff,
        invoices: cleanInvoices,
        payments: cleanPayments,
      });

      const objByRef = new Map(invoices.map((i) => [i.invoice_id, i]));
      const payLineagesByInv = new Map();
      const payObjIdsByInv = new Map();
      const payRelIdsByInv = new Map();
      const payEvtIdsByInv = new Map();
      for (const p of payments) {
        if (!payLineagesByInv.has(p.invoice_reference)) payLineagesByInv.set(p.invoice_reference, []);
        payLineagesByInv.get(p.invoice_reference).push(...(p._lineages || []));
        if (p._paymentObjectId) {
          if (!payObjIdsByInv.has(p.invoice_reference)) payObjIdsByInv.set(p.invoice_reference, []);
          payObjIdsByInv.get(p.invoice_reference).push(p._paymentObjectId);
        }
        if (p._relationId) {
          if (!payRelIdsByInv.has(p.invoice_reference)) payRelIdsByInv.set(p.invoice_reference, []);
          payRelIdsByInv.get(p.invoice_reference).push(p._relationId);
        }
        if (p._eventIds?.length) {
          if (!payEvtIdsByInv.has(p.invoice_reference)) payEvtIdsByInv.set(p.invoice_reference, []);
          payEvtIdsByInv.get(p.invoice_reference).push(...p._eventIds);
        }
      }

      const rawItems = evalResult.invoice_results || evalResult.results || [];
      for (const item of rawItems) {
        const src = objByRef.get(item.invoice_id);
        const clsObj = typeof item.classification === 'object' && item.classification !== null ? item.classification : null;
        const engineFinState = clsObj ? clsObj.financial_state : item.classification;
        const engineOpStatus = clsObj ? clsObj.operational_status : item.classification;
        const reasons = item.reason_codes || item.reasons || [];

        const mv = item.monetary_values || {};
        const fc = item.fixed_compensation || {};
        const verifiedInt = BigInt(mv.verified_interest_cents ?? item.verified_interest_cents ?? 0);
        const verifiedFix = BigInt(fc.verified_fixed_compensation_cents ?? item.verified_fixed_comp_cents ?? 0);
        const potentialInt = BigInt(mv.potential_interest_cents ?? item.potential_interest_cents ?? 0);
        const potentialFix = BigInt(fc.potential_fixed_compensation_cents ?? item.potential_fixed_comp_cents ?? 0);

        const engineSaidVerified = engineFinState === 'VERIFIED';
        const amountMinor = engineSaidVerified ? verifiedInt + verifiedFix : potentialInt + potentialFix;

        const dateUncertainties = dateUncertainByInvoice.get(item.invoice_id) || [];
        const ambigPayments = ambiguousPaymentByInvoice.get(item.invoice_id) || [];

        if (amountMinor <= 0n) {
          if (
            engineOpStatus === 'REVIEW_REQUIRED' ||
            engineOpStatus === 'INSUFFICIENT_DATA' ||
            engineOpStatus === 'CALCULATION_BLOCKED' ||
            dateUncertainties.length > 0 ||
            ambigPayments.length > 0
          ) {
            if (src) {
              findings.push(
                buildMissingEvidenceFinding(
                  src,
                  reasons[0] || engineOpStatus || 'INSUFFICIENT_DATA',
                  `Engine classified ${item.invoice_id} as ${engineOpStatus} (${reasons.join(', ') || 'missing required evidence'}).`,
                  rulePack,
                  legalClearance,
                  artifacts,
                  tenantContext,
                  [...dateUncertainties, ...ambigPayments]
                )
              );
            }
          }
          continue;
        }

        // CRITICAL CYCLE 2.1 LEGAL SAFETY INVARIANT:
        // Engine "VERIFIED" NEVER bypasses platform's independent legal clearance gate (DEC-01..DEC-11)
        // nor missing bank value date / ambiguous payment gates.
        const hasEvidenceBlocker = dateUncertainties.length > 0 || ambigPayments.length > 0;
        const canRepresentAsVerified = engineSaidVerified && legalClearance.isLegallyCleared && !hasEvidenceBlocker;

        const finalFinancialState = canRepresentAsVerified
          ? FINANCIAL_VALUE_STATE.VERIFIED_VALUE
          : FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY;
        const finalConfidence = canRepresentAsVerified
          ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC
          : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW;

        const unresolvedAssumptions = [
          ...(legalClearance.isLegallyCleared
            ? []
            : [
                `LEGAL_CLEARANCE_BLOCKED: Decisions [${legalClearance.unresolvedBlockingDecisions.join(', ')}] remain BLOCKED_PENDING_LEGAL_DECISION; calculation engine status "${engineFinState}" is provisional and cannot be treated as legally cleared.`,
                ...legalClearance.unresolvedDetails.map((d) => `${d.decisionId}: ${d.description}`),
              ]),
          ...dateUncertainties,
          ...ambigPayments.map((ap) => `AMBIGUOUS_PAYMENT_ALLOCATION:${ap}`),
        ];

        const missingEv = [
          ...(legalClearance.isLegallyCleared
            ? []
            : [`Documented Spanish Commercial Counsel approval required for: ${legalClearance.unresolvedBlockingDecisions.join(', ')}`]),
          ...dateUncertainties,
          ...ambigPayments,
        ];

        const linkedPayObjIds = payObjIdsByInv.get(src?.invoice_number || item.invoice_id) || [];
        const linkedPayLineages = payLineagesByInv.get(src?.invoice_number || item.invoice_id) || [];
        const linkedPayRelIds = payRelIdsByInv.get(src?.invoice_number || item.invoice_id) || [];
        const linkedPayEvtIds = payEvtIdsByInv.get(src?.invoice_number || item.invoice_id) || [];
        const allObjIds = [...(src ? [src._sourceObjectId] : []), ...linkedPayObjIds];
        const allLineages = [...(src?._lineages || []), ...linkedPayLineages];
        const allEventIds = [...(src?._eventIds || []), ...linkedPayEvtIds];
        const allRelationIds = [...(src?._relationIds || []), ...linkedPayRelIds];

        findings.push(
          createFinancialFinding({
            findingId: `FND-ES-LEY3-${item.invoice_id}`,
            engineId: ES_ENTITLEMENT_ENGINE_ID,
            findingType: 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT',
            direction: FINDING_DIRECTION.RECOVERY_INFLOW,
            tenantId: tenantContext.tenantId,
            entityId: tenantContext.legalEntityId,
            processDomain: 'ORDER_TO_CASH',
            objectIds: allObjIds,
            counterpartyName: src?._counterpartyName || null,
            currency: 'EUR',
            amountMinor,
            financialState: finalFinancialState,
            confidence: finalConfidence,
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
            humanReviewState: HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
            title: `Spanish Ley 3/2004 ${canRepresentAsVerified ? 'legally cleared entitlement' : 'provisional entitlement (LEGAL HOLD)'}: Invoice ${item.invoice_id}`,
            explanation: `Due ${item.due_date?.date || item.due_date?.effective_due_date || 'N/A'}. Engine state: ${engineFinState || engineOpStatus}. Platform legal clearance: ${legalClearance.legalApprovalState}${legalClearance.unresolvedBlockingDecisions.length ? ` (unresolved: ${legalClearance.unresolvedBlockingDecisions.join(', ')})` : ''}. Calculated provisional total: ${formatMinorWithCurrency(amountMinor, 'EUR')}.`,
            recommendedIntervention: canRepresentAsVerified
              ? 'Confirm human review in Action Center before issuing external claim dossier.'
              : `Blocked pending resolution of [${legalClearance.unresolvedBlockingDecisions.join(', ')}]${hasEvidenceBlocker ? ' and payment/date evidence gaps' : ''}; do not issue external statutory demand.`,
            effortLevel: 'LOW',
            reversibility: 'HIGH',
            evidence: createEvidenceEnvelope({
              findingKey: `ES_LEY3:${item.invoice_id}`,
              sourceArtifacts: artifacts,
              recordLineages: allLineages,
              objectIds: allObjIds,
              eventIds: allEventIds,
              relationIds: allRelationIds,
              rulePackId: rulePack.rulePackId,
              ruleVersion: rulePack.version,
              legalCitations: rulePack.primarySources,
              formulaExpression: 'sum(segment_principal_cents * rate_micros * days / (1e8 * year_day_basis)) + art8_fixed_4000_cents',
              inputsSnapshot: {
                engineFinancialState: engineFinState,
                engineOperationalStatus: engineOpStatus,
                platformLegalApprovalState: legalClearance.legalApprovalState,
                unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
                dueDate: item.due_date,
                verifiedInterestCents: verifiedInt.toString(),
                verifiedFixedCompCents: verifiedFix.toString(),
                potentialInterestCents: potentialInt.toString(),
                potentialFixedCompCents: potentialFix.toString(),
                totalMinor: amountMinor.toString(),
              },
              assumptions: unresolvedAssumptions,
              missingEvidence: missingEv,
              confidence: finalConfidence,
            }),
            metadata: {
              engineCalculationState: engineFinState,
              engineOperationalStatus: engineOpStatus,
              legalApprovalState: legalClearance.legalApprovalState,
              isLegallyCleared: legalClearance.isLegallyCleared,
              unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
              phase1RawResult: item,
            },
          })
        );
      }

      const officeSummary = runtime.aggregateOfficePortfolio({
        evalResult,
        office_id: tenantContext.tenantId,
        observation_start_date: '2026-01-01',
        observation_end_date: cutoff,
      });

      return {
        findings,
        adapterMode: runtime.mode,
        officeSummary,
        legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
        isLegallyCleared: legalClearance.isLegallyCleared,
        approvalVerificationMode: legalClearance.approvalVerificationMode,
        cryptographicallyVerified: legalClearance.cryptographicallyVerified,
        blockingDecisions: legalClearance.unresolvedBlockingDecisions,
      };
    } catch {
      // Fall through cleanly to isomorphic evaluator only if injected/node runtime throws
    }
  }

  // Isomorphic browser-safe Ley 3/2004 evaluator (same rational math, M:N allocations, & fail-closed legal blocks)
  for (const inv of invoices) {
    if (inv.transaction_jurisdiction !== 'ES' || inv.currency !== 'EUR' || inv.debtor_type !== 'PRIVATE_COMMERCIAL') {
      continue;
    }
    const principal = inv.invoice_amount_cents ? BigInt(inv.invoice_amount_cents) : 0n;
    if (principal <= 0n) continue;

    const supplyStart = inv.acceptance_date || inv.goods_or_service_receipt_date;
    const dueDate = inv.contractual_due_date || (supplyStart ? addUtcDaysIso(supplyStart, inv.contractual_payment_terms_days ?? 30) : null);
    if (!dueDate || !supplyStart) {
      findings.push(
        buildMissingEvidenceFinding(
          inv,
          'MISSING_SUPPLY_OR_DUE_DATE',
          'Missing goods/service receipt or due date blocks Ley 3/2004 Art. 4 maturity determination.',
          rulePack,
          legalClearance,
          artifacts,
          tenantContext
        )
      );
      continue;
    }

    const invAllPayments = payments.filter((p) => p.invoice_reference === inv.invoice_number);
    const hasAmbiguousPay = invAllPayments.some((p) => p.allocation_evidence === 'UNALLOCATED_AMBIGUOUS');
    const missingBankDatePay = invAllPayments.filter((p) => !p.value_date && !p.payment_date);
    const validPayments = invAllPayments
      .filter((p) => p.allocation_evidence === 'EXPLICIT_INVOICE_MATCH' && (p.value_date || p.payment_date) && p.reversal_status !== 'REVERSED')
      .sort((a, b) => (a.value_date || a.payment_date).localeCompare(b.value_date || b.payment_date));

    if (hasAmbiguousPay || missingBankDatePay.length > 0) {
      const reasons = [
        ...(hasAmbiguousPay ? ['AMBIGUOUS_OR_UNSPLIT_PAYMENT_ALLOCATION'] : []),
        ...(missingBankDatePay.length > 0 ? ['MISSING_BANK_VALUE_DATE_POSTING_DATE_NOT_SUBSTITUTED'] : []),
      ];
      findings.push(
        buildMissingEvidenceFinding(
          inv,
          reasons.join('; '),
          'Payment allocation or bank value date is missing/ambiguous; engine refuses to fabricate settlement dates or allocations.',
          rulePack,
          legalClearance,
          artifacts,
          tenantContext,
          reasons
        )
      );
      continue;
    }

    // Build step-down principal timeline across valid M:N partial payments
    const moraStart = addUtcDaysIso(dueDate, 1);
    let balance = principal;
    const postDueMap = new Map();
    for (const p of validPayments) {
      const amt = BigInt(p.payment_amount_cents || '0');
      const effPayDate = p.value_date || p.payment_date;
      if (effPayDate <= dueDate) {
        balance = balance > amt ? balance - amt : 0n;
      } else if (effPayDate <= cutoff) {
        postDueMap.set(effPayDate, (postDueMap.get(effPayDate) ?? 0n) + amt);
      }
    }
    if (balance <= 0n || moraStart > cutoff) continue;

    let num = 0n;
    let den = 1n;
    let missingRatePeriod = false;
    let totalLateDays = 0;
    let cur = moraStart;

    while (cur <= cutoff && balance > 0n) {
      const rateRec = rulePack.statutoryRates.find((r) => cur >= r.start && cur <= r.end);
      if (!rateRec) {
        missingRatePeriod = true;
        break;
      }
      const yr = Number(cur.slice(0, 4));
      const yearDays = isLeapYear(yr) ? 366n : 365n;
      const sNum = balance * rateRec.rateMicros;
      const sDen = 100000000n * yearDays;
      num = num * sDen + sNum * den;
      den = den * sDen;
      totalLateDays++;

      if (postDueMap.has(cur)) {
        const red = postDueMap.get(cur);
        balance = balance > red ? balance - red : 0n;
      }
      cur = addUtcDaysIso(cur, 1);
    }

    if (missingRatePeriod) {
      findings.push(
        buildMissingEvidenceFinding(
          inv,
          'UNCOVERED_BOE_RATE_PERIOD',
          'Accrual period extends beyond published official BOE statutory rate registry.',
          rulePack,
          legalClearance,
          artifacts,
          tenantContext
        )
      );
      continue;
    }
    if (totalLateDays <= 0) continue;

    const interestCents = roundHalfUpBigInt(num, den);
    const fixedCompCents = BigInt(rulePack.fixedRecoveryCents);
    const totalCents = interestCents + fixedCompCents;
    const engineVerified = inv.creditor_performance_confirmed === true;
    const canRepresentAsVerified = engineVerified && legalClearance.isLegallyCleared;

    const finalFinancialState = canRepresentAsVerified
      ? FINANCIAL_VALUE_STATE.VERIFIED_VALUE
      : FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY;
    const finalConfidence = canRepresentAsVerified
      ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC
      : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW;

    const unresolvedAssumptions = legalClearance.isLegallyCleared
      ? []
      : [
          `LEGAL_CLEARANCE_BLOCKED: Decisions [${legalClearance.unresolvedBlockingDecisions.join(', ')}] remain BLOCKED_PENDING_LEGAL_DECISION.`,
          ...legalClearance.unresolvedDetails.map((d) => `${d.decisionId}: ${d.description}`),
        ];

    const payObjIds = validPayments.map((p) => p._paymentObjectId).filter(Boolean);
    const payLineages = validPayments.flatMap((p) => p._lineages || []);

    findings.push(
      createFinancialFinding({
        findingId: `FND-ES-LEY3-${inv.invoice_id}`,
        engineId: ES_ENTITLEMENT_ENGINE_ID,
        findingType: 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT',
        direction: FINDING_DIRECTION.RECOVERY_INFLOW,
        tenantId: tenantContext.tenantId,
        entityId: tenantContext.legalEntityId,
        processDomain: 'ORDER_TO_CASH',
        objectIds: [inv._sourceObjectId, ...payObjIds],
        counterpartyName: inv._counterpartyName || null,
        currency: 'EUR',
        amountMinor: totalCents,
        financialState: finalFinancialState,
        confidence: finalConfidence,
        rulePackId: rulePack.rulePackId,
        ruleVersion: rulePack.version,
        legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
        humanReviewState: HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
        title: `Spanish Ley 3/2004 ${canRepresentAsVerified ? 'legally cleared entitlement' : 'provisional entitlement (LEGAL HOLD)'}: ${inv.invoice_id}`,
        explanation: `Due ${dueDate}, ${totalLateDays} late day(s). Statutory interest ${formatMinorWithCurrency(interestCents, 'EUR')} + ${formatMinorWithCurrency(fixedCompCents, 'EUR')} fixed indemnity. Legal status: ${legalClearance.legalApprovalState}${legalClearance.unresolvedBlockingDecisions.length ? ` (unresolved: ${legalClearance.unresolvedBlockingDecisions.join(', ')})` : ''}.`,
        recommendedIntervention: canRepresentAsVerified
          ? 'Confirm human review in Action Center before issuing claim dossier.'
          : `Resolve legal sign-off [${legalClearance.unresolvedBlockingDecisions.join(', ')}]${!engineVerified ? ' and confirm Art. 6 creditor performance evidence' : ''} before any external claim.`,
        effortLevel: 'LOW',
        reversibility: 'HIGH',
        evidence: createEvidenceEnvelope({
          findingKey: `ES_LEY3_ISO:${inv.invoice_id}`,
          sourceArtifacts: artifacts,
          recordLineages: [...(inv._lineages || []), ...payLineages],
          objectIds: [inv._sourceObjectId, ...payObjIds],
          eventIds: [...(inv._eventIds || []), ...validPayments.flatMap((p) => p._eventIds || [])],
          relationIds: [...(inv._relationIds || []), ...validPayments.map((p) => p._relationId).filter(Boolean)],
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          legalCitations: rulePack.primarySources,
          formulaExpression: 'roundHalfUp(sum(daily_balance_cents * boe_micros / (1e8 * year_basis))) + 4000',
          inputsSnapshot: {
            dueDate,
            moraStart,
            cutoff,
            totalLateDays,
            interestCents: interestCents.toString(),
            fixedCompCents: fixedCompCents.toString(),
            engineVerified,
            platformLegalApprovalState: legalClearance.legalApprovalState,
            unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
          },
          assumptions: unresolvedAssumptions,
          missingEvidence: legalClearance.isLegallyCleared
            ? engineVerified
              ? []
              : ['Art. 6 creditor performance confirmation']
            : [
                `Documented Spanish Commercial Counsel approval required for: ${legalClearance.unresolvedBlockingDecisions.join(', ')}`,
                ...(engineVerified ? [] : ['Art. 6 creditor performance confirmation']),
              ],
          confidence: finalConfidence,
        }),
        metadata: {
          engineCalculationState: engineVerified ? 'VERIFIED' : 'REVIEW_REQUIRED',
          legalApprovalState: legalClearance.legalApprovalState,
          isLegallyCleared: legalClearance.isLegallyCleared,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
        },
      })
    );
  }

  return {
    findings,
    adapterMode: 'ISOMORPHIC_BROWSER_ES_PACK',
    officeSummary: {
      office_id: tenantContext.tenantId,
      threshold_500_eur_cents: 50000,
      legal_signoff_status: legalClearance.legalApprovalState,
      is_legally_cleared: legalClearance.isLegallyCleared,
    },
    legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
    isLegallyCleared: legalClearance.isLegallyCleared,
    blockingDecisions: legalClearance.unresolvedBlockingDecisions,
  };
}

function buildMissingEvidenceFinding(
  inv,
  reason,
  explanationText,
  rulePack,
  legalClearance,
  artifacts,
  tenantContext,
  extraMissing = []
) {
  const unresolved = legalClearance.unresolvedBlockingDecisions || [];
  return createFinancialFinding({
    findingId: `FND-ES-REVIEW-${inv.invoice_id}`,
    engineId: ES_ENTITLEMENT_ENGINE_ID,
    findingType: 'ES_LEY3_2004_MISSING_EVIDENCE_REVIEW',
    direction: FINDING_DIRECTION.RECOVERY_INFLOW,
    tenantId: tenantContext.tenantId,
    entityId: tenantContext.legalEntityId,
    processDomain: 'ORDER_TO_CASH',
    objectIds: inv._sourceObjectId ? [inv._sourceObjectId] : [],
    counterpartyName: inv._counterpartyName || null,
    currency: 'EUR',
    amountMinor: 0n,
    financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
    confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
    rulePackId: rulePack.rulePackId,
    ruleVersion: rulePack.version,
    legalSignOffStatus: legalClearance.legalApprovalState,
          legalApprovalState: legalClearance.legalApprovalState,
          unresolvedBlockingDecisions: legalClearance.unresolvedBlockingDecisions,
    title: `Spanish Ley 3/2004 held (${reason}): ${inv.invoice_id}`,
    explanation: `${explanationText} Legal status: ${legalClearance.legalApprovalState}.`,
    recommendedIntervention: 'Resolve missing evidence / classification gate and legal sign-off before calculation.',
    evidence: createEvidenceEnvelope({
      findingKey: `ES_HELD:${inv.invoice_id}:${reason}`,
      sourceArtifacts: artifacts,
      recordLineages: inv._lineages || [],
      objectIds: inv._sourceObjectId ? [inv._sourceObjectId] : [],
      eventIds: inv._eventIds || [],
      relationIds: inv._relationIds || [],
      rulePackId: rulePack.rulePackId,
      ruleVersion: rulePack.version,
      legalCitations: rulePack.primarySources,
      inputsSnapshot: {
        invoiceId: inv.invoice_id,
        debtorType: inv.debtor_type,
        reason,
        unresolvedBlockingDecisions: unresolved,
      },
      assumptions: unresolved.length
        ? [`LEGAL_CLEARANCE_BLOCKED: [${unresolved.join(', ')}] remain BLOCKED_PENDING_LEGAL_DECISION.`]
        : [],
      missingEvidence: [reason, ...extraMissing],
      confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
    }),
    metadata: {
      legalApprovalState: legalClearance.legalApprovalState,
      isLegallyCleared: legalClearance.isLegallyCleared,
      unresolvedBlockingDecisions: unresolved,
      holdReason: reason,
    },
  });
}
