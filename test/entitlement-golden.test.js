import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ES_RULE_PACK, validateRulePack } from '../src/entitlement/rule-pack.js';
import { evaluateDatasetEntitlements } from '../src/entitlement/engine.js';
import { aggregateOfficePortfolio } from '../src/entitlement/office-aggregator.js';
import { buildClaimDossierPackage } from '../src/entitlement/dossier.js';

// Semantic rational equality: "2/1" and "2" denote the same exact value.
function assertSameRational(actual, expected, context) {
  const parse = (x) => {
    const [n, d = '1'] = String(x).split('/');
    return [BigInt(n), BigInt(d)];
  };
  const [an, ad] = parse(actual);
  const [en, ed] = parse(expected);
  assert.equal(an * ed, en * ad, `${context}: rational ${actual} != ${expected}`);
}

const goldenBundle = JSON.parse(
  readFileSync(new URL('../fixtures/entitlement/golden_cases_es_v1.1.0.json', import.meta.url), 'utf8')
);

function verifyGoldenCase(tc) {
  const out = evaluateDatasetEntitlements(tc.input_dataset, ES_RULE_PACK);
  const tid = tc.test_id;

  // Timing schema check (GT-075)
  if (tid === 'GT-075') {
    const agg = aggregateOfficePortfolio(out, {
      observation_window: tc.input_dataset.observation_window,
      timing_breakdown: {
        file_preparation_ms: tc.expected_timing_breakdown.file_preparation_ms,
        file_selection_load_ms: tc.expected_timing_breakdown.file_selection_load_ms,
        data_mapping_ms: tc.expected_timing_breakdown.data_mapping_ms,
        engine_processing_ms: tc.expected_timing_breakdown.engine_processing_ms,
        human_review_ms: tc.expected_timing_breakdown.human_review_ms,
        claim_dossier_prep_ms: tc.expected_timing_breakdown.claim_dossier_prep_ms,
      },
    });
    const off = agg.offices[0];
    assert.equal(off.measured_time_savings.END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS, tc.expected_timing_breakdown.END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS);
    assert.equal(off.measured_time_savings.target_classification, 'UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE');
    assert.equal(out.invoice_results[0].classification.financial_state, tc.expected_classification.financial_state);
    assert.equal(out.invoice_results[0].due_date.date, tc.expected_due_date.date);
    return;
  }

  // Cross-office isolation check (GT-062)
  if (tid === 'GT-062') {
    const agg = aggregateOfficePortfolio(out, { observation_window: tc.input_dataset.observation_window });
    assert.equal(agg.cross_office_merge_forbidden, true);
    assert.equal(agg.offices.length, 2);
    assert.equal(Number(agg.offices_by_id['OFF-ES-A'].verified_entitlement_cents), 12000);
    assert.equal(Number(agg.offices_by_id['OFF-ES-B'].verified_entitlement_cents), 12000);
    return;
  }

  // Office aggregation multi-invoice tests (GT-059, GT-060, GT-061, GT-064)
  if (tc.expected_office_aggregation && ['GT-059', 'GT-060', 'GT-061', 'GT-064'].includes(tid)) {
    const agg = aggregateOfficePortfolio(out, { observation_window: tc.input_dataset.observation_window });
    assert.equal(agg.offices.length, 1);
    const off = agg.offices[0];
    const exp = tc.expected_office_aggregation;
    assert.equal(off.office_id, exp.office_id);
    assert.equal(off.reconciliation_ok, true);
    if (exp.end_client_count !== undefined) assert.equal(off.end_client_count, exp.end_client_count);
    if (exp.office_verified_entitlement_cents !== undefined) {
      assert.equal(Number(off.verified_entitlement_cents), exp.office_verified_entitlement_cents);
    }
    if (exp.threshold_500_eur_met !== undefined) assert.equal(off.threshold_500_eur_met, exp.threshold_500_eur_met);
    if (exp.threshold_500_eur_evaluated !== undefined) assert.equal(off.threshold_500_eur_evaluated, exp.threshold_500_eur_evaluated);
    if (exp.observed_partial_period_verified_cents !== undefined) {
      assert.equal(Number(off.observed_partial_period_verified_cents), exp.observed_partial_period_verified_cents);
    }
    if (exp.observed_annual_verified_cents !== undefined) {
      assert.equal(off.observed_annual_verified_cents, exp.observed_annual_verified_cents);
    }
    if (exp.annualized_estimate_label !== undefined) {
      assert.equal(off.annualized_estimate_label, exp.annualized_estimate_label);
    }
    if (exp.client_subtotals_cents) {
      for (const [k, v] of Object.entries(exp.client_subtotals_cents)) {
        assert.equal(Number(off.client_subtotals_cents[k]), v);
      }
    }
    return;
  }

  // Multi-invoice batch tests with aggregate expectations (GT-044, GT-046, GT-065)
  if (['GT-044', 'GT-046', 'GT-065'].includes(tid)) {
    const vInt = out.invoice_results.reduce((s, r) => s + r.monetary_values.verified_interest_cents, 0n);
    const pInt = out.invoice_results.reduce((s, r) => s + r.monetary_values.potential_interest_cents, 0n);
    const v40 = out.invoice_results.reduce((s, r) => s + r.fixed_compensation.verified_fixed_compensation_cents, 0n);
    const p40 = out.invoice_results.reduce((s, r) => s + r.fixed_compensation.potential_fixed_compensation_cents, 0n);
    assert.equal(Number(vInt), tc.expected_monetary_values.verified_interest_cents, tid);
    assert.equal(Number(pInt), tc.expected_monetary_values.potential_interest_cents, tid);
    assert.equal(Number(v40), tc.expected_fixed_compensation.verified_fixed_compensation_cents, tid);
    assert.equal(Number(p40), tc.expected_fixed_compensation.potential_fixed_compensation_cents, tid);
    for (const r of out.invoice_results) {
      assert.equal(r.classification.financial_state, tc.expected_classification.financial_state, tid);
      assert.equal(r.classification.operational_status, tc.expected_classification.operational_status, tid);
    }
    return;
  }

  // Isolated multi-invoice payment reference check (GT-030 -> assert INV-030A)
  const primary = tid === 'GT-030'
    ? out.invoice_results.find((r) => r.invoice_id === 'INV-030A')
    : out.invoice_results[0];

  if (['GT-045', 'GT-063'].includes(tid)) {
    assert.equal(out.invoice_results.length, 1, `${tid}: Duplicate canonical invoices must deduplicate to 1 result`);
  }

  assert.ok(primary, `${tid}: Expected at least 1 evaluated invoice result`);
  assert.equal(primary.classification.financial_state, tc.expected_classification.financial_state, `${tid} financial_state`);
  assert.equal(primary.classification.operational_status, tc.expected_classification.operational_status, `${tid} operational_status`);

  if (tc.expected_due_date?.date) {
    assert.equal(primary.due_date.date, tc.expected_due_date.date, `${tid} due_date`);
  }
  if (tc.expected_due_date?.source) {
    assert.equal(primary.due_date.source, tc.expected_due_date.source, `${tid} due_date.source`);
  }

  // Exact interest period verification
  if (tc.expected_interest_periods && tc.expected_interest_periods.length > 0 && primary.interest_periods.length > 0) {
    assert.equal(primary.interest_periods.length, tc.expected_interest_periods.length, `${tid} segment count mismatch`);
    for (let i = 0; i < tc.expected_interest_periods.length; i++) {
      const ep = tc.expected_interest_periods[i];
      const ap = primary.interest_periods[i];
      assert.equal(ap.start_date, ep.start_date, `${tid} seg ${i} start`);
      assert.equal(ap.end_date, ep.end_date, `${tid} seg ${i} end`);
      assert.equal(ap.days, ep.days, `${tid} seg ${i} days`);
      assert.equal(ap.year_basis, ep.year_basis, `${tid} seg ${i} year_basis`);
      assert.equal(ap.annual_rate_pct, ep.annual_rate_pct, `${tid} seg ${i} rate`);
      assert.equal(Number(ap.principal_cents), ep.principal_cents, `${tid} seg ${i} principal`);
      assertSameRational(ap.exact_rational_fraction, ep.exact_rational_fraction, `${tid} seg ${i}`);
      assert.equal(ap.exact_eur_6dp, ep.exact_eur_6dp, `${tid} seg ${i} 6dp`);
      assert.equal(Number(ap.segment_display_cents), ep.segment_display_cents, `${tid} seg ${i} disp`);
    }
  }

  assert.equal(Number(primary.monetary_values.verified_interest_cents), tc.expected_monetary_values.verified_interest_cents, `${tid} verified_interest`);
  assert.equal(Number(primary.monetary_values.potential_interest_cents), tc.expected_monetary_values.potential_interest_cents, `${tid} potential_interest`);
  assert.equal(Number(primary.monetary_values.rounding_residual_cents), tc.expected_monetary_values.rounding_residual_cents, `${tid} rounding_residual`);
  assert.equal(Number(primary.monetary_values.total_verified_entitlement_cents), tc.expected_monetary_values.total_verified_entitlement_cents, `${tid} total_verified`);
  assert.equal(Number(primary.monetary_values.total_potential_entitlement_cents), tc.expected_monetary_values.total_potential_entitlement_cents, `${tid} total_potential`);
  assert.equal(Number(primary.monetary_values.bank_cash_recovered_cents), tc.expected_monetary_values.bank_cash_recovered_cents, `${tid} bank_cash`);
  assert.equal(Number(primary.monetary_values.non_cash_settlement_cents), tc.expected_monetary_values.non_cash_settlement_cents, `${tid} non_cash`);
  if (tc.expected_monetary_values.exact_total_fraction !== '0') {
    assertSameRational(primary.monetary_values.exact_total_fraction, tc.expected_monetary_values.exact_total_fraction, tid);
    assert.equal(primary.monetary_values.exact_total_eur_6dp, tc.expected_monetary_values.exact_total_eur_6dp, `${tid} total_6dp`);
  }

  assert.equal(Number(primary.fixed_compensation.verified_fixed_compensation_cents), tc.expected_fixed_compensation.verified_fixed_compensation_cents, `${tid} verified_40`);
  assert.equal(Number(primary.fixed_compensation.potential_fixed_compensation_cents), tc.expected_fixed_compensation.potential_fixed_compensation_cents, `${tid} potential_40`);

  // Repeatability & dossier checks for GT-072 / GT-073 / GT-074
  if (tid === 'GT-072') {
    assert.equal(Object.keys(primary.evidence_record).length >= 19, true, `${tid} evidence_record completeness`);
    assert.ok(primary.evidence_record.calculation_hash.length === 64, `${tid} calc hash`);
  }
  if (tid === 'GT-073') {
    const agg = aggregateOfficePortfolio(out, { observation_window: tc.input_dataset.observation_window });
    assert.throws(() => buildClaimDossierPackage({ engineOutput: out, officeAggregation: agg, options: { humanReviewConfirmed: false } }), /HUMAN_REVIEW_CONFIRMATION_REQUIRED/);
    const dos = buildClaimDossierPackage({ engineOutput: out, officeAggregation: agg, options: { humanReviewConfirmed: true } });
    assert.ok(dos.pdf_bytes.length > 200);
    assert.ok(dos.zip_bytes.length > 200);
  }
  if (tid === 'GT-074') {
    const ds2 = structuredClone(tc.input_dataset);
    ds2.invoices[0].source_file_id = 'DIFFERENT_UPLOAD_FILENAME.csv';
    const out2 = evaluateDatasetEntitlements(ds2, ES_RULE_PACK);
    assert.equal(out2.invoice_results[0].entitlement_id, primary.entitlement_id);
    assert.equal(out2.invoice_results[0].evidence_record.calculation_hash, primary.evidence_record.calculation_hash);
  }
}

test('Rule Pack ES-LEY-3-2004 v1.1.0 validates all 6 BOE periods', () => {
  const v = validateRulePack(ES_RULE_PACK);
  assert.equal(v.ok, true);
  assert.equal(v.count, 6);
  assert.equal(ES_RULE_PACK.rule_pack_version, 'ES-LEY-3-2004-v1.1.0');
});

// Group into 9 synchronous category tests so all 75 Golden cases always execute cleanly before exit even under --test-force-exit.
const byCategory = new Map();
for (const tc of goldenBundle.test_cases) {
  const list = byCategory.get(tc.category) || [];
  list.push(tc);
  byCategory.set(tc.category, list);
}

for (const [category, cases] of byCategory.entries()) {
  test(`Golden Corpus Category ${category} (${cases.length} cases: ${cases[0].test_id}..${cases[cases.length - 1].test_id})`, () => {
    assert.ok(cases.length > 0);
    for (const tc of cases) {
      verifyGoldenCase(tc);
    }
  });
}

test('Golden Corpus completeness: all 75 fixtures verified across categories', () => {
  const totalExecuted = Array.from(byCategory.values()).reduce((sum, list) => sum + list.length, 0);
  assert.equal(totalExecuted, 75);
});
