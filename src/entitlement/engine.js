// Pure deterministic 12-stage Spanish Commercial Late-Payment Entitlement Engine (Phase 1 — Ley 3/2004).
// Zero network I/O, zero binary floating-point math, zero DB state, zero guessing.

import { sha256 } from '../loop/sha256.js';
import { addUtcDays, cmpIsoDate, diffUtcDays, minIsoDate, parseIsoDateStrict, yearDayBasis } from './dates.js';
import {
  ZERO_RATIONAL,
  addRational,
  computeSegmentExactCentsRational,
  formatCentsToEur,
  formatEur6dpFromCentsRational,
  formatRational,
  parseRatePctToMicros,
  parseStrictMonetaryToCents,
  roundHalfUpToBigInt,
} from './rational.js';
import { ES_RULE_PACK, findStatutoryRateForDate, resolveStatutoryIntervals } from './rule-pack.js';

function normalizeInvoiceNumber(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function buildCanonicalInvoiceKey(inv) {
  return [
    String(inv.office_id || '').trim(),
    String(inv.end_client_id || '').trim(),
    String(inv.creditor_id || inv.end_client_id || '').trim(),
    normalizeInvoiceNumber(inv.invoice_number || inv.invoice_id),
    String(inv.invoice_issue_date || '').trim(),
  ].join('|');
}

function stableReasonList(arr) {
  return Array.from(new Set(arr.filter(Boolean)));
}

function emptyMonetary(note) {
  return {
    currency: 'EUR',
    potential_interest_cents: 0n,
    verified_interest_cents: 0n,
    rounding_residual_cents: 0n,
    total_potential_entitlement_cents: 0n,
    total_verified_entitlement_cents: 0n,
    bank_cash_recovered_cents: 0n,
    non_cash_settlement_cents: 0n,
    exact_total_fraction: '0',
    exact_total_eur_6dp: '0.000000',
    note_on_blocking_conventions: note || 'Provisional exact-rational oracle under Phase 0 recommended DEC-* conventions; locked only after Legal Counsel & Owner sign-off.',
  };
}

function emptyFixed(basis = 'NOT_ELIGIBLE') {
  return {
    currency: 'EUR',
    potential_fixed_compensation_cents: 0n,
    verified_fixed_compensation_cents: 0n,
    counting_unit_basis: basis,
  };
}

function buildResult({
  entitlementId,
  canonicalKey,
  inv,
  pack,
  classification,
  dueDate,
  timeline = [],
  periods = [],
  monetary,
  fixed,
  evidenceRefs = [],
  reasonCodes = [],
  limitationNotice = null,
  conventionSensitivity = null,
  lifecycleStatus = 'IDENTIFIED',
}) {
  const rulePackVersion = pack.rule_pack_version;
  const payloadForHash = JSON.stringify({
    entitlementId,
    canonicalKey,
    rulePackVersion,
    classification,
    dueDate,
    periods: periods.map((p) => ({
      s: p.start_date,
      e: p.end_date,
      d: p.days,
      y: p.year_basis,
      r: p.annual_rate_pct,
      p: String(p.principal_cents),
      f: p.exact_rational_fraction,
    })),
    vInt: String(monetary.verified_interest_cents),
    pInt: String(monetary.potential_interest_cents),
    v40: String(fixed.verified_fixed_compensation_cents),
    p40: String(fixed.potential_fixed_compensation_cents),
  });

  return {
    entitlement_id: entitlementId,
    canonical_invoice_key: canonicalKey,
    office_id: inv.office_id,
    end_client_id: inv.end_client_id,
    invoice_id: inv.invoice_id,
    invoice_number: inv.invoice_number,
    rule_pack_version: rulePackVersion,
    applicable_law: inv.applicable_law,
    lifecycle_status: lifecycleStatus,
    classification,
    due_date: dueDate,
    principal_timeline: timeline,
    interest_periods: periods,
    monetary_values: monetary,
    fixed_compensation: fixed,
    limitation_notice: limitationNotice,
    convention_sensitivity: conventionSensitivity,
    evidence_record: {
      entitlement_id: entitlementId,
      office_id: inv.office_id,
      end_client_id: inv.end_client_id,
      invoice_canonical_key: canonicalKey,
      source_file_hashes: inv.source_file_id ? [sha256(String(inv.source_file_id))] : [],
      applicable_rule_pack_version: rulePackVersion,
      blocking_convention_disclosures: [
        'DEC-01:DUE+1',
        'DEC-02:VALUE_DATE_INCLUSIVE',
        'DEC-03:ACTUAL_ACTUAL_365_366',
        'DEC-04:VAT_INCLUSIVE',
        'DEC-05:INVOICE_ROUND_HALF_UP',
        'DEC-06:ART_9_1_30PCT_100PCT',
        'DEC-07:PER_INVOICE_40_C_585_20',
        'DEC-08:EX_NUNC_ADJUSTMENTS',
        'DEC-09:PRINCIPAL_FIRST_NO_COMPOUND',
        'DEC-10:IRPF_HELD_REVIEW',
        'DEC-11:DIFFERENTIATED_PRESCRIPTION',
      ],
      due_date_derivation: dueDate,
      principal_timeline_count: timeline.length,
      interest_period_count: periods.length,
      non_cash_settlement_cents: monetary.non_cash_settlement_cents,
      bank_cash_recovered_cents: monetary.bank_cash_recovered_cents,
      verified_total_cents: monetary.total_verified_entitlement_cents,
      potential_total_cents: monetary.total_potential_entitlement_cents,
      human_review_required: classification.financial_state === 'POTENTIAL' || classification.operational_status === 'REVIEW_REQUIRED' || classification.operational_status === 'INSUFFICIENT_DATA',
      evidence_references: stableReasonList(evidenceRefs),
      reason_codes: stableReasonList(reasonCodes),
      legal_disclaimer: 'PRELIMINARY AUDIT SCHEDULE ONLY — Requires qualified human accountant/legal review before issuing any external demand. Not legal advice.',
      calculation_hash: sha256(payloadForHash),
    },
    evidence_references: stableReasonList(evidenceRefs),
    reason_codes: stableReasonList(reasonCodes),
  };
}

function resolveContractualIntervals(startIso, endIso, rateMicros, ratePctStr) {
  if (cmpIsoDate(startIso, endIso) > 0) return [];
  const intervals = [];
  let cursor = startIso;
  while (cmpIsoDate(cursor, endIso) <= 0) {
    const year = parseIsoDateStrict(cursor).year;
    const yearEnd = `${year}-12-31`;
    const segEnd = cmpIsoDate(yearEnd, endIso) < 0 ? yearEnd : endIso;
    intervals.push({
      start_date: cursor,
      end_date: segEnd,
      year_basis: yearDayBasis(year),
      rate_record: {
        rate_id: 'CONTRACTUAL_FIXED',
        rate_type: 'CONTRACTUAL_FIXED',
        annual_percentage: ratePctStr,
        rate_scaled_micros: Number(rateMicros),
        publication_reference: 'CONTRACTUAL_CLAUSE_APPROVED',
      },
    });
    if (cmpIsoDate(segEnd, endIso) === 0) break;
    cursor = addUtcDays(segEnd, 1);
  }
  return intervals;
}

function buildLimitationNotice(dueDateIso, cutoffIso, transactionType) {
  const ageDays = diffUtcDays(dueDateIso, cutoffIso);
  if (ageDays < 1095) return null;
  const isUtilityOrDistinto = transactionType === 'UTILITIES_SUPPLY';
  return {
    advisory_only: true,
    age_days_since_due_date: ageDays,
    trigger_threshold_days: 1095,
    primary_three_year_risk: isUtilityOrDistinto
      ? 'Art. 1967.4a CC (3 years) governs utility/supply contracts and distinto trafico merchant sales per STS 1514/2025 & STS 756/2026.'
      : 'Check whether debtor & creditor operate in distinto trafico (Art. 1967.4a CC 3-year period per STS 756/2026) vs mismo trafico / general B2B services (Art. 1964.2 CC 5-year period per Ley 42/2015).',
    five_year_residual_reference: 'Art. 1964.2 Codigo Civil (5 years)',
    foral_and_interruption_note: 'Verify regional derecho foral (Catalonia 10y Art. 121-20 CCCat; Navarra 3y) and interruption acts (Art. 1973 CC) prior to write-off or claim.',
    requires_human_legal_review: true,
  };
}

function computeSegmentsAndInterest({
  dStart,
  dEnd,
  initialPrincipal,
  postDueEvents,
  rateIntervals,
  useFixed365 = false,
  useArt1173Imputation = false,
}) {
  // Collect boundary event dates strictly inside [dStart, dEnd] (sorted ascending)
  const eventMap = new Map();
  for (const ev of postDueEvents) {
    if (cmpIsoDate(ev.date, dStart) < 0 || cmpIsoDate(ev.date, dEnd) > 0) continue;
    if (!eventMap.has(ev.date)) eventMap.set(ev.date, []);
    eventMap.get(ev.date).push(ev);
  }
  const eventDates = Array.from(eventMap.keys()).sort(cmpIsoDate);

  // Build sorted rate interval breakpoints
  const rateEnds = new Set(rateIntervals.map((ri) => ri.end_date));
  const splitEnds = Array.from(new Set([...eventDates, ...Array.from(rateEnds), dEnd]))
    .filter((dt) => cmpIsoDate(dt, dStart) >= 0 && cmpIsoDate(dt, dEnd) <= 0)
    .sort(cmpIsoDate);

  let cursor = dStart;
  let principal = BigInt(initialPrincipal);
  let accruedInterestRational = ZERO_RATIONAL;
  const timeline = [];
  const periods = [];
  let totalRational = ZERO_RATIONAL;
  let segDisplaySum = 0n;
  let segIndex = 1;

  for (const endDate of splitEnds) {
    if (principal <= 0n) break;
    if (cmpIsoDate(cursor, endDate) > 0) continue;

    const rateInterval = rateIntervals.find(
      (ri) => cmpIsoDate(ri.start_date, cursor) <= 0 && cmpIsoDate(endDate, ri.end_date) <= 0
    );
    if (!rateInterval) {
      return { ok: false, error: 'ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD', missingDate: cursor };
    }

    const days = diffUtcDays(cursor, endDate) + 1;
    const yearBasis = useFixed365 ? 365 : rateInterval.year_basis;
    const rateMicros = BigInt(rateInterval.rate_record.rate_scaled_micros);

    const segRat = computeSegmentExactCentsRational({
      principalCents: principal,
      rateScaledMicros: rateMicros,
      days,
      yearBasis,
    });
    accruedInterestRational = addRational(accruedInterestRational, segRat);
    totalRational = addRational(totalRational, segRat);

    const segDisp = roundHalfUpToBigInt(segRat);
    segDisplaySum += segDisp;

    const eventsOnEnd = eventMap.get(endDate) || [];
    const eventBasis = eventsOnEnd.length > 0
      ? eventsOnEnd.map((e) => e.basisLabel).join('+')
      : cmpIsoDate(endDate, dEnd) === 0
        ? 'OUTSTANDING_OR_CUTOFF'
        : 'RATE_OR_YEAR_BOUNDARY';

    timeline.push({
      from: cursor,
      to: endDate,
      principal_cents: principal,
      event_basis: eventBasis,
    });

    periods.push({
      segment_index: segIndex++,
      start_date: cursor,
      end_date: endDate,
      days,
      year_basis: yearBasis,
      rate_type: rateInterval.rate_record.rate_type,
      annual_rate_pct: rateInterval.rate_record.annual_percentage,
      rate_publication_ref: rateInterval.rate_record.publication_reference,
      principal_cents: principal,
      exact_rational_fraction: formatRational(segRat),
      exact_eur_6dp: formatEur6dpFromCentsRational(segRat),
      segment_display_cents: segDisp,
    });

    // Reduce principal *after* endDate for any event falling on endDate
    if (eventsOnEnd.length > 0) {
      let totalCashAndAdj = 0n;
      let cashPayTotal = 0n;
      let nonCashTotal = 0n;
      for (const e of eventsOnEnd) {
        totalCashAndAdj += e.amount_cents;
        if (e.isCashPayment) cashPayTotal += e.amount_cents;
        else nonCashTotal += e.amount_cents;
      }
      if (useArt1173Imputation && cashPayTotal > 0n) {
        const interestDueCents = roundHalfUpToBigInt(accruedInterestRational);
        const appliedToInterest = cashPayTotal >= interestDueCents ? interestDueCents : cashPayTotal;
        const remainderToPrincipal = cashPayTotal - appliedToInterest + nonCashTotal;
        accruedInterestRational = ZERO_RATIONAL;
        principal = principal > remainderToPrincipal ? principal - remainderToPrincipal : 0n;
      } else {
        principal = principal > totalCashAndAdj ? principal - totalCashAndAdj : 0n;
      }
    }

    if (cmpIsoDate(endDate, dEnd) === 0 || principal <= 0n) break;
    cursor = addUtcDays(endDate, 1);
  }

  const totalInterestCents = roundHalfUpToBigInt(totalRational);
  return {
    ok: true,
    timeline,
    periods,
    totalInterestCents,
    roundingResidualCents: totalInterestCents - segDisplaySum,
    exactTotalFraction: formatRational(totalRational),
    exactTotalEur6dp: formatEur6dpFromCentsRational(totalRational),
    endingPrincipalCents: principal,
    lastActiveDate: periods.length > 0 ? periods[periods.length - 1].end_date : null,
  };
}

export function evaluateDatasetEntitlements(dataset, rulePack = ES_RULE_PACK) {
  const tEngineStart = Date.now();
  const pack = rulePack || ES_RULE_PACK;
  const cutoffDate = dataset?.calculation_cutoff_date || '2026-12-31';
  const rawInvoices = Array.isArray(dataset?.invoices) ? dataset.invoices : [];
  const rawPayments = Array.isArray(dataset?.payments) ? dataset.payments : [];
  const rawAdjustments = Array.isArray(dataset?.adjustments) ? dataset.adjustments : [];

  // Consent Gate (GT-067)
  if (!dataset || dataset.consent_granted !== true) {
    const blockedResults = rawInvoices.map((inv) => {
      const ck = buildCanonicalInvoiceKey(inv);
      const eid = `ENT-${sha256(`${ck}|${pack.rule_pack_version}`).slice(0, 16)}`;
      return buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: { financial_state: null, operational_status: 'CALCULATION_BLOCKED', error_class_prevented: 'FALSE_POSITIVE' },
        dueDate: { date: null, source: 'CONSENT_GATE_BLOCKED', derivation: 'Explicit user local-processing consent missing or revoked' },
        monetary: emptyMonetary('Explicit local processing consent required prior to evaluation.'),
        fixed: emptyFixed('NOT_ELIGIBLE'),
        evidenceRefs: ['CONSENT_REQUIRED'],
        reasonCodes: ['REJ_EXPLICIT_CONSENT_REQUIRED'],
      });
    });
    return {
      rule_pack_version: pack.rule_pack_version,
      calculation_cutoff_date: cutoffDate,
      consent_granted: false,
      invoice_results: blockedResults,
      dedup_stats: { raw_invoices: rawInvoices.length, unique_invoices: blockedResults.length, duplicates_collapsed: 0, duplicate_payments_collapsed: 0 },
      engine_processing_ms: Date.now() - tEngineStart,
    };
  }

  // Deduplicate invoices by canonical key (GT-045, GT-063)
  const seenInvoices = new Map();
  const dedupedInvoices = [];
  let duplicatesCollapsed = 0;
  for (const inv of rawInvoices) {
    const ck = buildCanonicalInvoiceKey(inv);
    if (!seenInvoices.has(ck)) {
      const copy = { ...inv, _canonical_key: ck, _dup_reason_codes: [], _source_files: new Set(inv.source_file_id ? [inv.source_file_id] : []) };
      seenInvoices.set(ck, copy);
      dedupedInvoices.push(copy);
    } else {
      duplicatesCollapsed++;
      const existing = seenInvoices.get(ck);
      if (inv.source_file_id && !existing._source_files.has(inv.source_file_id)) {
        existing._source_files.add(inv.source_file_id);
        existing._dup_reason_codes.push('CROSS_FILE_DEDUP_SINGLE_COUNT');
      } else {
        existing._dup_reason_codes.push('DEDUP_DUPLICATE_INVOICE_SINGLE_ENTITLEMENT');
      }
      if (String(existing.invoice_amount_cents) !== String(inv.invoice_amount_cents)) {
        existing._conflicting_duplicate = true;
      }
    }
  }

  // Deduplicate payments by payment_event_id (GT-057)
  const seenPayments = new Map();
  let dupPaymentsCollapsed = 0;
  const dedupedPayments = [];
  for (const pay of rawPayments) {
    const pid = String(pay.payment_event_id || '').trim();
    if (pid && seenPayments.has(pid)) {
      dupPaymentsCollapsed++;
      const first = seenPayments.get(pid);
      if (String(first.payment_amount_cents) !== String(pay.payment_amount_cents)) {
        first._conflicting_payment_dup = true;
      }
      first._dedup_note = 'DEDUP_DUPLICATE_PAYMENT_EVENT';
    } else {
      const pCopy = { ...pay };
      if (pid) seenPayments.set(pid, pCopy);
      dedupedPayments.push(pCopy);
    }
  }

  // Track debt_unit_ref cardinality per (office_id, end_client_id) on deduplicated invoices (GT-044)
  const debtUnitCounts = new Map();
  for (const inv of dedupedInvoices) {
    const scopeUnitKey = `${inv.office_id}|${inv.end_client_id}|${inv.debt_unit_ref || inv.invoice_id}`;
    debtUnitCounts.set(scopeUnitKey, (debtUnitCounts.get(scopeUnitKey) || 0) + 1);
  }

  // Identify unallocated payments across client dataset (GT-029)
  const unallocatedPayments = dedupedPayments.filter(
    (p) => p.allocation_evidence === 'UNALLOCATED_AMBIGUOUS' || !String(p.invoice_reference || '').trim()
  );

  // Also check if payment_dataset_supplied === false (GT-068)
  const paymentDatasetMissing = dataset.payment_dataset_supplied === false;

  const buildRefIndex = (items) => {
    const byExact = new Map();
    const byNorm = new Map();
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const entry = { idx, item };
      if (item.invoice_reference !== undefined && item.invoice_reference !== null) {
        let arr = byExact.get(item.invoice_reference);
        if (!arr) { arr = []; byExact.set(item.invoice_reference, arr); }
        arr.push(entry);
      }
      const normKey = normalizeInvoiceNumber(item.invoice_reference);
      let nArr = byNorm.get(normKey);
      if (!nArr) { nArr = []; byNorm.set(normKey, nArr); }
      nArr.push(entry);
    }
    return { byExact, byNorm };
  };
  const lookupByInvoice = (index, inv) => {
    const exactHits = inv.invoice_id !== undefined && inv.invoice_id !== null ? (index.byExact.get(inv.invoice_id) || []) : [];
    const normHits = index.byNorm.get(normalizeInvoiceNumber(inv.invoice_number)) || [];
    if (exactHits.length === 0) return normHits.map((e) => e.item);
    if (normHits.length === 0) return exactHits.map((e) => e.item);
    const seen = new Set();
    const combined = [];
    for (const e of exactHits) {
      if (!seen.has(e.idx)) { seen.add(e.idx); combined.push(e); }
    }
    for (const e of normHits) {
      if (!seen.has(e.idx)) { seen.add(e.idx); combined.push(e); }
    }
    combined.sort((a, b) => a.idx - b.idx);
    return combined.map((e) => e.item);
  };
  const payIndex = buildRefIndex(dedupedPayments);
  const adjIndex = buildRefIndex(rawAdjustments);

  const cutoffCheck = parseIsoDateStrict(cutoffDate);
  const invoiceResults = [];

  for (const inv of dedupedInvoices) {
    const ck = inv._canonical_key;
    const eid = `ENT-${sha256(`${ck}|${pack.rule_pack_version}`).slice(0, 16)}`;
    const dupReasons = [...inv._dup_reason_codes];
    const evidenceRefs = [inv.invoice_id];

    // Stage 1: Input & format validation
    const failStage1 = (reason, errClass = 'FALSE_POSITIVE') =>
      buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: { financial_state: null, operational_status: 'INVALID_INPUT', error_class_prevented: errClass },
        dueDate: { date: null, source: 'STAGE_1_REJECTED', derivation: reason },
        monetary: emptyMonetary('Rejected at Stage 1 strict validation.'),
        fixed: emptyFixed('NOT_ELIGIBLE'),
        evidenceRefs,
        reasonCodes: [reason, ...dupReasons],
      });

    if (inv._conflicting_duplicate) {
      invoiceResults.push(failStage1('REJ_CONFLICTING_DUPLICATE_INVOICE'));
      continue;
    }

    if (inv.raw_amount_string !== undefined && inv.invoice_amount_cents === null) {
      invoiceResults.push(failStage1('REJ_AMBIGUOUS_DECIMAL_SEPARATOR'));
      continue;
    }
    if (inv.invoice_amount_cents === null || inv.invoice_amount_cents === undefined) {
      const checkAmt = parseStrictMonetaryToCents(inv.raw_amount_string ?? inv.invoice_amount, inv.decimal_profile || 'STRICT_ISO_DOT');
      if (!checkAmt.ok) {
        invoiceResults.push(failStage1(checkAmt.error || 'REJ_INVALID_MONETARY_AMOUNT'));
        continue;
      }
      inv.invoice_amount_cents = checkAmt.cents;
    }

    const principalGross = BigInt(inv.invoice_amount_cents);
    const taxCents = BigInt(inv.tax_amount_cents || 0);
    const irpfCents = BigInt(inv.irpf_withheld_cents || 0);
    if (principalGross < 0n || taxCents < 0n || irpfCents < 0n) {
      invoiceResults.push(failStage1('REJ_NEGATIVE_INVOICE_AMOUNT'));
      continue;
    }
    if (inv.net_amount_cents !== undefined && inv.net_amount_cents !== null) {
      if (BigInt(inv.net_amount_cents) + taxCents !== principalGross) {
        invoiceResults.push(failStage1('REJ_NET_PLUS_TAX_MISMATCH'));
        continue;
      }
    }

    // Strict date validations
    const datesToCheck = [
      inv.invoice_issue_date,
      inv.invoice_receipt_date,
      inv.goods_or_service_receipt_date,
      inv.acceptance_date,
      inv.contractual_due_date,
    ].filter((x) => x !== null && x !== undefined && x !== '');
    if (!cutoffCheck.ok || datesToCheck.some((d) => !parseIsoDateStrict(d).ok)) {
      invoiceResults.push(failStage1('REJ_INVALID_CALENDAR_DATE'));
      continue;
    }

    // Currency check (Phase 1 EUR-only)
    if (String(inv.currency || '').toUpperCase() !== 'EUR') {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: 'OUT_OF_SCOPE', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: { date: null, source: 'NON_EUR_EXCLUDED', derivation: `Currency ${inv.currency} outside Phase 1 EUR-only lock` },
          monetary: emptyMonetary('Phase 1 restricted strictly to EUR transactions.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          evidenceRefs,
          reasonCodes: ['EXCL_NON_EUR_CURRENCY', ...dupReasons],
        })
      );
      continue;
    }

    // Stage 2: Ley 3/2004 Art. 3 Applicability & Scope Exclusions
    const excl = (sourceLabel, reasonCode, legalRef) =>
      buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: { financial_state: null, operational_status: 'OUT_OF_SCOPE', error_class_prevented: 'FALSE_POSITIVE' },
        dueDate: { date: null, source: sourceLabel, derivation: reasonCode },
        monetary: emptyMonetary('Out of Phase 1 automated scope under Ley 3/2004 Art. 3.'),
        fixed: emptyFixed('NOT_ELIGIBLE'),
        evidenceRefs: [...evidenceRefs, legalRef],
        reasonCodes: [reasonCode, ...dupReasons],
      });

    if (inv.debtor_type === 'CONSUMER') {
      invoiceResults.push(excl('NOT_APPLICABLE_OUT_OF_SCOPE', 'EXCL_CONSUMER_TRANSACTION_ART_3_2_A', 'LS-01'));
      continue;
    }
    if (inv.insolvency_status && inv.insolvency_status !== 'NONE') {
      invoiceResults.push(excl('NOT_APPLICABLE_OUT_OF_SCOPE', 'EXCL_INSOLVENCY_PROCEEDING_ART_3_2_C', 'LS-18'));
      continue;
    }
    if (
      pack.scope_exclusions.payment_instrument_regimes_excluded.includes(inv.payment_instrument_regime) ||
      (inv.payment_instrument_regime && inv.payment_instrument_regime !== 'STANDARD_TRANSFER')
    ) {
      invoiceResults.push(excl('CAMBIARIO_EXCLUDED', 'EXCL_NEGOTIABLE_INSTRUMENT_ART_3_2_B', 'LS-17'));
      continue;
    }
    if (inv.debtor_type === 'PUBLIC_ADMINISTRATION') {
      invoiceResults.push(excl('PUBLIC_SECTOR_LCSP_EXCLUDED', 'EXCL_PUBLIC_SECTOR_OUTSIDE_PHASE_1', 'LS-19'));
      continue;
    }
    if (
      pack.scope_exclusions.transaction_types_special_excluded.includes(inv.transaction_type) ||
      /RETAIL|MINORISTA|AGRIFOOD|AGROALIMENT|INSURANCE|SEGURO/i.test(String(inv.transaction_type || ''))
    ) {
      invoiceResults.push(excl('SPECIAL_STATUTORY_REGIME_EXCLUDED', 'EXCL_SPECIAL_STATUTORY_REGIME', 'LS-20'));
      continue;
    }
    if (!inv.applicable_law || inv.applicable_law === 'UNCERTAIN' || inv.applicable_law === 'UNKNOWN') {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: { date: null, source: 'UNRESOLVED_GOVERNING_LAW', derivation: 'Cross-border or uncertain applicable_law (Rome I)' },
          monetary: emptyMonetary('Unresolved governing law prevents verification.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          evidenceRefs: [...evidenceRefs, 'LS-21'],
          reasonCodes: ['REV_UNCERTAIN_CROSS_BORDER_LAW_ROME_I', ...dupReasons],
        })
      );
      continue;
    }
    if (inv.applicable_law !== 'ES') {
      invoiceResults.push(excl('FOREIGN_GOVERNING_LAW', 'EXCL_FOREIGN_GOVERNING_LAW_ROME_I', 'LS-21'));
      continue;
    }

    // Stage 3: Due-Date Determination (Art. 4) — NEVER assume INVOICE_DATE = LEGAL_DUE_DATE_START
    let dueDateObj = null;
    if (inv.is_periodic_grouped_invoice === true) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: { date: null, source: 'PERIODIC_GROUPING_ART_4_4', derivation: 'Periodic grouped invoicing requires Art. 4.4 midpoint/15d legal check' },
          monetary: emptyMonetary('Periodic grouped invoice routed to REVIEW_REQUIRED in Phase 1.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          evidenceRefs: [...evidenceRefs, 'LS-02'],
          reasonCodes: ['REV_PERIODIC_GROUPED_INVOICE_ART_4_4', ...dupReasons],
        })
      );
      continue;
    }

    if (inv.acceptance_procedure_required === true) {
      if (!inv.acceptance_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'MISSING_ACCEPTANCE_EVIDENCE', derivation: 'Acceptance procedure applies but acceptance_date is missing' },
            monetary: emptyMonetary('Missing acceptance_date blocks Art. 4.2 due-date determination.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['INSUFF_MISSING_ACCEPTANCE_DATE', ...dupReasons],
          })
        );
        continue;
      }
      if (inv.goods_or_service_receipt_date && diffUtcDays(inv.goods_or_service_receipt_date, inv.acceptance_date) > 30 && !inv.acceptance_extension_cleared) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'ACCEPTANCE_GT_30D_REVIEW', derivation: 'Acceptance verification duration exceeded 30d without Art. 4.2/Art. 9 clearance' },
            monetary: emptyMonetary('Verification duration > 30 days requires review.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['REV_ACCEPTANCE_VERIFICATION_EXCEEDS_30D', ...dupReasons],
          })
        );
        continue;
      }
      const payDaysAfterAccept = inv.contractual_payment_terms_days || 30;
      if (payDaysAfterAccept > 30 && !inv.acceptance_extension_cleared) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'POTENTIALLY_ABUSIVE_GT_60D_TERM', derivation: 'Post-acceptance payment term >30d requires review' },
            monetary: emptyMonetary('Post-acceptance period >30 days requires review.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9', ...dupReasons],
          })
        );
        continue;
      }
      const dDate = addUtcDays(inv.acceptance_date, payDaysAfterAccept);
      dueDateObj = {
        date: dDate,
        source: 'STATUTORY_ACCEPTANCE_PROCEDURE',
        derivation: `acceptance_date ${inv.acceptance_date} + ${payDaysAfterAccept}d (Art. 4.2 Ley 3/2004)`,
      };
    } else if (inv.contractual_payment_terms_days !== null && inv.contractual_payment_terms_days !== undefined) {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'MISSING_DELIVERY_RECEIPT_DATE', derivation: 'Contractual terms require goods/service receipt anchor under Art. 4' },
            monetary: emptyMonetary('Missing delivery/service receipt date prevents legal maturity computation.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs,
            reasonCodes: ['INSUFF_MISSING_DELIVERY_RECEIPT_DATE', ...dupReasons],
          })
        );
        continue;
      }
      const termDays = Number(inv.contractual_payment_terms_days);
      if (termDays > 60) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'POTENTIALLY_ABUSIVE_GT_60D_TERM', derivation: `Contractual term ${termDays}d exceeds Art. 4.3 60-day statutory cap` },
            monetary: emptyMonetary('Payment term > 60 calendar days requires review under Arts. 4.3 & 9.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs: [...evidenceRefs, 'LS-02', 'LS-04'],
            reasonCodes: ['REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9', ...dupReasons],
          })
        );
        continue;
      }
      const computedDate = addUtcDays(inv.goods_or_service_receipt_date, termDays);
      if (inv.contractual_due_date && inv.contractual_due_date !== computedDate) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'CONTRADICTORY_DUE_DATE_INPUT', derivation: `contractual_due_date ${inv.contractual_due_date} != receipt + ${termDays}d (${computedDate})` },
            monetary: emptyMonetary('Contradictory contractual due date inputs require review.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs,
            reasonCodes: ['REV_CONTRADICTORY_DUE_DATE', ...dupReasons],
          })
        );
        continue;
      }
      dueDateObj = {
        date: computedDate,
        source: `CONTRACT_VERIFIED_${termDays}D`,
        derivation: `receipt ${inv.goods_or_service_receipt_date} + ${termDays}d (Art. 4.3 Ley 3/2004)`,
      };
    } else if (inv.contractual_due_date) {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'MISSING_DELIVERY_RECEIPT_DATE', derivation: 'Supply receipt date required to verify <=60d compliance' },
            monetary: emptyMonetary('Missing delivery/service receipt date blocks 60d verification.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs,
            reasonCodes: ['INSUFF_MISSING_DELIVERY_RECEIPT_DATE', ...dupReasons],
          })
        );
        continue;
      }
      const impliedDays = diffUtcDays(inv.goods_or_service_receipt_date, inv.contractual_due_date);
      if (impliedDays > 60) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'POTENTIALLY_ABUSIVE_GT_60D_TERM', derivation: `Contractual date is ${impliedDays}d after delivery (>60d Art. 4.3 limit)` },
            monetary: emptyMonetary('Contractual deadline exceeds 60d limit.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9', ...dupReasons],
          })
        );
        continue;
      }
      dueDateObj = {
        date: inv.contractual_due_date,
        source: `CONTRACT_VERIFIED_${impliedDays}D`,
        derivation: `explicit contractual date ${inv.contractual_due_date} (${impliedDays}d from delivery)`,
      };
    } else {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: { date: null, source: 'MISSING_DELIVERY_RECEIPT_DATE', derivation: 'Missing goods/service receipt date; never falls back to invoice issue date' },
            monetary: emptyMonetary('Missing delivery/service date blocks statutory 30d determination.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            evidenceRefs,
            reasonCodes: ['INSUFF_MISSING_DELIVERY_RECEIPT_DATE', ...dupReasons],
          })
        );
        continue;
      }
      dueDateObj = {
        date: addUtcDays(inv.goods_or_service_receipt_date, 30),
        source: 'STATUTORY_DEFAULT_30D',
        derivation: `${inv.goods_or_service_receipt_date} + 30d (Art. 4.1 Ley 3/2004)`,
      };
    }

    const dueDate = dueDateObj.date;
    const limitationNotice = buildLimitationNotice(dueDate, cutoffDate, inv.transaction_type);

    // Stage 4: Creditor & Debtor Eligibility (Art. 6 & Art. 8.2)
    if (inv.performance_status === 'DEBTOR_NON_RESPONSIBILITY_ESTABLISHED') {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: 'OUT_OF_SCOPE', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Debtor established non-responsibility for delay under Arts. 6.b & 8.2.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, 'LS-01'],
          reasonCodes: ['EXCL_DEBTOR_NON_RESPONSIBILITY_ART_6_B_ART_8_2', 'EXCL_FIXED_COMP_DEBTOR_NON_RESPONSIBILITY_ART_8_2', ...dupReasons],
        })
      );
      continue;
    }

    if (inv.performance_status === 'CREDITOR_PERFORMANCE_DISPUTED' || (inv.dispute_status && inv.dispute_status !== 'NONE')) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Disputed creditor performance prevents calculation verification.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, 'LS-01'],
          reasonCodes: ['ART_6_CREDITOR_PERFORMANCE_DISPUTED', ...dupReasons],
        })
      );
      continue;
    }

    let holdReasonCodes = [];
    let holdCandidateOnly = false;
    if (inv.performance_status === 'CREDITOR_PERFORMANCE_NOT_CONFIRMED') {
      holdCandidateOnly = true;
      holdReasonCodes.push('ART_6_CREDITOR_PERFORMANCE_NOT_CONFIRMED');
    } else if (inv.performance_status === 'DEBTOR_NON_RESPONSIBILITY_DISPUTED') {
      holdCandidateOnly = true;
      holdReasonCodes.push('REV_DEBTOR_RESPONSIBILITY_DISPUTED');
    } else if (inv.performance_status !== 'CREDITOR_PERFORMANCE_CONFIRMED') {
      holdCandidateOnly = true;
      holdReasonCodes.push('INSUFF_CREDITOR_PERFORMANCE_UNSPECIFIED');
    }

    // Missing payment dataset check (GT-068)
    if (paymentDatasetMissing) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Missing collection/payment dataset blocks unpaid-balance verification.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, 'MISSING_PAYMENTS_CSV'],
          reasonCodes: ['INSUFF_MISSING_PAYMENT_DATASET', ...dupReasons],
        })
      );
      continue;
    }

    // Unallocated ambiguous payments check (GT-029)
    if (unallocatedPayments.length > 0) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'INSUFFICIENT_DATA', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Unallocated payments exist; automatic FIFO matching forbidden.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, ...unallocatedPayments.map((p) => p.payment_event_id)],
          reasonCodes: ['INSUFF_UNALLOCATED_PAYMENT_NO_AUTO_FIFO', ...dupReasons],
        })
      );
      continue;
    }

    // Stage 5: Match allocated payments & adjustments cleanly by O(N+M) index on invoice_id / invoice_number
    const invPayments = lookupByInvoice(payIndex, inv);
    const invAdjustments = lookupByInvoice(adjIndex, inv);

    for (const p of invPayments) {
      evidenceRefs.push(p.payment_event_id);
      if (p._dedup_note) holdReasonCodes.push(p._dedup_note);
    }
    for (const a of invAdjustments) {
      evidenceRefs.push(a.credit_note_id || a.offset_id);
    }

    // Check payment validity, reversals, pre-issue dates, non-EUR payment, conflicting duplicates
    let paymentStage1Invalid = null;
    for (const p of invPayments) {
      if (p.raw_amount_string !== undefined && (p.payment_amount_cents === null || p.payment_amount_cents === undefined)) {
        paymentStage1Invalid = 'REJ_AMBIGUOUS_DECIMAL_SEPARATOR';
        break;
      }
      if (p.payment_amount_cents === null || p.payment_amount_cents === undefined || BigInt(p.payment_amount_cents) < 0n) {
        paymentStage1Invalid = 'REJ_INVALID_PAYMENT_AMOUNT';
        break;
      }
      if (p._conflicting_payment_dup) {
        paymentStage1Invalid = 'REJ_CONFLICTING_DUPLICATE_PAYMENT';
        break;
      }
      const effDate = p.value_date || p.payment_date;
      if (!parseIsoDateStrict(effDate).ok || (p.payment_date && !parseIsoDateStrict(p.payment_date).ok)) {
        paymentStage1Invalid = 'REJ_INVALID_CALENDAR_DATE';
        break;
      }
      if (p.payment_currency && String(p.payment_currency).toUpperCase() !== 'EUR') {
        paymentStage1Invalid = 'REJ_NON_EUR_PAYMENT';
        break;
      }
    }
    if (paymentStage1Invalid) {
      invoiceResults.push(failStage1(paymentStage1Invalid));
      continue;
    }

    // Check reversed payments (DEC-02 / GT-026)
    const reversedPayments = invPayments.filter((p) => p.reversal_status && p.reversal_status !== 'NONE');
    if (reversedPayments.length > 0) {
      holdCandidateOnly = true;
      holdReasonCodes.push('PAYMENT_REVERSAL_UNEXTINGUISHED_PRINCIPAL', 'REV_PAYMENT_REVERSAL_REQUIRES_CONFIRMATION');
    }

    // Pre-issue payment check (AT-006)
    const confirmedPayments = invPayments.filter((p) => !p.reversal_status || p.reversal_status === 'NONE');
    if (confirmedPayments.some((p) => inv.invoice_issue_date && cmpIsoDate(p.value_date || p.payment_date, inv.invoice_issue_date) < 0)) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Payment date precedes invoice issue date; review advance/misallocation.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['REV_PAYMENT_BEFORE_INVOICE_ISSUE_DATE', ...dupReasons],
        })
      );
      continue;
    }

    // IRPF check (DEC-10)
    if (irpfCents > 0n) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Invoice carries IRPF withholding (DEC-10 blocked pending Tax/Legal sign-off).'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['REV_IRPF_WITHHOLDING_PRINCIPAL_REVIEW', ...dupReasons],
        })
      );
      continue;
    }

    // Check adjustments (credit notes & offsets — DEC-08)
    let nonCashSettlementCents = 0n;
    const confirmedAdjustments = [];
    let exTuncHold = false;
    for (const a of invAdjustments) {
      if (a.credit_note_id) {
        const reason = a.adjustment_reason || 'UNKNOWN';
        if (reason === 'BILLING_ERROR_CORRECTION' || reason === 'UNKNOWN') {
          exTuncHold = true;
          break;
        }
        const amt = BigInt(a.credit_note_amount_cents || 0);
        if (amt < 0n || !parseIsoDateStrict(a.credit_note_date).ok) {
          exTuncHold = true;
          break;
        }
        nonCashSettlementCents += amt;
        confirmedAdjustments.push({
          date: a.credit_note_date,
          amount_cents: amt,
          isCashPayment: false,
          basisLabel: `CREDIT_NOTE_${a.credit_note_id}`,
        });
        holdReasonCodes.push('CREDIT_NOTE_EX_NUNC_ADJUSTMENT', 'NON_CASH_SEPARATE_FROM_BANK_CASH');
      } else if (a.offset_id) {
        const amt = BigInt(a.offset_amount_cents || 0);
        if (amt < 0n || !parseIsoDateStrict(a.offset_date).ok) {
          exTuncHold = true;
          break;
        }
        nonCashSettlementCents += amt;
        confirmedAdjustments.push({
          date: a.offset_date,
          amount_cents: amt,
          isCashPayment: false,
          basisLabel: `OFFSET_${a.offset_id}`,
        });
        holdReasonCodes.push('OFFSET_SET_OFF_CC_1195_1202', 'NON_CASH_SEPARATE_FROM_BANK_CASH');
      }
    }
    if (exTuncHold) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Billing error correction or unknown credit note reason requires ex tunc review.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['REV_EX_TUNC_ADJUSTMENT_REVIEW_REQUIRED', ...dupReasons],
        })
      );
      continue;
    }

    // Build chronological principal-reduction events (only confirmed payments + valid adjustments)
    const allEvents = [
      ...confirmedPayments.map((p) => ({
        date: p.value_date || p.payment_date,
        amount_cents: BigInt(p.payment_amount_cents),
        isCashPayment: true,
        basisLabel: `BANK_PAYMENT_${p.payment_event_id}`,
      })),
      ...confirmedAdjustments,
    ].sort((a, b) => cmpIsoDate(a.date, b.date));

    // Check overpayment anomaly (AT-009)
    const totalReductions = allEvents.reduce((acc, e) => acc + e.amount_cents, 0n);
    if (totalReductions > principalGross) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Allocated payments/adjustments exceed invoice gross principal (overpayment reconciliation needed).'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['REV_OVERPAYMENT_EXCEEDS_PRINCIPAL', ...dupReasons],
        })
      );
      continue;
    }

    let principalAtDue = principalGross;
    const postDueEvents = [];
    for (const ev of allEvents) {
      if (cmpIsoDate(ev.date, dueDate) <= 0) {
        principalAtDue = principalAtDue > ev.amount_cents ? principalAtDue - ev.amount_cents : 0n;
      } else if (cmpIsoDate(ev.date, cutoffDate) <= 0) {
        postDueEvents.push(ev);
      }
    }

    // Zero unpaid balance at due_date -> timely payment, zero mora (GT-021, GT-043, GT-071)
    if (principalAtDue === 0n) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: 'NO_ENTITLEMENT_TIMELY_PAYMENT', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: {
            ...emptyMonetary('Invoice settled on or before legal due date; zero mora.'),
            non_cash_settlement_cents: nonCashSettlementCents,
          },
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['TIMELY_PAYMENT_NO_MORA', 'FIXED_COMP_INELIGIBLE_NO_MORA', 'BT_HONEST_NO_VERIFIED_ENTITLEMENT', ...dupReasons],
        })
      );
      continue;
    }

    // Not yet past due at cutoffDate
    if (cmpIsoDate(cutoffDate, dueDate) <= 0) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: 'NO_ENTITLEMENT_NOT_YET_DUE', error_class_prevented: 'NONE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Cutoff date precedes or equals maturity date.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ['NOT_YET_DUE_AT_CUTOFF', ...dupReasons],
        })
      );
      continue;
    }

    // Accrual window [dStart, dEnd]
    const dStart = addUtcDays(dueDate, 1);
    let simPrincipal = principalAtDue;
    let dEnd = cutoffDate;
    for (const ev of postDueEvents) {
      simPrincipal = simPrincipal > ev.amount_cents ? simPrincipal - ev.amount_cents : 0n;
      if (simPrincipal === 0n) {
        dEnd = ev.date;
        break;
      }
    }

    // Stage 6: Interest Rate Resolution (Arts. 7 & 9 Ley 3/2004)
    let rateIntervals = null;
    const cStatus = inv.contractual_interest_status || 'UNKNOWN';
    if (cStatus === 'CONFIRMED_NO_AGREEMENT') {
      const resolved = resolveStatutoryIntervals(dStart, dEnd, pack);
      if (!resolved.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: 'CALCULATION_BLOCKED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: dueDateObj,
            monetary: emptyMonetary(`Missing verified official BOE statutory rate for date ${resolved.missingDate}`),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            limitationNotice,
            evidenceRefs,
            reasonCodes: [resolved.error, ...dupReasons],
          })
        );
        continue;
      }
      rateIntervals = resolved.intervals;
      holdReasonCodes.push('ART_7_2_STATUTORY_FALLBACK_RATE');
      for (const ri of rateIntervals) evidenceRefs.push(ri.rate_record.publication_reference);
    } else if (cStatus === 'APPROVED_CONTRACTUAL_FIXED') {
      const rateParsed = parseRatePctToMicros(inv.contractual_interest_rate_pct);
      if (!rateParsed.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: dueDateObj,
            monetary: emptyMonetary('Unparseable contractual interest rate requires review.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            limitationNotice,
            evidenceRefs,
            reasonCodes: ['REV_INVALID_CONTRACTUAL_RATE', ...dupReasons],
          })
        );
        continue;
      }
      // Compare against official statutory rates for Art. 9.1 ("70 por ciento inferior" => <= 30% statutory)
      // and < 100% counsel clearance requirement.
      const refStatutory = resolveStatutoryIntervals(dStart, dEnd, pack);
      if (!refStatutory.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: 'CALCULATION_BLOCKED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: dueDateObj,
            monetary: emptyMonetary(`Missing official BOE benchmark for Art. 9.1 validation at ${refStatutory.missingDate}`),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            limitationNotice,
            evidenceRefs,
            reasonCodes: [refStatutory.error, ...dupReasons],
          })
        );
        continue;
      }
      const maxStatMicros = refStatutory.intervals.reduce(
        (m, ri) => (BigInt(ri.rate_record.rate_scaled_micros) > m ? BigInt(ri.rate_record.rate_scaled_micros) : m),
        0n
      );
      if (rateParsed.micros * 100n <= maxStatMicros * 30n) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: dueDateObj,
            monetary: emptyMonetary('Contractual rate <= 30% of statutory rate is presumptively abusive under Art. 9.1 Ley 3/2004.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            limitationNotice,
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['REV_POTENTIALLY_ABUSIVE_INTEREST_CLAUSE_ART_9', ...dupReasons],
          })
        );
        continue;
      }
      if (rateParsed.micros < maxStatMicros && inv.contract_review_status !== 'CLEARED_BY_COUNSEL') {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
            dueDate: dueDateObj,
            monetary: emptyMonetary('Sub-statutory contractual rate (<100% statutory) requires explicit CLEARED_BY_COUNSEL approval.'),
            fixed: emptyFixed('NOT_ELIGIBLE'),
            limitationNotice,
            evidenceRefs: [...evidenceRefs, 'LS-04'],
            reasonCodes: ['REV_SUB_STATUTORY_RATE_REQUIRES_COUNSEL_CLEARANCE', ...dupReasons],
          })
        );
        continue;
      }
      rateIntervals = resolveContractualIntervals(dStart, dEnd, rateParsed.micros, rateParsed.normalized);
      holdReasonCodes.push('ART_7_1_CONTRACTUAL_RATE_PRECEDENCE');
    } else if (cStatus === 'POTENTIALLY_ABUSIVE_LOW_RATE') {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary('Potentially abusive low contractual rate flagged under Art. 9.1; engine never auto-voids contract clauses.'),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, 'LS-04'],
          reasonCodes: ['REV_POTENTIALLY_ABUSIVE_INTEREST_CLAUSE_ART_9', ...dupReasons],
        })
      );
      continue;
    } else {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary(`Contractual interest status '${cStatus}' cannot safely default to statutory rate without confirmation.`),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, 'LS-01'],
          reasonCodes: ['REV_UNKNOWN_CONTRACTUAL_INTEREST_CLAUSE', ...dupReasons],
        })
      );
      continue;
    }

    // Stage 7-8: Primary Calculation + Convention Sensitivity
    const calcPrimary = computeSegmentsAndInterest({
      dStart,
      dEnd,
      initialPrincipal: principalAtDue,
      postDueEvents,
      rateIntervals,
      useFixed365: false,
      useArt1173Imputation: false,
    });
    if (!calcPrimary.ok) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: 'CALCULATION_BLOCKED', error_class_prevented: 'FALSE_POSITIVE' },
          dueDate: dueDateObj,
          monetary: emptyMonetary(`Missing verified BOE statutory rate at ${calcPrimary.missingDate}`),
          fixed: emptyFixed('NOT_ELIGIBLE'),
          limitationNotice,
          evidenceRefs,
          reasonCodes: [calcPrimary.error, ...dupReasons],
        })
      );
      continue;
    }

    // Calculate sensitivity alternatives if leap year or post-due cash payment exists
    const hasLeapSegment = calcPrimary.periods.some((p) => p.year_basis === 366);
    const hasPostDueCash = postDueEvents.some((e) => e.isCashPayment && e.amount_cents < principalAtDue);
    let sensitivity = null;
    if (hasLeapSegment || hasPostDueCash) {
      const calc365 = hasLeapSegment
        ? computeSegmentsAndInterest({ dStart, dEnd, initialPrincipal: principalAtDue, postDueEvents, rateIntervals, useFixed365: true, useArt1173Imputation: false })
        : calcPrimary;
      const calc1173 = hasPostDueCash
        ? computeSegmentsAndInterest({ dStart, dEnd, initialPrincipal: principalAtDue, postDueEvents, rateIntervals, useFixed365: false, useArt1173Imputation: true })
        : calcPrimary;
      sensitivity = {
        primary_cents: calcPrimary.totalInterestCents,
        alternative_actual_365_fixed_cents: calc365.ok ? calc365.totalInterestCents : calcPrimary.totalInterestCents,
        delta_365_fixed_cents: calc365.ok ? calc365.totalInterestCents - calcPrimary.totalInterestCents : 0n,
        alternative_art_1173_cents: calc1173.ok ? calc1173.totalInterestCents : calcPrimary.totalInterestCents,
        delta_art_1173_cents: calc1173.ok ? calc1173.totalInterestCents - calcPrimary.totalInterestCents : 0n,
      };
    }

    // Stage 9: Fixed €40 Compensation & Shared Debt Unit Guard
    const scopeUnitKey = `${inv.office_id}|${inv.end_client_id}|${inv.debt_unit_ref || inv.invoice_id}`;
    const sharedDebtUnitCount = debtUnitCounts.get(scopeUnitKey) || 1;
    const isSharedDebtUnit = sharedDebtUnitCount > 1;
    if (isSharedDebtUnit) {
      holdCandidateOnly = true;
      holdReasonCodes.push('REV_SHARED_DEBT_UNIT_FIXED_COMP_CHECK');
    } else if (!holdCandidateOnly) {
      holdReasonCodes.push('ART_8_1_FIXED_40_EUR');
    }

    const fixedAmountCents = BigInt(pack.fixed_compensation_art_8.amount_cents);
    const interestVal = calcPrimary.totalInterestCents;
    const verifiedInterestCents = holdCandidateOnly ? 0n : interestVal;
    const potentialInterestCents = holdCandidateOnly ? interestVal : 0n;
    const verifiedFixedCents = holdCandidateOnly ? 0n : fixedAmountCents;
    const potentialFixedCents = holdCandidateOnly ? fixedAmountCents : 0n;

    const entitlementBankRecoveredCents = BigInt(inv.entitlement_bank_cash_recovered_cents || 0);
    const lifecycleStatus = inv.lifecycle_status || (holdCandidateOnly ? 'REVIEW_REQUIRED' : 'VERIFIED');

    const finalClassification = holdCandidateOnly
      ? { financial_state: 'POTENTIAL', operational_status: 'REVIEW_REQUIRED', error_class_prevented: 'FALSE_POSITIVE' }
      : { financial_state: 'VERIFIED', operational_status: 'ELIGIBLE', error_class_prevented: 'NONE' };

    const fixedBasis = isSharedDebtUnit
      ? 'SHARED_DEBT_UNIT_CANDIDATE_HELD'
      : holdCandidateOnly
        ? 'CANDIDATE_40_EUR_PENDING_CONFIRMATION'
        : inv._dup_reason_codes.includes('CROSS_FILE_DEDUP_SINGLE_COUNT')
          ? 'CROSS_FILE_DEDUPLICATED'
          : inv._dup_reason_codes.length > 0
            ? 'DEDUPLICATED_PER_INVOICE_4000_CENTS'
            : 'PER_OVERDUE_INVOICE_C_585_20';

    invoiceResults.push(
      buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: finalClassification,
        dueDate: dueDateObj,
        timeline: calcPrimary.timeline,
        periods: calcPrimary.periods,
        monetary: {
          currency: 'EUR',
          potential_interest_cents: potentialInterestCents,
          verified_interest_cents: verifiedInterestCents,
          rounding_residual_cents: calcPrimary.roundingResidualCents,
          total_potential_entitlement_cents: potentialInterestCents + potentialFixedCents,
          total_verified_entitlement_cents: verifiedInterestCents + verifiedFixedCents,
          bank_cash_recovered_cents: entitlementBankRecoveredCents,
          non_cash_settlement_cents: nonCashSettlementCents,
          exact_total_fraction: calcPrimary.exactTotalFraction,
          exact_total_eur_6dp: calcPrimary.exactTotalEur6dp,
          note_on_blocking_conventions: 'Provisional exact-rational oracle under Phase 0 recommended DEC-* conventions; locked only after Legal Counsel & Owner sign-off.',
        },
        fixed: {
          currency: 'EUR',
          potential_fixed_compensation_cents: potentialFixedCents,
          verified_fixed_compensation_cents: verifiedFixedCents,
          counting_unit_basis: fixedBasis,
        },
        limitationNotice,
        conventionSensitivity: sensitivity,
        evidenceRefs,
        reasonCodes: [...holdReasonCodes, ...dupReasons],
        lifecycleStatus,
      })
    );
  }

  return {
    rule_pack_version: pack.rule_pack_version,
    calculation_cutoff_date: cutoffDate,
    consent_granted: true,
    invoice_results: invoiceResults,
    dedup_stats: {
      raw_invoices: rawInvoices.length,
      unique_invoices: dedupedInvoices.length,
      duplicates_collapsed: duplicatesCollapsed,
      duplicate_payments_collapsed: dupPaymentsCollapsed,
    },
    engine_processing_ms: Date.now() - tEngineStart,
  };
}
