import test from 'node:test';
import assert from 'node:assert/strict';
import { ES_RULE_PACK } from '../src/entitlement/rule-pack.js';
import { evaluateDatasetEntitlements } from '../src/entitlement/engine.js';
import { aggregateOfficePortfolio, OFFICE_ANNUAL_THRESHOLD_CENTS } from '../src/entitlement/office-aggregator.js';
import { parseAndMapEntitlementCsv, neutralizeCsvCell } from '../src/entitlement/csv-intake.js';
import { buildClaimDossierPackage } from '../src/entitlement/dossier.js';

function makeInvoice(overrides = {}) {
  return {
    office_id: 'OFF-AT-01',
    end_client_id: 'CLI-AT-01',
    invoice_id: 'INV-AT-1',
    invoice_number: 'F-2026-AT-1',
    invoice_issue_date: '2026-06-01',
    invoice_receipt_date: '2026-06-01',
    goods_or_service_receipt_date: '2026-06-01',
    acceptance_procedure_required: false,
    acceptance_date: null,
    contractual_due_date: null,
    contractual_payment_terms_days: null,
    due_date_source: 'NONE',
    creditor_id: 'CLI-AT-01',
    debtor_id: 'DEB-AT-01',
    debtor_type: 'PRIVATE_B2B',
    transaction_type: 'GOODS_DELIVERY',
    creditor_country: 'ES',
    debtor_country: 'ES',
    applicable_law: 'ES',
    currency: 'EUR',
    invoice_amount_cents: 100000n,
    tax_amount_cents: 0n,
    irpf_withheld_cents: 0n,
    contractual_interest_status: 'CONFIRMED_NO_AGREEMENT',
    contractual_interest_rate_pct: null,
    contract_review_status: 'NONE',
    is_periodic_grouped_invoice: false,
    payment_instrument_regime: 'STANDARD_TRANSFER',
    performance_status: 'CREDITOR_PERFORMANCE_CONFIRMED',
    dispute_status: 'NONE',
    insolvency_status: 'NONE',
    debt_unit_ref: 'INV-AT-1',
    ...overrides,
  };
}

function makeDataset(invoices, payments = [], adjustments = [], extra = {}) {
  return {
    office_id: invoices[0]?.office_id || 'OFF-AT-01',
    office_physical_country: 'ES',
    end_client_id: invoices[0]?.end_client_id || 'CLI-AT-01',
    calculation_cutoff_date: '2026-10-31',
    consent_granted: true,
    registration_required: false,
    observation_window: { start: '2026-01-01', end: '2026-12-31', complete_12m: true },
    payment_dataset_supplied: true,
    invoices,
    payments,
    adjustments,
    contract_terms: [],
    ...extra,
  };
}

const adversarialCases = [];
const addCase = (name, fn) => adversarialCases.push({ name, fn });

addCase('AT-001: Missing explicit local-processing consent blocks engine execution cleanly', () => {
  const out = evaluateDatasetEntitlements(makeDataset([makeInvoice()], [], [], { consent_granted: false }), ES_RULE_PACK);
  assert.equal(out.consent_granted, false);
  const r = out.invoice_results[0];
  assert.equal(r.classification.financial_state, null);
  assert.equal(r.classification.operational_status, 'CALCULATION_BLOCKED');
  assert.equal(r.due_date.source, 'CONSENT_GATE_BLOCKED');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
});

