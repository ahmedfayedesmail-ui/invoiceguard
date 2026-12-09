import test from 'node:test';
import assert from 'node:assert/strict';
import { ES_RULE_PACK } from '../src/entitlement/rule-pack.js';
import { evaluateDatasetEntitlements } from '../src/entitlement/engine.js';
import { aggregateOfficePortfolio } from '../src/entitlement/office-aggregator.js';
import { buildClaimDossierPackage } from '../src/entitlement/dossier.js';
import { addUtcDays } from '../src/entitlement/dates.js';
import { addRational, ZERO_RATIONAL, roundHalfUpToBigInt } from '../src/entitlement/rational.js';

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function parseRat(str) {
  const [n, d = '1'] = String(str).split('/');
  return { num: BigInt(n), den: BigInt(d) };
}

function makeRandInv(rng, idSuffix, receiptIso, amountCents, extra = {}) {
  return {
    office_id: extra.office_id || 'OFF-PBT-1',
    end_client_id: extra.end_client_id || `CLI-${randInt(rng, 1, 4)}`,
    invoice_id: `INV-${idSuffix}`,
    invoice_number: `F-PBT-${idSuffix}`,
    invoice_issue_date: receiptIso,
    invoice_receipt_date: receiptIso,
    goods_or_service_receipt_date: receiptIso,
    acceptance_procedure_required: false,
    acceptance_date: null,
    contractual_due_date: null,
    contractual_payment_terms_days: extra.terms ?? null,
    due_date_source: 'NONE',
    creditor_id: extra.end_client_id || 'CLI-1',
    debtor_id: `DEB-${randInt(rng, 1, 20)}`,
    debtor_type: 'PRIVATE_B2B',
    transaction_type: 'GOODS_DELIVERY',
    creditor_country: 'ES',
    debtor_country: 'ES',
    applicable_law: 'ES',
    currency: 'EUR',
    invoice_amount_cents: amountCents,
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
    debt_unit_ref: `INV-${idSuffix}`,
    ...extra,
  };
}

function wrapDataset(invoices, payments = [], adjustments = [], extra = {}) {
  return {
    office_id: invoices[0]?.office_id || 'OFF-PBT-1',
    office_physical_country: 'ES',
    end_client_id: invoices[0]?.end_client_id || 'CLI-1',
    calculation_cutoff_date: extra.cutoff || '2026-12-31',
    consent_granted: true,
    registration_required: false,
    observation_window: extra.observation_window || { start: '2026-01-01', end: '2026-12-31', complete_12m: true },
    payment_dataset_supplied: true,
    invoices,
    payments,
    adjustments,
    contract_terms: [],
  };
}

const SEEDS = 500;

test('PBT 1/14 (500 seeds): Determinism — identical datasets yield identical calculation hashes and monetary amounts', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 17);
    const receipt = addUtcDays('2024-01-05', randInt(rng, 0, 900));
    const amt = BigInt(randInt(rng, 1000, 5000000));
    const inv = makeRandInv(rng, seed, receipt, amt);
    const payDate = addUtcDays(receipt, randInt(rng, 1, 220));
    const clampedPay = payDate <= '2026-12-31' ? payDate : '2026-12-31';
    const pays = clampedPay > receipt ? [{
      payment_event_id: `PAY-${seed}`,
      invoice_reference: inv.invoice_id,
      payment_amount_cents: amt / 2n,
      payment_date: clampedPay,
      value_date: clampedPay,
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    }] : [];
    const a = evaluateDatasetEntitlements(wrapDataset([inv], pays), ES_RULE_PACK).invoice_results[0];
    const b = evaluateDatasetEntitlements(wrapDataset([inv], pays), ES_RULE_PACK).invoice_results[0];
    assert.equal(a.evidence_record.calculation_hash, b.evidence_record.calculation_hash);
    assert.equal(a.monetary_values.total_verified_entitlement_cents, b.monetary_values.total_verified_entitlement_cents);
  }
});

test('PBT 2/14 (500 seeds): Row permutation invariance — shuffling invoices and payments leaves totals unchanged', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 31);
    const invs = [];
    const pays = [];
    for (let k = 0; k < 4; k++) {
      const rDate = addUtcDays('2024-02-01', randInt(rng, 0, 800));
      const amt = BigInt(randInt(rng, 5000, 900000));
      const inv = makeRandInv(rng, `${seed}-${k}`, rDate, amt);
      invs.push(inv);
      const pDate = addUtcDays(rDate, randInt(rng, 35, 180));
      if (pDate <= '2026-12-31') {
        pays.push({
          payment_event_id: `P-${seed}-${k}`,
          invoice_reference: inv.invoice_id,
          payment_amount_cents: BigInt(randInt(rng, 100, Number(amt))),
          payment_date: pDate,
          value_date: pDate,
          payment_currency: 'EUR',
          allocation_evidence: 'EXPLICIT_INVOICE_REF',
          reversal_status: 'NONE',
        });
      }
    }
    const revInvs = [...invs].reverse();
    const revPays = [...pays].reverse();
    const agg1 = aggregateOfficePortfolio(evaluateDatasetEntitlements(wrapDataset(invs, pays), ES_RULE_PACK));
    const agg2 = aggregateOfficePortfolio(evaluateDatasetEntitlements(wrapDataset(revInvs, revPays), ES_RULE_PACK));
    assert.equal(agg1.offices[0].verified_entitlement_cents, agg2.offices[0].verified_entitlement_cents);
  }
});

