// W2 independent money oracle. Expected values are computed BY HAND from the documented rules (docs/SPEC-ADJUSTMENTS.md rows D1, D4, D6 and the round-2 reversal row;
// docs/ARCHITECTURE-V2.md invariants) and written into each case together with the derivation. They are not read from product output and not from golden.json.
// The product is only called to be compared with them. A mismatch is a finding: it is reported, never "fixed" by editing the expected value.
// SYNTHETIC data only. Never evidence of accuracy on a real Amazon file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { fee, reversal, settlement } from './oracle-lib.mjs';

const cents = (x) => Math.round(Number(x) * 100);
const audit = (files, extra = {}) => { const r = runAudit({ settlements: files, ...extra }); assert.equal(r.ok, true, 'audit must run: ' + JSON.stringify(r.error ?? r.reason ?? '').slice(0, 200)); return r; };
const of = (r, rule) => r.findings.filter((f) => f.rule === rule);

// Each D1 case: base rows at one per-unit fee, then a run at a higher per-unit fee. Rows are [q, perUnitCents].
const run1 = (sku, days, rows, o = {}) => rows.map(([q, u], i) => fee({ day: days[i % days.length], sku, q, totalCents: -q * u, ...o }));
const D1 = [
  { id: 'D1-1 plain step, mixed quantities',
    // base 3 lines at 3.00 (q 1,2,1); new level 4.00 on lines q 1,2,3. Excess per unit = 4.00-3.00 = 1.00; units in the new run = 1+2+3 = 6; money = 6 x 1.00 = 6.00
    build: () => [...run1('A', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [2, 300], [1, 300]]), ...run1('A', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 400], [2, 400], [3, 400]])], want: { A: 600 } },
  { id: 'D1-2 level 3.00 to 4.50, 9 units',
    // excess 1.50 per unit; new run q 1,1,2,5 = 9 units; 9 x 1.50 = 13.50
    build: () => [...run1('B', ['2026-09-01', '2026-09-02', '2026-09-03'], [[2, 300], [1, 300], [1, 300]]), ...run1('B', ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], [[1, 450], [1, 450], [2, 450], [5, 450]])], want: { B: 1350 } },
  { id: 'D1-3 a partial fee reversal on a new-level line is deducted',
    // base 3.00 x 3 lines (q 1). New run 5.00 on q 2, 1, 1. Excess per line: 2 x 2.00 = 4.00, 1 x 2.00 = 2.00, 2.00. Gross 8.00.
    // The first line has 1.50 of its fee refunded (Refund row, same order and item, +1.50): net excess on that line 4.00 - 1.50 = 2.50. Money = 2.50 + 2.00 + 2.00 = 6.50
    build: () => { const l = run1('C', ['2026-09-10', '2026-09-11', '2026-09-12'], [[2, 500], [1, 500], [1, 500]]); return [...run1('C', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [1, 300], [1, 300]]), ...l, reversal(l[0], 150)]; }, want: { C: 650 } },
  { id: 'D1-4 a reversal larger than the line excess removes that line (floor 0), never goes negative',
    // same as D1-3 but the first line is refunded 7.00 (charged 10.00, net charged 3.00 against a correct 6.00, so no overcharge on that line). That line = 0, the others 2.00 + 2.00 = 4.00
    build: () => { const l = run1('D', ['2026-09-10', '2026-09-11', '2026-09-12'], [[2, 500], [1, 500], [1, 500]]); return [...run1('D', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [1, 300], [1, 300]]), ...l, reversal(l[0], 700)]; }, want: { D: 400 } },
  { id: 'D1-5 two SKUs get two separate findings with separate money',
    // E: 2.00 -> 2.50 on q 2,2,2 = 6 units x 0.50 = 3.00. F: 8.00 -> 9.20 on q 1,1,1 = 3 units x 1.20 = 3.60
    build: () => [...run1('E', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 200], [1, 200], [1, 200]]), ...run1('E', ['2026-09-10', '2026-09-11', '2026-09-12'], [[2, 250], [2, 250], [2, 250]]),
      ...run1('F', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 800], [1, 800], [1, 800]]), ...run1('F', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 920], [1, 920], [1, 920]])], want: { E: 300, F: 360 } },
  { id: 'D1-EDGE a 4% rise (3.00 to 3.12) reaches max(4%, 0.10) so it is a step (round 6 stepPct 4 boundary)',
    // G: 3.00 -> 3.12 on q 1,1,1 = 3 units x 0.12 = 0.36
    build: () => [...run1('G', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [1, 300], [1, 300]]), ...run1('G', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 312], [1, 312], [1, 312]])], want: { G: 36 } },
];
for (const c of D1) {
  test('ORACLE ' + c.id, () => {
    const r = audit([settlement('S-1', '2026-09-01', '2026-09-30', c.build())]);
    const got = {}; for (const f of of(r, 'D1')) got[f.sku] = cents(f.money);
    assert.deepEqual(got, c.want, c.id + ': D1 money by SKU in cents (oracle on the right)');
    // claimable total per documented invariant: totals == sum of claimable findings per currency
    const claimable = of(r, 'D1').filter((f) => f.claimState === 'claimable').reduce((a, f) => a + cents(f.money), 0);
    assert.equal(r.totals.byCurrency.EUR.claimable.minor, claimable, 'claimable total equals the sum of claimable D1 findings');
  });
}
// No-finding cases: the rule must stay silent. Derivations:
const NONE = [
  { id: 'D1-N1 a 3.3% rise (3.00 to 3.10) is under max(4%, 0.10) so no step', build: () => [...run1('G', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [1, 300], [1, 300]]), ...run1('G', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 310], [1, 310], [1, 310]])] }, // round 6 (B10): stepPct 5 -> 4, so the old 4% case is a step now; the no-step case moves to 3.3%

  { id: 'D1-N2 two lines at a higher fee is a spike (minimum run 3), not a step', build: () => [...run1('H', ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'], [[1, 300], [1, 300], [1, 300], [1, 300]]), ...run1('H', ['2026-09-10', '2026-09-11'], [[1, 600], [1, 600]]), ...run1('H', ['2026-09-20', '2026-09-21', '2026-09-22'], [[1, 300], [1, 300], [1, 300]])] },
  { id: 'D1-N3 a fee that went DOWN (4.00 to 3.00) is never money', build: () => [...run1('J', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 400], [1, 400], [1, 400]]), ...run1('J', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 300], [1, 300], [1, 300]])] },
];
for (const c of NONE) test('ORACLE ' + c.id, () => { const r = audit([settlement('S-1', '2026-09-01', '2026-09-30', c.build())]); assert.deepEqual(of(r, 'D1').map((f) => [f.sku, f.money]), [], c.id); });