addCase('AT-002: Missing delivery/service receipt date never falls back to invoice_issue_date', () => {
  const ds = makeDataset([makeInvoice({ goods_or_service_receipt_date: null })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.operational_status, 'INSUFFICIENT_DATA');
  assert.equal(r.due_date.date, null);
  assert.equal(r.due_date.source, 'MISSING_DELIVERY_RECEIPT_DATE');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
});

addCase('AT-003: Contractual term >60 calendar days triggers REVIEW_REQUIRED instead of silent acceptance', () => {
  const ds = makeDataset([makeInvoice({ contractual_payment_terms_days: 90 })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.equal(r.due_date.source, 'POTENTIALLY_ABUSIVE_GT_60D_TERM');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
});

addCase('AT-004: Art. 9.1 Ley 3/2004: contractual interest <= 30% of statutory rate is presumptively abusive even if reviewed', () => {
  // 2026 H2 statutory = 10.40%; 30% = 3.12%. Rate 3.00% <= 30% statutory.
  const ds = makeDataset([makeInvoice({
    goods_or_service_receipt_date: '2026-07-01',
    contractual_interest_status: 'APPROVED_CONTRACTUAL_FIXED',
    contractual_interest_rate_pct: '3.00',
    contract_review_status: 'CLEARED_BY_COUNSEL',
  })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.ok(r.reason_codes.includes('REV_POTENTIALLY_ABUSIVE_INTEREST_CLAUSE_ART_9'));
  assert.equal(r.monetary_values.verified_interest_cents, 0n);
});

addCase('AT-005: Art. 9.1: contractual interest between 30% and 100% requires CLEARED_BY_COUNSEL; cleared verifies', () => {
  const uncleared = evaluateDatasetEntitlements(makeDataset([makeInvoice({
    goods_or_service_receipt_date: '2026-07-01',
    contractual_interest_status: 'APPROVED_CONTRACTUAL_FIXED',
    contractual_interest_rate_pct: '5.20',
    contract_review_status: 'NONE',
  })]), ES_RULE_PACK).invoice_results[0];
  assert.equal(uncleared.classification.operational_status, 'REVIEW_REQUIRED');
  assert.ok(uncleared.reason_codes.includes('REV_SUB_STATUTORY_RATE_REQUIRES_COUNSEL_CLEARANCE'));

  const cleared = evaluateDatasetEntitlements(makeDataset([makeInvoice({
    goods_or_service_receipt_date: '2026-07-01',
    contractual_interest_status: 'APPROVED_CONTRACTUAL_FIXED',
    contractual_interest_rate_pct: '5.20',
    contract_review_status: 'CLEARED_BY_COUNSEL',
  })]), ES_RULE_PACK).invoice_results[0];
  assert.equal(cleared.classification.financial_state, 'VERIFIED');
  assert.ok(cleared.reason_codes.includes('ART_7_1_CONTRACTUAL_RATE_PRECEDENCE'));
});

addCase('AT-006: Unknown contractual interest status never defaults blindly to statutory rate', () => {
  const ds = makeDataset([makeInvoice({ contractual_interest_status: 'UNKNOWN' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.ok(r.reason_codes.includes('REV_UNKNOWN_CONTRACTUAL_INTEREST_CLAUSE'));
  assert.equal(r.monetary_values.verified_interest_cents, 0n);
});

addCase('AT-007: Unconfirmed creditor performance prevents VERIFIED entitlement under Art. 6', () => {
  const ds = makeDataset([makeInvoice({ performance_status: 'CREDITOR_PERFORMANCE_NOT_CONFIRMED' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
  assert.ok(r.monetary_values.total_potential_entitlement_cents > 0n);
});

addCase('AT-008: Debtor non-responsibility established eliminates interest and €40 compensation under Arts. 6.b & 8.2', () => {
  const ds = makeDataset([makeInvoice({ performance_status: 'DEBTOR_NON_RESPONSIBILITY_ESTABLISHED' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, null);
  assert.equal(r.classification.operational_status, 'OUT_OF_SCOPE');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
  assert.equal(r.fixed_compensation.verified_fixed_compensation_cents, 0n);
});

addCase('AT-009: Active commercial dispute holds calculation as REVIEW_REQUIRED with zero verified amount', () => {
  const ds = makeDataset([makeInvoice({ dispute_status: 'QUANTITY_DISPUTED' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
});

addCase('AT-010: Full payment received on exact legal due date generates €0.00 interest and €0.00 fixed comp', () => {
  // receipt 2026-06-01 -> statutory due 2026-07-01
  const ds = makeDataset([makeInvoice()], [{
    payment_event_id: 'PAY-ON-TIME',
    invoice_reference: 'INV-AT-1',
    payment_amount_cents: 100000n,
    payment_date: '2026-07-01',
    value_date: '2026-07-01',
    payment_currency: 'EUR',
    allocation_evidence: 'EXPLICIT_INVOICE_REF',
    reversal_status: 'NONE',
  }]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, null);
  assert.equal(r.classification.operational_status, 'NO_ENTITLEMENT_TIMELY_PAYMENT');
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
  assert.equal(r.fixed_compensation.verified_fixed_compensation_cents, 0n);
});

addCase('AT-011: Partial payment stops interest accrual on paid portion from bank value date', () => {
  // Due 2026-07-01; EUR 1000 unpaid 2026-07-02..2026-07-11 (10d), then EUR 600 paid on 2026-07-11 -> EUR 400 remaining 2026-07-12..2026-07-31 (20d)
  const ds = makeDataset([makeInvoice({ invoice_amount_cents: 100000n })], [
    {
      payment_event_id: 'P-1',
      invoice_reference: 'INV-AT-1',
      payment_amount_cents: 60000n,
      payment_date: '2026-07-11',
      value_date: '2026-07-11',
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    },
    {
      payment_event_id: 'P-2',
      invoice_reference: 'INV-AT-1',
      payment_amount_cents: 40000n,
      payment_date: '2026-07-31',
      value_date: '2026-07-31',
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    },
  ]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'VERIFIED');
  assert.equal(r.interest_periods.length, 2);
  assert.equal(r.interest_periods[0].principal_cents, 100000n);
  assert.equal(r.interest_periods[1].principal_cents, 40000n);
  assert.equal(r.fixed_compensation.verified_fixed_compensation_cents, 4000n);
});

addCase('AT-012: Payment reversal keeps principal unextinguished and routes to REVIEW_REQUIRED', () => {
  const ds = makeDataset([makeInvoice()], [{
    payment_event_id: 'PAY-REV-1',
    invoice_reference: 'INV-AT-1',
    payment_amount_cents: 100000n,
    payment_date: '2026-07-15',
    value_date: '2026-07-15',
    payment_currency: 'EUR',
    allocation_evidence: 'EXPLICIT_INVOICE_REF',
    reversal_status: 'SEPA_DIRECT_DEBIT_RETURNED',
  }]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.ok(r.reason_codes.includes('PAYMENT_REVERSAL_UNEXTINGUISHED_PRINCIPAL'));
  assert.equal(r.monetary_values.verified_interest_cents, 0n);
});

addCase('AT-013: Credit note reduces principal ex nunc when commercially justified, never counted as bank cash', () => {
  const ds = makeDataset(
    [makeInvoice({ invoice_amount_cents: 100000n })],
    [],
    [{
      credit_note_id: 'CN-AT-1',
      invoice_reference: 'INV-AT-1',
      credit_note_amount_cents: 25000n,
      credit_note_date: '2026-08-01',
      adjustment_reason: 'VOLUME_REBATE_AGREED',
    }]
  );
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'VERIFIED');
  assert.equal(r.monetary_values.bank_cash_recovered_cents, 0n);
  assert.equal(r.monetary_values.non_cash_settlement_cents, 25000n);
  assert.ok(r.reason_codes.includes('CREDIT_NOTE_EX_NUNC_ADJUSTMENT'));
});

addCase('AT-014: Bilateral offset tracked strictly as non_cash_settlement_cents, never bank cash', () => {
  const ds = makeDataset(
    [makeInvoice({ invoice_amount_cents: 100000n })],
    [],
    [{
      offset_id: 'OFF-AT-1',
      invoice_reference: 'INV-AT-1',
      offset_amount_cents: 100000n,
      offset_date: '2026-08-15',
    }]
  );
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.monetary_values.bank_cash_recovered_cents, 0n);
  assert.equal(r.monetary_values.non_cash_settlement_cents, 100000n);
  assert.ok(r.reason_codes.includes('OFFSET_SET_OFF_CC_1195_1202'));
});

addCase('AT-015: IRPF withholding principal ambiguity routed to REVIEW_REQUIRED (DEC-10 blocked)', () => {
  const ds = makeDataset([makeInvoice({ invoice_amount_cents: 100000n, irpf_withheld_cents: 15000n })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, 'POTENTIAL');
  assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
  assert.ok(r.reason_codes.includes('REV_IRPF_WITHHOLDING_PRINCIPAL_REVIEW'));
});

addCase('AT-016: Duplicate identical invoice inside single upload is collapsed without duplicating €40', () => {
  const inv = makeInvoice();
  const ds = makeDataset([inv, { ...inv }]);
  const out = evaluateDatasetEntitlements(ds, ES_RULE_PACK);
  assert.equal(out.invoice_results.length, 1);
  assert.equal(out.dedup_stats.duplicates_collapsed, 1);
  assert.equal(out.invoice_results[0].fixed_compensation.verified_fixed_compensation_cents, 4000n);
});

addCase('AT-017: Cross-file duplicate invoice upload collapses cleanly and produces identical entitlement_id', () => {
  const inv1 = makeInvoice({ source_file_id: 'FILE-A.csv' });
  const inv2 = makeInvoice({ source_file_id: 'FILE-B.csv' });
  const single = evaluateDatasetEntitlements(makeDataset([inv1]), ES_RULE_PACK);
  const doubled = evaluateDatasetEntitlements(makeDataset([inv1, inv2]), ES_RULE_PACK);
  assert.equal(doubled.invoice_results.length, 1);
  assert.equal(doubled.invoice_results[0].entitlement_id, single.invoice_results[0].entitlement_id);
  assert.ok(doubled.invoice_results[0].reason_codes.includes('CROSS_FILE_DEDUP_SINGLE_COUNT'));
});

addCase('AT-018: Conflicting duplicate invoice amounts on identical canonical key rejected at Stage 1', () => {
  const inv1 = makeInvoice({ invoice_amount_cents: 100000n });
  const inv2 = makeInvoice({ invoice_amount_cents: 125000n });
  const r = evaluateDatasetEntitlements(makeDataset([inv1, inv2]), ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.operational_status, 'INVALID_INPUT');
  assert.ok(r.reason_codes.includes('REJ_CONFLICTING_DUPLICATE_INVOICE'));
  assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
});

addCase('AT-019: Shared debt_unit_ref instalments do not auto-multiply €40 fixed compensation', () => {
  const ds = makeDataset([
    makeInvoice({ invoice_id: 'INV-INST-1', invoice_number: 'F-INST-1', debt_unit_ref: 'CONTRACT-INSTALMENT-99' }),
    makeInvoice({ invoice_id: 'INV-INST-2', invoice_number: 'F-INST-2', debt_unit_ref: 'CONTRACT-INSTALMENT-99' }),
  ]);
  const out = evaluateDatasetEntitlements(ds, ES_RULE_PACK);
  for (const r of out.invoice_results) {
    assert.equal(r.classification.financial_state, 'POTENTIAL');
    assert.equal(r.classification.operational_status, 'REVIEW_REQUIRED');
    assert.equal(r.fixed_compensation.verified_fixed_compensation_cents, 0n);
    assert.ok(r.reason_codes.includes('REV_SHARED_DEBT_UNIT_FIXED_COMP_CHECK'));
  }
});

addCase('AT-020: Strict cross-office isolation prevents €500 threshold cross-contamination', () => {
  const ds = makeDataset([
    makeInvoice({ office_id: 'OFF-A', end_client_id: 'CLI-A', invoice_id: 'INV-A', invoice_number: 'FA-1', invoice_amount_cents: 3000000n }),
    makeInvoice({ office_id: 'OFF-B', end_client_id: 'CLI-B', invoice_id: 'INV-B', invoice_number: 'FB-1', invoice_amount_cents: 50000n }),
    makeInvoice({ office_id: 'OFF-C', end_client_id: 'CLI-C', invoice_id: 'INV-C', invoice_number: 'FC-1', invoice_amount_cents: 800000n }),
    makeInvoice({ office_id: 'OFF-D', end_client_id: 'CLI-D', invoice_id: 'INV-D', invoice_number: 'FD-1', invoice_amount_cents: 800000n }),
  ]);
  const out = evaluateDatasetEntitlements(ds, ES_RULE_PACK);
  const agg = aggregateOfficePortfolio(out, { observation_window: { start: '2026-01-01', end: '2026-12-31', complete_12m: true } });
  const offA = agg.offices_by_id['OFF-A'];
  const offB = agg.offices_by_id['OFF-B'];
  const offC = agg.offices_by_id['OFF-C'];
  const offD = agg.offices_by_id['OFF-D'];
  assert.ok(offA && offB && offC && offD);
  assert.equal(offA.threshold_500_eur_cents, OFFICE_ANNUAL_THRESHOLD_CENTS);
  assert.equal(offA.threshold_500_eur_met, true);
  assert.equal(offB.threshold_500_eur_met, false);
  assert.equal(offC.threshold_500_eur_met, false);
  assert.equal(offD.threshold_500_eur_met, false);
  assert.ok(offC.verified_entitlement_cents + offD.verified_entitlement_cents > OFFICE_ANNUAL_THRESHOLD_CENTS);
});

addCase('AT-021: Incomplete <12m observation window never evaluates €500 threshold and labels annualized estimate clearly', () => {
  const ds = makeDataset(
    [makeInvoice({ invoice_amount_cents: 1000000n })],
    [],
    [],
    { observation_window: { start: '2026-01-01', end: '2026-06-30', complete_12m: false } }
  );
  const out = evaluateDatasetEntitlements(ds, ES_RULE_PACK);
  const agg = aggregateOfficePortfolio(out, { observation_window: ds.observation_window });
  const o = agg.offices[0];
  assert.equal(o.threshold_500_eur_evaluated, false);
  assert.equal(o.threshold_500_eur_met, false);
  assert.equal(o.observed_annual_verified_cents, null);
  assert.equal(o.annualized_estimate_label, 'ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL');
});

addCase("AT-022: Ambiguous decimal '1.234' rejected cleanly at Stage 1 with zero silent parsing", () => {
  const ds = makeDataset([makeInvoice({ invoice_amount_cents: null, raw_amount_string: '1.234' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.operational_status, 'INVALID_INPUT');
  assert.ok(r.reason_codes.includes('REJ_AMBIGUOUS_DECIMAL_SEPARATOR'));
});

addCase("AT-023: Invalid non-leap calendar date '2026-02-29' quarantined at Stage 1", () => {
  const ds = makeDataset([makeInvoice({ invoice_issue_date: '2026-02-29', goods_or_service_receipt_date: '2026-02-29' })]);
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.operational_status, 'INVALID_INPUT');
  assert.ok(r.reason_codes.includes('REJ_INVALID_CALENDAR_DATE'));
});

addCase('AT-024: Uncovered future BOE statutory rate period (2027-02-15) blocks calculation instead of extrapolating 10.40%', () => {
  const ds = makeDataset(
    [makeInvoice({ goods_or_service_receipt_date: '2026-12-01' })],
    [],
    [],
    { calculation_cutoff_date: '2027-02-15' }
  );
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.equal(r.classification.financial_state, null);
  assert.equal(r.classification.operational_status, 'CALCULATION_BLOCKED');
  assert.ok(r.reason_codes.includes('ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD'));
});

addCase('AT-025: CSV formula injection detected at intake and neutralized in exported schedule.csv', () => {
  const invCsv = [
    'invoice_id,invoice_number,invoice_issue_date,goods_or_service_receipt_date,debtor_id,applicable_law,currency,invoice_amount,performance_status,contractual_interest_status',
    '=CMD("calc"),F-2026-FORMULA,2026-06-01,2026-06-01,DEB-1,ES,EUR,1000.00,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT',
    '+SUM(A1:A2),F-2026-PLUS,2026-06-01,2026-06-01,DEB-2,ES,EUR,1000.00,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT',
  ].join('\n');
  const intake = parseAndMapEntitlementCsv({
    invoicesCsvText: invCsv,
    paymentsCsvText: 'payment_event_id,invoice_reference,payment_amount,payment_date\n',
    options: { consent_granted: true, calculation_cutoff_date: '2026-10-31', complete_12m: true },
  });
  assert.ok(intake.intake_telemetry.formula_injection_neutralized_count >= 2);
  assert.equal(neutralizeCsvCell('=1+1'), "'=1+1");
  assert.equal(neutralizeCsvCell('-12.34'), '-12.34');
  const out = evaluateDatasetEntitlements(intake.dataset, ES_RULE_PACK);
  const agg = aggregateOfficePortfolio(out, { observation_window: intake.dataset.observation_window });
  const pkg = buildClaimDossierPackage({ engineOutput: out, officeAggregation: agg, options: { humanReviewConfirmed: true } });
  const lines = pkg.schedule_csv.trim().split('\n').slice(1);
  for (const line of lines) {
    assert.ok(!line.startsWith('"=') && !line.startsWith('"+'), `Unsafe CSV formula start: ${line}`);
  }
});

addCase('AT-026: Claim Dossier builder rejects unconfirmed human review with HUMAN_REVIEW_CONFIRMATION_REQUIRED', () => {
  const ds = makeDataset([makeInvoice()]);
  const out = evaluateDatasetEntitlements(ds, ES_RULE_PACK);
  const agg = aggregateOfficePortfolio(out);
  assert.throws(
    () => buildClaimDossierPackage({ engineOutput: out, officeAggregation: agg, options: { humanReviewConfirmed: false } }),
    /HUMAN_REVIEW_CONFIRMATION_REQUIRED/
  );
});

addCase('AT-027: Limitation advisory triggers at >=1095 days noting both 3y distinto trafico (STS 756/2026) and 5y Art. 1964.2 CC', () => {
  const ds = makeDataset(
    [makeInvoice({
      invoice_issue_date: '2022-01-01',
      goods_or_service_receipt_date: '2022-01-01',
      transaction_type: 'GOODS_DELIVERY',
    })],
    [],
    [],
    { calculation_cutoff_date: '2026-11-30' }
  );
  // Note: 2022 is outside 2024H1..2026H2 BOE pack -> rate blocked, yet limitationNotice is attached at Stage 3->4!
  const r = evaluateDatasetEntitlements(ds, ES_RULE_PACK).invoice_results[0];
  assert.ok(r.limitation_notice !== null);
  assert.equal(r.limitation_notice.advisory_only, true);
  assert.ok(r.limitation_notice.age_days_since_due_date >= 1095);
  assert.match(r.limitation_notice.primary_three_year_risk, /STS 756\/2026/);
  assert.match(r.limitation_notice.five_year_residual_reference, /Art\. 1964\.2/);
});

addCase('AT-028: All Ley 3/2004 Art. 3 scope exclusions & non-EUR transactions return OUT_OF_SCOPE with EUR 0', () => {
  const excludedCases = [
    { debtor_type: 'CONSUMER' },
    { insolvency_status: 'CONCURSO_DECLARED' },
    { payment_instrument_regime: 'CAMBIARIO_PAGARE' },
    { payment_instrument_regime: 'PAGARE_CAMBIARIO' },
    { debtor_type: 'PUBLIC_ADMINISTRATION' },
    { transaction_type: 'RETAIL_SPECIAL_REGIME' },
    { transaction_type: 'RETAIL_COMERCIO_MINORISTA_ART_17_LOCM' },
    { applicable_law: 'FR' },
    { currency: 'USD' },
  ];
  for (const ov of excludedCases) {
    const r = evaluateDatasetEntitlements(makeDataset([makeInvoice(ov)]), ES_RULE_PACK).invoice_results[0];
    assert.equal(r.classification.financial_state, null, `Failed state for ${JSON.stringify(ov)}`);
    assert.equal(r.classification.operational_status, 'OUT_OF_SCOPE', `Failed op status for ${JSON.stringify(ov)}`);
    assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
    assert.equal(r.fixed_compensation.verified_fixed_compensation_cents, 0n);
  }
});

const batches = [
  ['Adversarial Batch 1 (AT-001..AT-007: Consent, Art. 4 & Art. 9.1 Rate Guards)', 0, 7],
  ['Adversarial Batch 2 (AT-008..AT-014: Art. 6 Disputes, Timely/Partial, Reversals, Non-Cash)', 7, 14],
  ['Adversarial Batch 3 (AT-015..AT-021: IRPF, Deduplication, Shared Debt Unit, Office Isolation)', 14, 21],
  ['Adversarial Batch 4 (AT-022..AT-028: Parsing, Rate Gaps, Formula Injection, Prescription, Exclusions)', 21, 28],
];

for (const [label, start, end] of batches) {
  test(label, () => {
    for (const c of adversarialCases.slice(start, end)) {
      c.fn();
    }
  });
}

test('Adversarial suite completeness: all 28 cases registered and executed', () => {
  assert.equal(adversarialCases.length, 28);
});

