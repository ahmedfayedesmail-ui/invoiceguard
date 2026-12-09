// InvoiceGuard Financial Engine Adapter — Bounded Integration of Phase 1 Spanish Entitlement Registry
// Preserves locked Phase 1 code untouched, enforces strict ES + EUR jurisdiction scope,
// and never hides provisional DEC-01..DEC-11 legal holds.

import { OBJECT_TYPE, RELATION_QUALIFIER } from '../../domain/canonical-model.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import { CONFIDENCE_LEVEL, FINANCIAL_VALUE_STATE } from '../../platform/contracts.js';
import { createFinancialFinding, FINDING_DIRECTION, HUMAN_REVIEW_STATE } from '../finding-model.js';

export const ES_ENTITLEMENT_ENGINE_ID = 'es-ley-3-2004-entitlement-adapter';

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

export function adaptGraphToPhase1Dataset(graph, tenantContext) {
  const arInvoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
  const invoicesOut = [];
  const paymentsOut = [];
  const seenPaymentIds = new Set();

  for (const inv of arInvoices) {
    const a = inv.attributes || {};
    invoicesOut.push({
      office_id: a.officeId || tenantContext.tenantId,
      end_client_id: a.counterpartyId || inv.attributes?.channel || 'CLIENT_DEFAULT',
      creditor_id: a.officeId || tenantContext.tenantId,
      invoice_id: inv.externalRef,
      invoice_number: a.docId || inv.externalRef,
      currency: inv.money?.currency || tenantContext.baseCurrency,
      gross_amount_cents: inv.money?.grossMinor !== null && inv.money?.grossMinor !== undefined ? Number(inv.money.grossMinor) : null,
      net_amount_cents: inv.money?.netMinor !== null && inv.money?.netMinor !== undefined ? Number(inv.money.netMinor) : null,
      vat_amount_cents: inv.money?.taxMinor !== null && inv.money?.taxMinor !== undefined ? Number(inv.money.taxMinor) : null,
      irpf_withholding_cents: inv.money?.irpfMinor !== null && inv.money?.irpfMinor !== undefined ? Number(inv.money.irpfMinor) : 0,
      invoice_issue_date: a.issueDate || null,
      invoice_receipt_date: a.invoiceReceivedDate || null,
      goods_or_service_receipt_date: a.deliveryDate || null,
      acceptance_date: a.acceptanceDate || null,
      contractual_payment_date: a.dueDate || null,
      contract_payment_terms_days: a.paymentTermsDays ?? null,
      contractual_interest_rate_pct: a.contractInterestPct ?? null,
      transaction_jurisdiction: a.jurisdiction || tenantContext.jurisdiction,
      governing_law: a.governingLaw || (a.jurisdiction === 'ES' ? 'SPANISH_LAW' : null),
      debtor_type: a.debtorType || 'PRIVATE_COMMERCIAL',
      creditor_performance_confirmed: a.performanceConfirmed,
      payment_instrument_regime: a.paymentInstrumentRegime || 'BANK_TRANSFER',
      _sourceObjectId: inv.objectId,
      _counterpartyName: a.counterpartyName,
      _lineages: inv.lineages || [],
    });

    const payRels = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
    for (const rel of payRels) {
      const p = rel.object;
      if (seenPaymentIds.has(p.objectId)) continue;
      seenPaymentIds.add(p.objectId);
      paymentsOut.push({
        payment_id: p.externalRef,
        invoice_number: a.docId || inv.externalRef,
        paid_amount_cents: rel.metadata?.allocatedMinor ? Number(rel.metadata.allocatedMinor) : Number(p.money?.grossMinor ?? 0n),
        funds_received_date: p.attributes?.settlementValueDate || null,
        bank_value_date: p.attributes?.settlementValueDate || null,
        posting_date: p.attributes?.postingDate || null,
        event_type: p.attributes?.paymentEventType || 'PAYMENT',
      });
    }
  }

  return { invoices: invoicesOut, payments: paymentsOut };
}

/**
 * Evaluates ES Ley 3/2004 late-payment interest & €40 compensation findings through the bounded Phase 1 adapter
 * (using native Phase 1 engine when supplied/in Node, or isomorphic ES-LEY-3-2004 Rule Pack evaluation in browser).
 */