// D6: surcharge recomputed from a seller-entered rate. expected = round(rate x fee basis of the same order item) in whole cents per line; gap = charged - expected; only positive gaps are summed.
test('ORACLE D6 surcharge at 3.5%: per-line cent rounding, only positive gaps counted', () => {
  const mk = (sku, day, basis, charged) => { const b = fee({ day, sku, q: 1, totalCents: -basis }); return [b, { ...fee({ day, sku, q: 1, totalCents: -charged, desc: 'FuelAndLogisticsSurcharge', order: b.order }), item: b.item }]; };
  // basis 6.20 -> 0.217 -> 0.22; charged 0.30; gap 0.08
  // basis 10.00 -> 0.35; charged 0.35; gap 0
  // basis 20.00 -> 0.70; charged 0.90; gap 0.20
  // basis 10.00 -> 0.35; charged 0.30; gap -0.05 (undercharge, not counted)
  // money = 0.08 + 0.20 = 0.28
  const lines = [...mk('K', '2026-09-05', 620, 30), ...mk('K', '2026-09-06', 1000, 35), ...mk('K', '2026-09-07', 2000, 90), ...mk('K', '2026-09-08', 1000, 30)];
  const r = audit([settlement('S-1', '2026-09-01', '2026-09-30', lines)], { surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'oracle test input' } });
  const d6 = of(r, 'D6'); assert.equal(d6.length, 1, 'one D6 finding for the SKU');
  assert.equal(d6[0].money, null, 'estimate_only carries no money field');
  assert.equal(cents(d6[0].extraMoney), 28, 'D6 amount (extraMoney) in cents');
  assert.notEqual(d6[0].claimState, 'claimable', 'a seller-entered rate is never claimable (ruling: blanket estimate_only)');
  assert.equal(r.totals.byCurrency.EUR.claimable.minor ?? 0, 0, 'no claimable money from a typed-in rate');
});
test('ORACLE D6 charges dated before the start date are not recomputed', () => {
  const mk = (day, basis, charged) => { const b = fee({ day, sku: 'K', q: 1, totalCents: -basis }); return [b, { ...fee({ day, sku: 'K', q: 1, totalCents: -charged, desc: 'FuelAndLogisticsSurcharge', order: b.order }), item: b.item }]; };
  const lines = [...mk('2026-08-20', 2000, 500), ...mk('2026-09-07', 2000, 90)]; // only the second counts: 0.90 - 0.70 = 0.20
  const r = audit([settlement('S-1', '2026-08-15', '2026-09-30', lines)], { surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'oracle test input' } });
  assert.equal(cents(of(r, 'D6')[0].extraMoney), 20);
});