test('PBT 3/14 (500 seeds): Duplicate concatenation idempotency — doubling uploads never inflates verified EUR', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 47);
    const inv = makeRandInv(rng, seed, addUtcDays('2025-01-01', randInt(rng, 0, 500)), BigInt(randInt(rng, 5000, 1000000)));
    const payDate = addUtcDays(inv.goods_or_service_receipt_date, randInt(rng, 35, 120));
    const pay = {
      payment_event_id: `P-${seed}`,
      invoice_reference: inv.invoice_id,
      payment_amount_cents: inv.invoice_amount_cents / 2n,
      payment_date: payDate,
      value_date: payDate,
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    };
    const once = evaluateDatasetEntitlements(wrapDataset([inv], [pay]), ES_RULE_PACK);
    const twice = evaluateDatasetEntitlements(wrapDataset([inv, { ...inv }], [pay, { ...pay }]), ES_RULE_PACK);
    assert.equal(twice.invoice_results.length, 1);
    assert.equal(twice.invoice_results[0].monetary_values.total_verified_entitlement_cents, once.invoice_results[0].monetary_values.total_verified_entitlement_cents);
  }
});

test('PBT 4/14 (500 seeds): Exact rational additivity across multi-semester & leap-year boundaries', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 61);
    const rDate = addUtcDays('2024-01-01', randInt(rng, 0, 950));
    const cutoff = addUtcDays(rDate, randInt(rng, 40, 260));
    const clampedCutoff = cutoff <= '2026-12-31' ? cutoff : '2026-12-31';
    const inv = makeRandInv(rng, seed, rDate, BigInt(randInt(rng, 1000, 5000000)));
    const r = evaluateDatasetEntitlements(wrapDataset([inv], [], [], { cutoff: clampedCutoff }), ES_RULE_PACK).invoice_results[0];
    if (r.classification.financial_state === 'VERIFIED') {
      let sumRat = ZERO_RATIONAL;
      let segDispSum = 0n;
      for (const p of r.interest_periods) {
        sumRat = addRational(sumRat, parseRat(p.exact_rational_fraction));
        segDispSum += BigInt(p.segment_display_cents);
      }
      const roundedTotal = roundHalfUpToBigInt(sumRat);
      assert.equal(r.monetary_values.verified_interest_cents, roundedTotal);
      assert.equal(r.monetary_values.rounding_residual_cents, roundedTotal - segDispSum);
      assert.ok(r.monetary_values.rounding_residual_cents <= BigInt(r.interest_periods.length));
    }
  }
});

test('PBT 5/14 (500 seeds): Time monotonicity — paying later never decreases interest', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 73);
    const rDate = addUtcDays('2024-01-01', randInt(rng, 0, 700));
    const amt = BigInt(randInt(rng, 10000, 2000000));
    const inv = makeRandInv(rng, seed, rDate, amt);
    const d1 = addUtcDays(rDate, randInt(rng, 31, 90));
    const d2 = addUtcDays(d1, randInt(rng, 0, 90));
    const mkPay = (d) => ({
      payment_event_id: `P-${seed}-${d}`,
      invoice_reference: inv.invoice_id,
      payment_amount_cents: amt,
      payment_date: d,
      value_date: d,
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    });
    const res1 = evaluateDatasetEntitlements(wrapDataset([inv], [mkPay(d1)]), ES_RULE_PACK).invoice_results[0];
    const res2 = evaluateDatasetEntitlements(wrapDataset([inv], [mkPay(d2)]), ES_RULE_PACK).invoice_results[0];
    assert.ok(res2.monetary_values.verified_interest_cents >= res1.monetary_values.verified_interest_cents);
  }
});

test('PBT 6/14 (500 seeds): Principal monotonicity — larger principal never decreases interest', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 89);
    const rDate = addUtcDays('2024-01-01', randInt(rng, 0, 750));
    const p1 = BigInt(randInt(rng, 1000, 1000000));
    const p2 = p1 + BigInt(randInt(rng, 0, 1000000));
    const res1 = evaluateDatasetEntitlements(wrapDataset([makeRandInv(rng, `${seed}a`, rDate, p1)]), ES_RULE_PACK).invoice_results[0];
    const res2 = evaluateDatasetEntitlements(wrapDataset([makeRandInv(rng, `${seed}b`, rDate, p2)]), ES_RULE_PACK).invoice_results[0];
    assert.ok(res2.monetary_values.verified_interest_cents >= res1.monetary_values.verified_interest_cents);
  }
});

