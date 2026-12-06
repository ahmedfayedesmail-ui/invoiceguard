// Golden cases with EXPECTED FIGURES WORKED OUT BY HAND (arithmetic in each comment), never read back from the engine.
// Cases G1-G7 come from the peer's list (re-derived here, not copied: every sum below is redone); G8 is ours. Two currencies or more in every case.
// Claimable cell = ready + held + no route + past window (totals.js addClaimable, fee-types.js CLAIM_SIDES). Review and estimate are separate numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';
import { feeTypeBreakdown } from '../../src/report/fee-types.js';

const F = (id, feeLine, currency, claimState, filingState, fig) => ({ id, feeLine, currency, claimState, filingState, refs: [{ file: 0, line: 2 }], ...fig });
const R = (id, feeLine, c, m) => F(id, feeLine, c, 'claimable', 'ready', { money: m });
const v = (x) => (x == null || x.unsafe ? null : x.minor);
const cell = (t) => ({ claimable: v(t.claimable), ready: v(t.filing.ready), held: v(t.filing.held), noRoute: v(t.filing.noRoute), pastWindow: v(t.filing.pastWindow), review: v(t.needsReview), estimate: v(t.estimate) });
const Z = { held: 0, noRoute: 0, pastWindow: 0, review: 0, estimate: 0 };
const ft = (b, cur) => ({ ready: b.totalsByCurrency[cur].claimable, held: b.totalsByCurrency[cur].claimableHeld, noRoute: b.totalsByCurrency[cur].claimableNoRoute, pastWindow: b.totalsByCurrency[cur].claimablePastWindow, review: b.totalsByCurrency[cur].review, estimate: b.totalsByCurrency[cur].estimate });
const check = (findings, want, refused = 0) => {
  const d = deriveTotals({ findings }); const b = feeTypeBreakdown({ findings, totals: resolveTotals({ findings }) });
  assert.deepEqual(Object.keys(d.byCurrency).sort(), Object.keys(want).sort(), 'currencies');
  for (const [cur, w] of Object.entries(want)) assert.deepEqual(cell(d.byCurrency[cur]), w, cur);
  assert.equal(d.excluded.filter((x) => x.refused).length, refused, 'refused count in totals'); assert.equal(b.refused.length, refused, 'refused count in breakdown');
  return { d, b };
};