// D1 text must agree with D1 money. Oracle: the sentence "N was deducted (before deduction: G)" has to be arithmetic the reader can redo: G - N = the money shown.
// Case D1-4: gross 8.00, money 4.00, reversal 7.00 on a line whose excess is only 4.00. The product prints "7.00 EUR was deducted (before deduction: 8.00 EUR)", and 8.00 - 7.00 = 1.00, not 4.00.
// The money (4.00) is right; the sentence is not. Open finding O-1, owner D (report text) / A (field reversalNetted holds the 4.00 that was actually taken off).
// O-1 fixed by engine A (4f961a9): the sentence now names the amount actually deducted. The regex follows the new wording; the property (gross minus stated deduction equals the money shown) is unchanged. todo flag removed by the integrator, as QA asked.
test('ORACLE O-1 the reversal sentence states the amount that was actually taken off the gross, so gross minus it equals the money shown', () => {
  const l = run1('D', ['2026-09-10', '2026-09-11', '2026-09-12'], [[2, 500], [1, 500], [1, 500]]);
  const r = audit([settlement('S-1', '2026-09-01', '2026-09-30', [...run1('D', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [1, 300], [1, 300]]), ...l, reversal(l[0], 700)])]);
  const f = of(r, 'D1')[0]; const m = /; (\d+\.\d\d) EUR (?:was|were) deducted from the excess \(before deduction: (\d+\.\d\d)/.exec(f.formula);
  assert.ok(m, 'the sentence must exist: ' + f.formula);
  const stated = Number(m[1]), gross = Number(m[2]);
  assert.equal(Math.round((gross - stated) * 100), cents(f.money), `gross ${gross} minus deducted ${stated} must equal money ${f.money}`);
});