test('PBT 7/14 (500 seeds): Zero mora on timely settlement — payment on or before due date yields €0 interest & €0 fixed comp', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 101);
    const rDate = addUtcDays('2024-01-01', randInt(rng, 0, 800));
    const amt = BigInt(randInt(rng, 1000, 1000000));
    const inv = makeRandInv(rng, seed, rDate, amt);
    const payDate = addUtcDays(rDate, randInt(rng, 0, 30)); // due date is rDate + 30
    const res = evaluateDatasetEntitlements(wrapDataset([inv], [{
      payment_event_id: `P-TIMELY-${seed}`,
      invoice_reference: inv.invoice_id,
      payment_amount_cents: amt,
      payment_date: payDate,
      value_date: payDate,
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    }]), ES_RULE_PACK).invoice_results[0];
    assert.equal(res.monetary_values.total_verified_entitlement_cents, 0n);
    assert.equal(res.fixed_compensation.verified_fixed_compensation_cents, 0n);
  }
});

test('PBT 8/14 (500 seeds): Partial payment never produces more interest than remaining unpaid through cutoff', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 113);
    const rDate = addUtcDays('2025-01-01', randInt(rng, 0, 400));
    const amt = BigInt(randInt(rng, 10000, 2000000));
    const inv = makeRandInv(rng, seed, rDate, amt);
    const pDate = addUtcDays(rDate, randInt(rng, 32, 120));
    const partialAmt = BigInt(randInt(rng, 100, Number(amt)));
    const unpaidRes = evaluateDatasetEntitlements(wrapDataset([inv], []), ES_RULE_PACK).invoice_results[0];
    const partialRes = evaluateDatasetEntitlements(wrapDataset([inv], [{
      payment_event_id: `P-PART-${seed}`,
      invoice_reference: inv.invoice_id,
      payment_amount_cents: partialAmt,
      payment_date: pDate,
      value_date: pDate,
      payment_currency: 'EUR',
      allocation_evidence: 'EXPLICIT_INVOICE_REF',
      reversal_status: 'NONE',
    }]), ES_RULE_PACK).invoice_results[0];
    assert.ok(partialRes.monetary_values.verified_interest_cents <= unpaidRes.monetary_values.verified_interest_cents);
  }
});

test('PBT 9/14 (500 seeds): State separation — mutual exclusivity of VERIFIED vs POTENTIAL and zero bank-cash leakage from credit notes/offsets', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 131);
    const rDate = addUtcDays('2025-01-01', randInt(rng, 0, 400));
    const amt = BigInt(randInt(rng, 10000, 1000000));
    const perf = rng() < 0.5 ? 'CREDITOR_PERFORMANCE_CONFIRMED' : 'CREDITOR_PERFORMANCE_NOT_CONFIRMED';
    const inv = makeRandInv(rng, seed, rDate, amt, { performance_status: perf });
    const adjAmt = BigInt(randInt(rng, 100, Number(amt / 2n)));
    const adjDate = addUtcDays(rDate, randInt(rng, 35, 90));
    const adj = rng() < 0.5
      ? { credit_note_id: `CN-${seed}`, invoice_reference: inv.invoice_id, credit_note_amount_cents: adjAmt, credit_note_date: adjDate, adjustment_reason: 'RETURNED_GOODS' }
      : { offset_id: `OFF-${seed}`, invoice_reference: inv.invoice_id, offset_amount_cents: adjAmt, offset_date: adjDate };
    const r = evaluateDatasetEntitlements(wrapDataset([inv], [], [adj]), ES_RULE_PACK).invoice_results[0];
    assert.ok(!(r.monetary_values.total_verified_entitlement_cents > 0n && r.monetary_values.total_potential_entitlement_cents > 0n));
    assert.equal(r.monetary_values.bank_cash_recovered_cents, 0n);
    assert.equal(r.monetary_values.non_cash_settlement_cents, adjAmt);
  }
});

