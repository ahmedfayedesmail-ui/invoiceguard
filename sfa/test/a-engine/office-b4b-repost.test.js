// B4b: cross-period duplicate re-post detection. SYNTHETIC data only. Red-first.
// The per-period audit's identical-lines check (D8) never looks across periods: a settlement line re-posted in a
// later settlement is invisible to it (oracle: 5/5 missed). src/office/repost.js closes that gap at the office
// layer: labelled possible duplicate, exact rows in both periods, no money claimed as confirmed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crossPeriodReposts } from '../../src/office/repost.js';

const line = (periodFile, ln, day, over = {}) => ({
  file: periodFile, line: ln, day, type: 'Order', orderId: 'O-1', orderItemCode: 'I-1',
  shipmentId: 'SH-1', sku: 'S1', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee',
  amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'm', ...over,
});
const period = (periodId, rows, order = 0) => ({ periodId, order, rows, fileSha256: 'sha-' + periodId });

test('B4b-1: the same line in two periods is one labelled possible duplicate with the exact rows in both periods', () => {
  const A = period('A', [line(0, 10, '2026-01-05'), line(0, 11, '2026-01-06', { orderId: 'O-2', orderItemCode: 'I-2' })]);
  const C = period('C', [line(0, 7, '2026-03-02')]);
  const r = crossPeriodReposts([A, C]);
  assert.equal(r.groups.length, 1);
  const g = r.groups[0];
  assert.equal(g.label, 'possible_duplicate');
  assert.equal(g.class, 'estimate_only', 'never confirmed money');
  assert.deepEqual(g.periods, ['A', 'C']);
  assert.equal(g.occurrences.length, 2);
  assert.ok(g.occurrences.some((o) => o.periodId === 'A' && o.file === 0 && o.line === 10 && o.day === '2026-01-05' && o.fileSha256 === 'sha-A'));
  assert.ok(g.occurrences.some((o) => o.periodId === 'C' && o.file === 0 && o.line === 7 && o.day === '2026-03-02' && o.fileSha256 === 'sha-C'));
  assert.equal(g.amountMinor, -395);
  assert.equal(g.possibleExcessMinor, 395, 'one repeat of a 3.95 EUR charge');
  assert.equal(g.sameDay, false);
  assert.ok(!('money' in g), 'no confirmed-money field');
});

test('B4b-2 differential: two identical lines inside ONE period are the per-period audit\'s job (D8), not this check', () => {
  const A = period('A', [line(0, 10, '2026-01-05'), line(0, 11, '2026-01-05')]);
  assert.equal(crossPeriodReposts([A]).groups.length, 0);
});

test('B4b-3: same values on a different order line are not a re-post', () => {
  const A = period('A', [line(0, 10, '2026-01-05')]);
  const C = period('C', [line(0, 7, '2026-03-02', { orderId: 'O-9', orderItemCode: 'I-9' })]);
  assert.equal(crossPeriodReposts([A, C]).groups.length, 0);
});

test('B4b-4: rows without an order id are never re-posts, and are counted, not silently dropped', () => {
  const row = (ln, day) => line(0, ln, day, { orderId: '', orderItemCode: '', shipmentId: '', sku: '', amountType: 'Other', desc: 'Storage Fee', amount: -12.5, qty: null });
  const A = period('A', [row(10, '2026-01-31')]);
  const B = period('B', [row(8, '2026-02-28')]);
  const r = crossPeriodReposts([A, B]);
  assert.equal(r.groups.length, 0, 'a monthly storage fee of the same amount is a normal repeating line');
  assert.equal(r.nonOrderRows, 2);
});

test('B4b-5: currencies are never merged and never summed', () => {
  const A = period('A', [line(0, 10, '2026-01-05'), line(0, 11, '2026-01-05', { orderId: 'O-2', orderItemCode: 'I-2', currency: 'GBP' })]);
  const C = period('C', [line(0, 7, '2026-03-02'), line(0, 8, '2026-03-02', { orderId: 'O-2', orderItemCode: 'I-2', currency: 'GBP' })]);
  const r = crossPeriodReposts([A, C]);
  assert.equal(r.groups.length, 2);
  assert.equal(r.totalsByCurrency.EUR.possibleExcessMinor, 395);
  assert.equal(r.totalsByCurrency.GBP.possibleExcessMinor, 395);
  assert.equal(Object.keys(r.totalsByCurrency).length, 2, 'two lanes, never one sum');
});

test('B4b-6: an identical posting day across periods is the stronger signal and says so', () => {
  const A = period('A', [line(0, 10, '2026-01-05')]);
  const C = period('C', [line(0, 7, '2026-01-05')]);
  const g = crossPeriodReposts([A, C]).groups[0];
  assert.equal(g.sameDay, true);
  assert.match(g.text, /posting day/);
});

test('B4b-7: rows missing amount or currency are counted unusable, never flagged', () => {
  const A = period('A', [line(0, 10, '2026-01-05', { amount: null }), line(0, 12, '2026-01-05', { currency: null })]);
  const C = period('C', [line(0, 7, '2026-03-02', { amount: null }), line(0, 9, '2026-03-02', { currency: null })]);
  const r = crossPeriodReposts([A, C]);
  assert.equal(r.groups.length, 0);
  assert.equal(r.unusableRows, 4);
});

test('B4b-8: a line in three periods is one group; the possible excess counts every repeat after the first period', () => {
  const A = period('A', [line(0, 10, '2026-01-05')]);
  const B = period('B', [line(0, 6, '2026-02-03')]);
  const C = period('C', [line(0, 7, '2026-03-02')]);
  const r = crossPeriodReposts([A, B, C]);
  assert.equal(r.groups.length, 1);
  assert.deepEqual(r.groups[0].periods, ['A', 'B', 'C']);
  assert.equal(r.groups[0].possibleExcessMinor, 790);
});

test('B4b-9: no verdict wording in any output text', () => {
  const A = period('A', [line(0, 10, '2026-01-05')]);
  const C = period('C', [line(0, 7, '2026-03-02')]);
  const r = crossPeriodReposts([A, C]);
  const all = r.groups.map((g) => g.text + ' ' + g.basis).join(' ') + ' ' + r.note;
  assert.match(all, /not a confirmed duplicate/);
  const stripped = all.replace(/not a confirmed duplicate/g, '');
  assert.ok(!/overcharg|fraud|stolen|Amazon owes|proven|confirmed/i.test(stripped), 'observations, never verdicts');
});