// D4: charged level vs the Fee Preview expected fee per unit. Estimate only. 6 lines q 2,3,1,1,1,1 at 3.00 charged (9 units; the rule needs at least 6 lines); preview expects 2.50. Difference 0.50 = 20% (> 5% and > 0.10). 9 x 0.50 = 4.50.
const PREVIEW_HEAD = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-referral-fee-per-unit', 'product-size-weight-band', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
const preview = (sku, expected) => [PREVIEW_HEAD.join('\t'), [sku, 'X' + sku, 'B' + sku, 'Amazon.es', '20.00', '24', '16', '6', 'centimeters', '0.40', 'kilograms', 'EUR', '3.00', 'BAND', expected, 'N'].join('\t')].join('\n') + '\n';
test('ORACLE D4 charged 3.00 vs preview 2.50 on 9 units is 4.50, estimate only, never in the claimable total', () => {
  const lines = run1('P', ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'], [[2, 300], [3, 300], [1, 300], [1, 300], [1, 300], [1, 300]]);
  const r = audit([settlement('S-1', '2026-09-01', '2026-09-30', lines)], { feePreview: preview('P', '2.50') });
  const d4 = of(r, 'D4'); assert.equal(d4.length, 1, 'one D4 finding');
  assert.equal(cents(d4[0].extraMoney ?? d4[0].money), 450, 'D4 amount in cents');
  assert.notEqual(d4[0].claimState, 'claimable'); assert.equal(r.totals.byCurrency.EUR.claimable.minor ?? 0, 0);
});
// Reconciliation: a settlement whose stated total is not the sum of its lines is not reliable; its money is never claimable (docs/SPEC-ADJUSTMENTS.md round 2).
test('ORACLE a settlement that does not add up to its stated total yields no claimable money', () => {
  const lines = [...run1('A', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [2, 300], [1, 300]]), ...run1('A', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 400], [2, 400], [3, 400]])];
  const good = settlement('S-1', '2026-09-01', '2026-09-30', lines);
  const rows = good.split('\n'); const h = rows[1].split('\t'); h[4] = '-1.00'; rows[1] = h.join('\t'); // stated total no longer matches the lines
  const t0 = audit([good]).totals.byCurrency.EUR; assert.ok((t0.claimable.minor ?? 0) + (t0.needsReview.minor ?? 0) > 0, 'control: the same lines with the right total do give money (in needs review: this store has no verified route)');
  const r = audit([rows.join('\n')]);
  assert.equal((r.totals.byCurrency.EUR?.claimable?.minor ?? 0) + (r.totals.byCurrency.EUR?.needsReview?.minor ?? 0), 0, 'no claimable or review money from a file that does not reconcile');
  for (const f of r.findings) assert.notEqual(f.claimState, 'claimable', f.id);
});

// O-2 carried currency, end to end (W1 currency carry, feat/sfa-v2-real-files 396bd5d; Main's decision: carried-currency findings are needs_review with an assumption line).
// Oracle: same D1 lines as D1-1 (money 6.00) but every detail row has a BLANK currency and only the settlement summary row says EUR.
// Expected: the money is still 6.00 EUR, but the finding is not claimable (needs_review) and says the currency was assumed; the claimable total is 0.
// Waits on two things not on this branch: the carry itself (formats agent) and the needs_review change. Until then it is a named deferral, owner formats agent.
test('ORACLE O-2 money on rows whose currency was carried from the settlement is needs_review, 6.00 EUR, with an assumption line', () => {
  const lines = [...run1('A', ['2026-09-01', '2026-09-02', '2026-09-03'], [[1, 300], [2, 300], [1, 300]]), ...run1('A', ['2026-09-10', '2026-09-11', '2026-09-12'], [[1, 400], [2, 400], [3, 400]])];
  const rows = settlement('S-1', '2026-09-01', '2026-09-30', lines).split('\n').map((l, i) => { if (i < 2 || !l) return l; const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const r = audit([rows.join('\n')]); const f = of(r, 'D1');
  assert.equal(f.length, 1, 'with the carry, the blank-currency rows produce the D1 finding (control: without the carry it would be held)');
  assert.equal(cents(f[0].money), 600); assert.equal(f[0].currency, 'EUR');
  assert.equal(f[0].claimState, 'needs_review'); assert.equal(r.totals.byCurrency.EUR.claimable.minor ?? 0, 0);
  assert.match(JSON.stringify(f[0].assumptions), /currency/i, 'an assumption line says the currency was taken from the settlement');
});