test('PBT 10/14 (500 seeds): Office-to-client cent-exact reconciliation holds across random multi-client portfolios', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 149);
    const invs = [];
    for (let k = 0; k < 5; k++) {
      const rDate = addUtcDays('2025-01-01', randInt(rng, 0, 500));
      const inv = makeRandInv(rng, `${seed}-${k}`, rDate, BigInt(randInt(rng, 1000, 500000)), {
        end_client_id: `CLI-${randInt(rng, 1, 3)}`,
      });
      invs.push(inv);
    }
    const agg = aggregateOfficePortfolio(evaluateDatasetEntitlements(wrapDataset(invs), ES_RULE_PACK));
    const off = agg.offices[0];
    assert.equal(off.reconciliation_ok, true);
    const clientSum = off.clients.reduce((acc, c) => acc + c.verified_entitlement_cents, 0n);
    assert.equal(off.verified_entitlement_cents, clientSum);
  }
});

test('PBT 11/14 (500 seeds): Cross-office isolation — adding Office B never mutates Office A totals or threshold outcome', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 167);
    const invA = makeRandInv(rng, `A-${seed}`, addUtcDays('2025-06-01', randInt(rng, 0, 300)), BigInt(randInt(rng, 5000, 600000)), { office_id: 'OFF-A', end_client_id: 'CLI-A' });
    const invB = makeRandInv(rng, `B-${seed}`, addUtcDays('2025-06-01', randInt(rng, 0, 300)), BigInt(randInt(rng, 5000, 900000)), { office_id: 'OFF-B', end_client_id: 'CLI-B' });
    const soloA = aggregateOfficePortfolio(evaluateDatasetEntitlements(wrapDataset([invA]), ES_RULE_PACK)).offices_by_id['OFF-A'];
    const both = aggregateOfficePortfolio(evaluateDatasetEntitlements(wrapDataset([invA, invB]), ES_RULE_PACK)).offices_by_id['OFF-A'];
    assert.equal(both.verified_entitlement_cents, soloA.verified_entitlement_cents);
    assert.equal(both.threshold_500_eur_met, soloA.threshold_500_eur_met);
  }
});

test('PBT 12/14 (500 seeds): Incomplete <12m window never flips threshold_500_eur_met to true regardless of euro value', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 179);
    const inv = makeRandInv(rng, seed, addUtcDays('2026-01-01', randInt(rng, 0, 200)), BigInt(randInt(rng, 100000, 9000000)));
    const daysWin = randInt(rng, 30, 300);
    const winEnd = addUtcDays('2026-01-01', daysWin);
    const out = evaluateDatasetEntitlements(wrapDataset([inv]), ES_RULE_PACK);
    const agg = aggregateOfficePortfolio(out, { observation_window: { start: '2026-01-01', end: winEnd, complete_12m: false } });
    assert.equal(agg.offices[0].threshold_500_eur_evaluated, false);
    assert.equal(agg.offices[0].threshold_500_eur_met, false);
    assert.equal(agg.offices[0].observed_annual_verified_cents, null);
    assert.equal(agg.offices[0].annualized_estimate_label, 'ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL');
  }
});

test('PBT 13/14 (500 seeds): Future dates without published BOE rate (>2026-12-31) never emit VERIFIED entitlements', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 193);
    const rDate = addUtcDays('2026-12-05', randInt(rng, 0, 120));
    const cutoff = addUtcDays(rDate, randInt(rng, 35, 180));
    const inv = makeRandInv(rng, seed, rDate, BigInt(randInt(rng, 10000, 1000000)));
    const r = evaluateDatasetEntitlements(wrapDataset([inv], [], [], { cutoff }), ES_RULE_PACK).invoice_results[0];
    assert.notEqual(r.classification.financial_state, 'VERIFIED');
    assert.equal(r.monetary_values.total_verified_entitlement_cents, 0n);
  }
});

test('PBT 14/14 (500 seeds): CSV formula neutralization guarantees no exported cell starts with unescaped =, +, -, @, tab, CR', () => {
  const prefixes = ['=', '+', '-', '@', '\t', '\r'];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rng = createRng(seed * 211);
    const pfx = prefixes[randInt(rng, 0, prefixes.length - 1)];
    const inv = makeRandInv(rng, seed, '2026-06-01', 100000n, {
      invoice_number: `${pfx}PAYLOAD(${seed})`,
      end_client_id: `${pfx}CLI-${seed}`,
    });
    const out = evaluateDatasetEntitlements(wrapDataset([inv]), ES_RULE_PACK);
    const agg = aggregateOfficePortfolio(out);
    const pkg = buildClaimDossierPackage({ engineOutput: out, officeAggregation: agg, options: { humanReviewConfirmed: true } });
    const rowLine = pkg.schedule_csv.trim().split('\n')[1];
    // Split quoted CSV cells safely for this synthetic test (none contain embedded commas/quotes)
    const cells = rowLine.split('","').map((c) => c.replace(/^"|"$/g, ''));
    for (const cell of cells) {
      if (cell.length > 0 && prefixes.includes(cell[0])) {
        assert.match(cell, /^-\d+(\.\d+)?$/, `Unneutralized formula prefix in exported CSV cell: ${cell}`);
      }
    }
  }
});
