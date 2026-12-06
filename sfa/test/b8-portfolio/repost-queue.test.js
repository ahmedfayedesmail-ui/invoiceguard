// W1: cross-period repost wiring into the office layer and the portfolio queue. SYNTHETIC data only. Red-first.
// The check itself (src/office/repost.js) is untouched; these tests pin the WIRING: per client-market grouping,
// estimate-only possible-duplicate items, exact BigInt per-currency sums, and the proof that no claimable,
// needs-review, estimate or confirmed total changes when reposts are present.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { repostScan, REPOST_NOTE } from '../../src/office/repost-scan.js';
import { mkFinding, mkReport, deepFreeze } from '../office/helpers.js';

const line = (ln, day, over = {}) => ({
  file: 0, line: ln, day, type: 'Order', orderId: 'O-1', orderItemCode: 'I-1',
  shipmentId: 'SH-1', sku: 'S1', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee',
  amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'Amazon.es', ...over,
});
const period = (periodId, rows, over = {}) => ({ periodId, label: periodId, order: Number(periodId.slice(-1)), runId: 'run-' + periodId, ruleVersion: 'rv1', snapshot: 'full', report: mkReport([]), rows, ...over });

test('W1-1: the same order line in two periods of one client-market is one estimate-only possible duplicate', () => {
  const c = { clientId: 'C-1', label: 'Acme (synthetic)', market: 'Amazon.es', periods: [period('2026-01', [line(10, '2026-01-05')]), period('2026-02', [line(7, '2026-03-02')])] };
  const r = repostScan([c]);
  assert.equal(r.items.length, 1);
  const g = r.items[0];
  assert.equal(g.kind, 'repost');
  assert.equal(g.label, 'possible_duplicate');
  assert.equal(g.state, 'estimate_only', 'never confirmed money');
  assert.equal(g.clientId, 'C-1');
  assert.equal(g.currency, 'EUR');
  assert.equal(typeof g.excessMinor, 'bigint');
  assert.equal(g.excessMinor, 395n, 'one repeat of a 3.95 EUR charge');
  assert.deepEqual(g.periods, ['2026-01', '2026-02']);
  assert.equal(g.occurrences.length, 2);
  assert.ok(!('money' in g), 'no confirmed-money field');
  assert.equal(r.totalsByCurrency.EUR.possibleExcessMinor, 395n);
  assert.equal(r.totalsByCurrency.EUR.groups, 1);
  assert.ok(typeof REPOST_NOTE === 'string' && REPOST_NOTE.length > 0);
});

test('W1-2: grouping is per client-market: one client, two markets, each with its own re-post', () => {
  const es = [period('2026-01', [line(10, '2026-01-05')]), period('2026-02', [line(7, '2026-03-02')])];
  const ukLine = (ln, day) => line(ln, day, { currency: 'GBP', marketplace: 'Amazon.co.uk', amount: -2.5 });
  const uk = [period('2026-01', [ukLine(10, '2026-01-05')], { market: 'Amazon.co.uk' }), period('2026-02', [ukLine(8, '2026-03-02')], { market: 'Amazon.co.uk' })];
  const c = { clientId: 'C-1', market: 'Amazon.es', periods: [...es, ...uk] };
  const r = repostScan([c]);
  assert.equal(r.items.length, 2, 'one item per client-market, periods never mixed across markets');
  assert.equal(r.items.filter((g) => g.market === 'Amazon.es').length, 1);
  assert.equal(r.items.filter((g) => g.market === 'Amazon.co.uk').length, 1);
  assert.equal(r.totalsByCurrency.EUR.possibleExcessMinor, 395n);
  assert.equal(r.totalsByCurrency.GBP.possibleExcessMinor, 250n);
});

test('W1-3: sums stay exact past 2^53 minor units (BigInt, per currency)', () => {
  const big = 9007199254740991; // Number.MAX_SAFE_INTEGER minor units in one line
  const l = (ln, day) => line(ln, day, { amount: big / 100 });
  const c = { clientId: 'C-1', market: 'Amazon.es', periods: [period('2026-01', [l(10, '2026-01-05')]), period('2026-02', [l(7, '2026-02-02')]), period('2026-03', [l(8, '2026-03-02')])] };
  const r = repostScan([c]);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].excessMinor, 2n * 9007199254740991n, 'two repeats, exact');
  assert.equal(r.totalsByCurrency.EUR.possibleExcessMinor, 18014398509481982n, 'past 2^53 with no rounding');
  assert.ok(!Number.isSafeInteger(Number(r.totalsByCurrency.EUR.possibleExcessMinor)), 'a Number sum could not hold this');
});

test('W1-4 null data: no periods, no rows, no clients: zero groups, everything counted, nothing thrown', () => {
  const empty = repostScan([]);
  assert.deepEqual(empty.items, []);
  assert.deepEqual(empty.totalsByCurrency, {});
  const c = { clientId: 'C-1', market: 'Amazon.es', periods: [period('2026-01', []), { periodId: '2026-02', snapshot: 'pruned', report: null }] };
  const r = repostScan([c]);
  assert.equal(r.items.length, 0);
  assert.equal(r.periodsWithoutRows, 1, 'a period without parsed rows is counted, not silently skipped');
});