test('GH-1 (G1) EUR 12.34+7.66=20.00, +0.07=20.07 -> 2007; GBP 3.10+0.05=3.15 -> 315', () => {
  const { b } = check([R('a', 'FBA', 'EUR', 12.34), R('b', 'FBA', 'EUR', 7.66), R('c', 'Storage', 'EUR', 0.07), R('d', 'FBA', 'GBP', 3.10), R('e', 'Storage', 'GBP', 0.05)],
    { EUR: { claimable: 2007, ready: 2007, ...Z }, GBP: { claimable: 315, ready: 315, ...Z } });
  assert.equal(b.checks.reportTotalsAgree, true);
});
test('GH-2 (G2) EUR ready 10.00, held 4.50, no route 2.25, past window 1.00: claimable 17.75 -> 1775 of which ready 1000; GBP ready 5.55 -> 555', () => {
  check([F('a', 'FBA', 'EUR', 'claimable', 'ready', { money: 10 }), F('b', 'FBA', 'EUR', 'claimable', 'held', { money: 4.5 }), F('c', 'Storage', 'EUR', 'claimable', 'no_route_stated', { money: 2.25 }), F('d', 'Storage', 'EUR', 'claimable', 'past_window', { money: 1 }), R('e', 'FBA', 'GBP', 5.55)],
    { EUR: { claimable: 1775, ready: 1000, held: 450, noRoute: 225, pastWindow: 100, review: 0, estimate: 0 }, GBP: { claimable: 555, ready: 555, ...Z } });
});
test('GH-3 (G3) EUR claimable 8.00 -> 800; review (extraMoney-only 3.00 + money 2.00) = 5.00 -> 500; estimate 6.00 -> 600; the 19.00 sum is nowhere; GBP review 0.99 -> 99, claimable 0', () => {
  const { d } = check([R('a', 'FBA', 'EUR', 8), F('b', 'Storage', 'EUR', 'needs_review', null, { extraMoney: 3 }), F('c', 'Storage', 'EUR', 'needs_review', null, { money: 2 }), F('d', 'Removal', 'EUR', 'estimate_only', null, { extraMoney: 6 }), F('e', 'Storage', 'GBP', 'needs_review', null, { extraMoney: 0.99 })],
    { EUR: { claimable: 800, ready: 800, held: 0, noRoute: 0, pastWindow: 0, review: 500, estimate: 600 }, GBP: { claimable: 0, ready: 0, held: 0, noRoute: 0, pastWindow: 0, review: 99, estimate: 0 } });
  assert.ok(!JSON.stringify(d.byCurrency).includes('1900'));
});
test('GH-4 (G4) JPY 1500+250=1750 (0 decimals); KWD 1.234+0.766=2.000 -> 2000 (3 decimals); EUR 0.01x3=0.03 -> 3', () => {
  check([R('a', 'FBA', 'JPY', 1500), R('b', 'Storage', 'JPY', 250), R('c', 'FBA', 'KWD', 1.234), R('d', 'Storage', 'KWD', 0.766), R('e', 'Storage', 'EUR', 0.01), R('f', 'Storage', 'EUR', 0.01), R('g', 'Storage', 'EUR', 0.01)],
    { JPY: { claimable: 1750, ready: 1750, ...Z }, KWD: { claimable: 2000, ready: 2000, ...Z }, EUR: { claimable: 3, ready: 3, ...Z } });
});
test('GH-5 (G5) refused figures are counted nowhere and never as 0; with the 10:57 PM ruling the EUR claimable total is UNAVAILABLE, never the exact 9.99 alone; heldNoCurrency is 2 (r4, n1) not 6', () => {
  // ok 9.99 -> 999 would be the total if nothing were refused. Refused (5): r1 money 5 + extraMoney 6; r2 '5' string; r3 NaN; r4 currency EURO; r5 1.005 (3 decimals).
  // n1 has money 4 and no currency: listed, in no total, not "refused". heldNoCurrency = r4 (unreadable currency) + n1 (missing currency) = 2; r1, r2, r3, r5 have a readable EUR.
  const fs = [R('ok', 'FBA', 'EUR', 9.99), F('r1', 'FBA', 'EUR', 'claimable', 'ready', { money: 5, extraMoney: 6 }), F('r2', 'FBA', 'EUR', 'claimable', 'ready', { money: '5' }), F('r3', 'FBA', 'EUR', 'claimable', 'ready', { money: NaN }),
    F('r4', 'FBA', 'EURO', 'claimable', 'ready', { money: 3 }), F('r5', 'FBA', 'EUR', 'claimable', 'ready', { money: 1.005 }), F('n1', 'FBA', undefined, 'claimable', 'ready', { money: 4 })];
  const { d, b } = check(fs, { EUR: { claimable: null, ready: null, ...Z } }, 5);
  assert.notEqual(v(d.byCurrency.EUR.claimable), 999); assert.equal(b.checks.reportTotalsAgree, false);
  assert.equal(resolveTotals({ findings: fs }).heldNoCurrency.count, 2);
  // The breakdown's own kind totals follow the same rule (ruling, 11:20 PM): a refused EUR figure keeps EUR's ready total out of the sum, so the
  // report's total and the breakdown never say two different things about the same money. The other kinds in EUR were not refused, so they stay 0.
  assert.deepEqual(ft(b, 'EUR'), { ready: null, ...Z });
});
test('GH-9 (G5b) one refused EUR line next to a valid GBP 2.00: EUR ready and claimable unavailable, GBP 200 untouched, refused 1', () => {
  // EUR: 9.99 readable (999) but a refused EUR figure sits beside it, so EUR ready is unavailable, never 999. GBP 2.00 -> 200, untouched.
  const fs = [R('ok', 'FBA', 'EUR', 9.99), F('r1', 'FBA', 'EUR', 'claimable', 'ready', { money: 5, extraMoney: 6 }), R('g', 'Storage', 'GBP', 2)];
  const { b } = check(fs, { EUR: { claimable: null, ready: null, ...Z }, GBP: { claimable: 200, ready: 200, ...Z } }, 1);
  assert.deepEqual(ft(b, 'EUR'), { ready: null, ...Z });
  assert.deepEqual(ft(b, 'GBP'), { ready: 200, ...Z });
  assert.equal(b.checks.reportTotalsAgree, false);
});
test('GH-6 (G6/G6b) EUR 90071992547409.9 = 9007199254740990 minor, +1 = 9007199254740991 (MAX_SAFE) exact; one more minor = ...992 is unavailable, not rounded, not 0; GBP 1.00 -> 100 untouched', () => {
  const big = R('a', 'FBA', 'EUR', 90071992547409.9);
  check([big, R('b', 'Storage', 'EUR', 0.01), R('c', 'FBA', 'GBP', 1)], { EUR: { claimable: 9007199254740991, ready: 9007199254740991, ...Z }, GBP: { claimable: 100, ready: 100, ...Z } });
  const { b } = check([big, R('b', 'Storage', 'EUR', 0.01), R('c', 'Storage', 'EUR', 0.01), R('d', 'FBA', 'GBP', 1)], { EUR: { claimable: null, ready: null, ...Z }, GBP: { claimable: 100, ready: 100, ...Z } });
  assert.equal(b.checks.reportTotalsAgree, false);
});
test('GH-7 (G7) a credit is a negative amount: EUR 10.00 + (-2.50) = 7.50 -> 750; GBP -0.40 -> -40', () => {
  check([R('a', 'FBA', 'EUR', 10), R('b', 'FBA', 'EUR', -2.5), R('c', 'Storage', 'GBP', -0.4)], { EUR: { claimable: 750, ready: 750, ...Z }, GBP: { claimable: -40, ready: -40, ...Z } });
});
test('GH-8 a held finding (unreliable file, 50.00 EUR) next to claimable 8.00 EUR and 3.50 GBP never enters a total: EUR 800, GBP 350, review 0, estimate 0', () => {
  const { d } = check([R('a', 'FBA', 'EUR', 8), F('h', 'FBA', 'EUR', 'unreliable_file', null, { money: 50 }), R('c', 'FBA', 'GBP', 3.5), F('u', 'Storage', 'GBP', 'unverified_file', null, { money: 20 })],
    { EUR: { claimable: 800, ready: 800, ...Z }, GBP: { claimable: 350, ready: 350, ...Z } });
  assert.deepEqual(d.excluded.map((e) => [e.id, e.minor]).sort(), [['h', 5000], ['u', 2000]]);
});
test('RA-1 (ruling 10:57 PM) totals and breakdown BOTH unavailable for the review figure: reportTotalsAgree is false, not true and not null, even though the claimable figures tie', () => {
  // review: 90071992547409.9 (9007199254740990 minor) + 0.02 (2 minor) = ...992 is outside the safe range on both sides, so both cells are unavailable.
  const fs = [R('a', 'FBA', 'EUR', 5), F('r1', 'FBA', 'EUR', 'needs_review', null, { money: 90071992547409.9 }), F('r2', 'FBA', 'EUR', 'needs_review', null, { money: 0.02 })];
  const t = resolveTotals({ findings: fs }); const b = feeTypeBreakdown({ findings: fs, totals: t });
  assert.equal(t.byCurrency.EUR.needsReview.unsafe, true); assert.equal(b.totalsByCurrency.EUR.review, null); assert.equal(v(t.byCurrency.EUR.claimable), 500);
  assert.equal(b.checks.reportTotalsAgree, false);
});