export async function runEsLatePaymentAdapter({
  graph,
  artifacts,
  rulePack,
  tenantContext,
  entitlementRuntime = null,
}) {
  const { invoices, payments } = adaptGraphToPhase1Dataset(graph, tenantContext);
  if (!invoices.length) {
    return {
      findings: [],
      adapterMode: 'NO_AR_INVOICES',
      officeSummary: null,
      legalSignOffStatus: rulePack.legalSignOffStatus,
      blockingDecisions: rulePack.blockingDecisions,
    };
  }

  const runtime = await resolvePhase1Runtime(entitlementRuntime);
  const cutoff = tenantContext.observationCutoffDate;

  if (runtime) {
    try {
      const evalResult = runtime.evaluateDatasetEntitlements({
        consent_granted: tenantContext.consentGranted,
        cutoff_date: cutoff,
        invoices: invoices.map(({ _sourceObjectId, _counterpartyName, _lineages, ...clean }) => clean),
        payments,
      });

      const objByRef = new Map(invoices.map((i) => [i.invoice_id, i]));
      const findings = [];

      for (const item of evalResult.results || []) {
        const src = objByRef.get(item.invoice_id);
        const totalCents =
          BigInt(item.verified_interest_cents ?? 0) +
          BigInt(item.verified_fixed_comp_cents ?? 0) +
          BigInt(item.potential_interest_cents ?? 0) +
          BigInt(item.potential_fixed_comp_cents ?? 0);
        if (totalCents <= 0n && item.classification !== 'REVIEW_REQUIRED' && item.classification !== 'INSUFFICIENT_DATA') {
          continue;
        }
        const isVerified = item.classification === 'VERIFIED';
        const amountMinor = isVerified
          ? BigInt(item.verified_interest_cents ?? 0) + BigInt(item.verified_fixed_comp_cents ?? 0)
          : BigInt(item.potential_interest_cents ?? 0) + BigInt(item.potential_fixed_comp_cents ?? 0);
        if (amountMinor <= 0n) continue;

        findings.push(
          createFinancialFinding({
            findingId: `FND-ES-LEY3-${item.invoice_id}`,
            engineId: ES_ENTITLEMENT_ENGINE_ID,
            findingType: 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT',
            direction: FINDING_DIRECTION.RECOVERY_INFLOW,
            tenantId: tenantContext.tenantId,
            entityId: tenantContext.legalEntityId,
            processDomain: 'ORDER_TO_CASH',
            objectIds: src ? [src._sourceObjectId] : [],
            counterpartyName: src?._counterpartyName || null,
            currency: 'EUR',
            amountMinor,
            financialState: isVerified ? FINANCIAL_VALUE_STATE.VERIFIED_VALUE : FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
            confidence: isVerified ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            rulePackId: rulePack.rulePackId,
            ruleVersion: rulePack.version,
            legalSignOffStatus: rulePack.legalSignOffStatus,
            humanReviewState: HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
            title: `Spanish Ley 3/2004 claim (${item.classification}): Invoice ${item.invoice_id}`,
            explanation: `Due ${item.due_date?.effective_due_date || 'N/A'}. Classification: ${item.classification}. Reason: ${(item.reasons || []).join('; ') || 'Statutory accrual met under provisional DEC-01..DEC-11 conventions'}.`,
            recommendedIntervention: isVerified
              ? 'Verify DEC-01..DEC-11 counsel approval, confirm human review, and export Claim Dossier ZIP+PDF from Phase 1 workbench.'
              : `Resolve ${item.classification} gate (${(item.reasons || []).join(', ')}) prior to third-party demand.`,
            effortLevel: 'LOW',
            reversibility: 'HIGH',
            evidence: createEvidenceEnvelope({
              findingKey: `ES_LEY3:${item.invoice_id}`,
              sourceArtifacts: artifacts,
              recordLineages: src?._lineages || [],
              objectIds: src ? [src._sourceObjectId] : [],
              rulePackId: rulePack.rulePackId,
              ruleVersion: rulePack.version,
              legalCitations: rulePack.primarySources,
              formulaExpression: 'sum(segment_principal_cents * rate_micros * days / (1e8 * year_day_basis)) + art8_fixed_4000_cents',
              inputsSnapshot: {
                classification: item.classification,
                dueDate: item.due_date,
                verifiedInterestCents: item.verified_interest_cents,
                verifiedFixedCompCents: item.verified_fixed_comp_cents,
                potentialInterestCents: item.potential_interest_cents,
                potentialFixedCompCents: item.potential_fixed_comp_cents,
                provisionalBlockingDecisions: rulePack.blockingDecisions,
              },
              assumptions: [rulePack.provisionalNote],
              confidence: isVerified ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            }),
            metadata: { phase1RawResult: item },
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
        legalSignOffStatus: rulePack.legalSignOffStatus,
        blockingDecisions: rulePack.blockingDecisions,
      };
    } catch {
      // Fallback below if injected runtime schema diverges on custom dataset
    }
  }

  // Isomorphic browser-safe Ley 3/2004 evaluator (same rational math & fail-closed checks)
  const findings = [];
  for (const inv of invoices) {
    if (inv.transaction_jurisdiction !== 'ES' || inv.currency !== 'EUR' || inv.debtor_type !== 'PRIVATE_COMMERCIAL') {
      continue;
    }
    if (!inv.gross_amount_cents || inv.gross_amount_cents <= 0) continue;

    const supplyStart = inv.acceptance_date || inv.goods_or_service_receipt_date;
    const dueDate = inv.contractual_payment_date || (supplyStart ? addUtcDaysIso(supplyStart, inv.contract_payment_terms_days ?? 30) : null);
    if (!dueDate || !supplyStart) {
      findings.push(buildMissingEvidenceFinding(inv, 'MISSING_SUPPLY_OR_DUE_DATE', rulePack, artifacts, tenantContext));
      continue;
    }

    const invPayments = payments
      .filter((p) => p.invoice_number === inv.invoice_number && p.funds_received_date)
      .sort((a, b) => a.funds_received_date.localeCompare(b.funds_received_date));
    const endDate = invPayments.length ? invPayments[invPayments.length - 1].funds_received_date : cutoff;
    const moraStart = addUtcDaysIso(dueDate, 1);
    const delayDays = diffUtcDaysIso(moraStart, endDate);
    if (delayDays === null || delayDays < 0) continue;

    // Evaluate multi-semester exact statutory interest across BOE periods
    const principal = BigInt(inv.gross_amount_cents);
    let num = 0n;
    let den = 1n;
    let missingRatePeriod = false;

    const cursorEnd = endDate;
    let cur = moraStart;
    while (cur <= cursorEnd) {
      const rateRec = rulePack.statutoryRates.find((r) => cur >= r.start && cur <= r.end);
      if (!rateRec) {
        missingRatePeriod = true;
        break;
      }
      const yr = Number(cur.slice(0, 4));
      const yrEnd = `${yr}-12-31`;
      const segEnd = [cursorEnd, rateRec.end, yrEnd].sort()[0];
      const segDays = BigInt(diffUtcDaysIso(cur, segEnd) + 1);
      const yearDays = isLeapYear(yr) ? 366n : 365n;

      const sNum = principal * rateRec.rateMicros * segDays;
      const sDen = 100000000n * yearDays;
      // Add fraction cleanly
      const nextNum = num * sDen + sNum * den;
      const nextDen = den * sDen;
      num = nextNum;
      den = nextDen;
      cur = addUtcDaysIso(segEnd, 1);
    }

    if (missingRatePeriod) {
      findings.push(buildMissingEvidenceFinding(inv, 'UNCOVERED_BOE_RATE_PERIOD', rulePack, artifacts, tenantContext));
      continue;
    }

    const interestCents = roundHalfUpBigInt(num, den);
    const fixedCompCents = BigInt(rulePack.fixedRecoveryCents);
    const totalCents = interestCents + fixedCompCents;
    const isVerified = inv.creditor_performance_confirmed === true;

    findings.push(
      createFinancialFinding({
        findingId: `FND-ES-LEY3-${inv.invoice_id}`,
        engineId: ES_ENTITLEMENT_ENGINE_ID,
        findingType: 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT',
        direction: FINDING_DIRECTION.RECOVERY_INFLOW,
        tenantId: tenantContext.tenantId,
        entityId: tenantContext.legalEntityId,
        processDomain: 'ORDER_TO_CASH',
        objectIds: [inv._sourceObjectId],
        counterpartyName: inv._counterpartyName || null,
        currency: 'EUR',
        amountMinor: totalCents,
        financialState: isVerified ? FINANCIAL_VALUE_STATE.VERIFIED_VALUE : FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
        confidence: isVerified ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        rulePackId: rulePack.rulePackId,
        ruleVersion: rulePack.version,
        legalSignOffStatus: rulePack.legalSignOffStatus,
        humanReviewState: HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
        title: `Spanish Ley 3/2004 claim (${isVerified ? 'VERIFIED_PROVISIONAL' : 'REVIEW_REQUIRED'}): ${inv.invoice_id}`,
        explanation: `Due ${dueDate}, ${delayDays + 1} late days through ${endDate}. Statutory interest EUR ${(Number(interestCents) / 100).toFixed(2)} + EUR 40.00 fixed indemnity. Provisional legal assumptions require Counsel sign-off.`,
        recommendedIntervention: isVerified
          ? 'Review DEC-01..DEC-11 counsel lock and confirm claim dossier before debtor notice.'
          : 'Confirm creditor performance evidence (Art. 6) before upgrading to VERIFIED.',
        effortLevel: 'LOW',
        reversibility: 'HIGH',
        evidence: createEvidenceEnvelope({
          findingKey: `ES_LEY3_ISO:${inv.invoice_id}`,
          sourceArtifacts: artifacts,
          recordLineages: inv._lineages,
          objectIds: [inv._sourceObjectId],
          rulePackId: rulePack.rulePackId,
          ruleVersion: rulePack.version,
          legalCitations: rulePack.primarySources,
          formulaExpression: 'roundHalfUp(sum(principal_cents * boe_micros * days / (1e8 * year_basis))) + 4000',
          inputsSnapshot: { dueDate, moraStart, endDate, interestCents: interestCents.toString(), fixedCompCents: fixedCompCents.toString() },
          assumptions: [rulePack.provisionalNote],
          confidence: isVerified ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        }),
      })
    );
  }

  return {
    findings,
    adapterMode: 'ISOMORPHIC_BROWSER_ES_PACK',
    officeSummary: {
      office_id: tenantContext.tenantId,
      threshold_500_eur_cents: 50000,
      legal_signoff_status: rulePack.legalSignOffStatus,
    },
    legalSignOffStatus: rulePack.legalSignOffStatus,
    blockingDecisions: rulePack.blockingDecisions,
  };
}

function buildMissingEvidenceFinding(inv, reason, rulePack, artifacts, tenantContext) {
  return createFinancialFinding({
    findingId: `FND-ES-REVIEW-${inv.invoice_id}`,
    engineId: ES_ENTITLEMENT_ENGINE_ID,
    findingType: 'ES_LEY3_2004_MISSING_EVIDENCE_REVIEW',
    direction: FINDING_DIRECTION.RECOVERY_INFLOW,
    tenantId: tenantContext.tenantId,
    entityId: tenantContext.legalEntityId,
    processDomain: 'ORDER_TO_CASH',
    objectIds: [inv._sourceObjectId],
    counterpartyName: inv._counterpartyName || null,
    currency: 'EUR',
    amountMinor: 0n,
    financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
    confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
    rulePackId: rulePack.rulePackId,
    ruleVersion: rulePack.version,
    legalSignOffStatus: rulePack.legalSignOffStatus,
    title: `Spanish Ley 3/2004 held (${reason}): ${inv.invoice_id}`,
    explanation: `Calculation blocked cleanly (${reason}) to comply with fail-closed evidentiary gate (Art. 4 / BOE published rates).`,
    recommendedIntervention: 'Supply missing delivery/acceptance receipt date or wait for official BOE publication.',
    evidence: createEvidenceEnvelope({
      findingKey: `ES_HELD:${inv.invoice_id}`,
      sourceArtifacts: artifacts,
      recordLineages: inv._lineages,
      objectIds: [inv._sourceObjectId],
      rulePackId: rulePack.rulePackId,
      ruleVersion: rulePack.version,
      legalCitations: rulePack.primarySources,
      missingEvidence: [reason],
      confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
    }),
  });
}