test('W1-5: rows without an order id and unusable rows are counted through, not dropped silently', () => {
  const noOrder = (ln, day) => line(ln, day, { orderId: '', orderItemCode: '', shipmentId: '', amountType: 'Other', desc: 'Storage Fee', amount: -12.5, qty: null });
  const bad = (ln, day) => line(ln, day, { amount: null });
  const c = { clientId: 'C-1', market: 'Amazon.es', periods: [period('2026-01', [noOrder(10, '2026-01-31'), bad(11, '2026-01-31')]), period('2026-02', [noOrder(8, '2026-02-28'), bad(9, '2026-02-28')])] };
  const r = repostScan([c]);
  assert.equal(r.items.length, 0);
  assert.equal(r.nonOrderRows, 2);
  assert.equal(r.unusableRows, 2);
});

function worldWithRepost() {
  // One claimable finding, one needs-review finding, one ordinary estimate, plus a cross-period re-post
  // in the rows of two periods. The re-post amount (395 minor) must appear NOWHERE but the repost lane.
  const f1 = mkFinding({ id: 'A1', money: 500, claimState: 'claimable' });
  const f2 = mkFinding({ id: 'A2', money: 7400, claimState: 'needs_review', reasons: [{ code: 'X', text: 'One condition needs a person.' }] });
  const f3 = mkFinding({ id: 'A3', money: null, extraMoney: 900, claimState: 'estimate_only', rule: 'D9' });
  const periods = [
    period('2026-01', [line(10, '2026-01-05')], { report: mkReport([f1]) }),
    period('2026-02', [line(7, '2026-03-02')], { report: mkReport([f2, f3]) }),
  ];
  return { clients: deepFreeze([{ clientId: 'C-014', label: 'Acme (synthetic)', market: 'Amazon.es', periods }]) };
}

test('W1-6: the queue lists reposts in their own estimate-only lane, never in ranked or estimates', () => {
  const q = buildPortfolioQueue({ clients: worldWithRepost().clients, decisions: {} }, { currency: 'EUR' });
  assert.equal(q.reposts.length, 1);
  assert.equal(q.reposts[0].state, 'estimate_only');
  assert.equal(q.reposts[0].label, 'possible_duplicate');
  assert.ok(q.ranked.every((r) => r.kind === 'finding'));
  assert.ok(q.estimates.every((r) => r.kind === 'finding'));
  assert.equal(q.completeness.reposts, 1, 'reposts are counted in their own completeness bucket');
});

test('W1-7: no total changes when reposts are present', () => {
  const clients = worldWithRepost().clients;
  const withRows = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  const bare = clients.map((c) => ({ ...c, periods: c.periods.map((p) => { const { rows, ...rest } = p; return rest; }) }));
  const without = buildPortfolioQueue({ clients: bare, decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(withRows.totalsByCurrency, without.totalsByCurrency, 'claimable, needs-review and estimate totals unchanged');
  assert.deepEqual(withRows.ranked, without.ranked);
  assert.deepEqual(withRows.estimates, without.estimates);
  assert.deepEqual(withRows.held, without.held);
  assert.equal(withRows.reposts.length, 1);
  assert.equal(without.reposts.length, 0);
  // and the repost figure itself: exact, per currency, in the repost total only
  assert.equal(withRows.repostTotalsByCurrency.EUR.possibleExcessMinor, 395n);
  assert.equal(withRows.totalsByCurrency.EUR.estimate.minor, 90000, 'the D9 estimate total does not absorb the repost');
});

test('W1-8: reposts are filtered to the selected currency; totals keep every currency separately', () => {
  const es = period('2026-01', [line(10, '2026-01-05')]);
  const es2 = period('2026-02', [line(7, '2026-03-02')]);
  const ukLine = (ln, day) => line(ln, day, { currency: 'GBP', marketplace: 'Amazon.co.uk', amount: -2.5, orderId: 'O-9', orderItemCode: 'I-9' });
  const c = { clientId: 'C-1', market: 'Amazon.es', periods: [es, es2, period('2026-03', [ukLine(10, '2026-01-05')], { market: 'Amazon.co.uk' }), period('2026-04', [ukLine(8, '2026-03-02')], { market: 'Amazon.co.uk' })] };
  const q = buildPortfolioQueue({ clients: [c], decisions: {} }, { currency: 'EUR' });
  assert.equal(q.reposts.length, 1);
  assert.equal(q.reposts[0].currency, 'EUR');
  assert.equal(q.repostTotalsByCurrency.EUR.possibleExcessMinor, 395n);
  assert.equal(q.repostTotalsByCurrency.GBP.possibleExcessMinor, 250n, 'per currency, never summed together');
});
