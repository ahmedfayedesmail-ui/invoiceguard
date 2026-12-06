// C8 challenger tests for D5 run-median (RED on d864ff4): false positives and a silent miss. Synthetic data only.
// No threshold is changed by these tests; they state what the product guarantee should be.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runD5 } from '../../src/engine/rules/d5-referral-rate.js';
import { DEFAULTS } from '../../src/engine/shared.js';

const day = (n) => '2026-10-' + String(n).padStart(2, '0');
let seq = 0;
function mk(dayN, price, comm) {
  seq++;
  const base = { sku: 'S1', orderId: 'O' + seq, orderItemCode: 'C' + seq, currency: 'EUR', marketplace: 'm', t: dayN * 100, day: day(dayN), qty: 1, type: 'Order', file: 'f1' };
  return [{ ...base, cls: 'item_price', desc: 'Principal', amount: price }, { ...base, cls: 'referral_fee', desc: 'Commission', amount: -comm }];
}
const lines = (rows) => rows.flatMap(([p, c], i) => mk(i + 1, p, c));
const run = (all) => runD5({ p: { ...DEFAULTS }, all });
const ids = (r) => JSON.stringify({ f: r.findings.map((x) => x.id + ' ' + x.baselineRatePct + '->' + x.newRatePct + ' ' + x.money), u: r.unchecked.length });

test('C8-FP1: constant 15% rate on cheap lines (1-3 EUR, cents rounded) must not flag (measured 38/300 seeds at 1-3 EUR, 8% and 15%; 5/300 at 2-5 EUR)', () => {
  const rows = [[1.47, 0.22], [1.74, 0.26], [2.01, 0.3], [2.41, 0.36], [1.1, 0.17], [1.74, 0.26], [2.55, 0.38], [2.11, 0.32], [1.03, 0.15], [2.28, 0.34], [1.5, 0.22], [1.84, 0.28], [2.18, 0.33], [2.67, 0.4]];
  const r = run(lines(rows));
  assert.equal(r.findings.length, 0, ids(r));
});
test('C8-FP3: an exact 0.40pt drift at price 10.00 must not flag (measured: flags, money 0.24)', () => {
  const r = run(lines([[10, 1.5], [10, 1.5], [10, 1.5], [10, 1.5], [10, 1.54], [10, 1.54], [10, 1.54], [10, 1.54], [10, 1.54], [10, 1.54]]));
  assert.equal(r.findings.length, 0, ids(r));
});
test('C8-FP4: noisy rate (+-0.3pt around 15%, prices 20-100, cents rounded) must not flag (measured 1/300 seeds; this is seed 75, finding 2.62 EUR)', () => {
  const rows = [[41.55, 6.13], [76.36, 11.61], [76.01, 11.6], [53.03, 7.93], [40.58, 6.09], [85.37, 12.87], [69.91, 10.59], [71.43, 10.76], [90.32, 13.61], [24.98, 3.81], [96.67, 14.76], [23.23, 3.47], [28.69, 4.26], [62.05, 9.34], [28.04, 4.16], [90.16, 13.45], [37.26, 5.59], [33.23, 5.08], [41.99, 6.39], [39.44, 5.84]];
  const r = run(lines(rows));
  assert.equal(r.findings.length, 0, ids(r));
});
test('C8-MISS1: a real 0.5pt step is not lost because the first line of the baseline is a cent-rounded cheap line (level pinned to one row)', () => {
  // first line 2.10 EUR / 0.33 = 15.71%; three 15.00% lines; then four 16.00% lines. Measured: no finding AND no unchecked note.
  const r = run(lines([[2.1, 0.33], [50, 7.5], [50, 7.5], [50, 7.5], [50, 8], [50, 8], [50, 8], [50, 8]]));
  assert.ok(r.findings.length === 1 || r.unchecked.length >= 1, 'silent miss: ' + ids(r));
  if (r.findings.length === 1) { assert.equal(r.findings[0].baselineRatePct, 15); assert.equal(r.findings[0].money, 2.0); }
});
