// D5 segment boundary: a new rate level must start at its FIRST row, even when a cent-rounded
// neighbour breaks the minRun look-ahead at the boundary row. Round 6: with refStepPts 0.5 a
// 0.5pt step on cent-rounded lines pinned firstDay late and dropped the boundary rows' money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runD5 } from '../../src/engine/rules/d5-referral-rate.js';
import { DEFAULTS } from '../../src/engine/shared.js';

const day = (n) => '2026-10-' + String(n).padStart(2, '0');
function mk(dayN, order, price, comm) {
  const base = { sku: 'S1', orderId: 'O' + order, orderItemCode: 'C' + order, currency: 'EUR', marketplace: 'm', t: dayN * 100, day: day(dayN), qty: 1, type: 'Order', file: 'f1' };
  return [
    { ...base, cls: 'item_price', desc: 'Principal', amount: price },
    { ...base, cls: 'referral_fee', desc: 'Commission', amount: -comm },
  ];
}
test('D5: boundary row joins the new segment when a rounded row breaks the look-ahead', () => {
  // 4 lines at 8.00%, then 8.50%, a cent-rounded 8.08%, then three more at 8.50% (price 100, comm in EUR).
  const all = [
    ...mk(1, 1, 100, 8), ...mk(2, 2, 100, 8), ...mk(3, 3, 100, 8), ...mk(4, 4, 100, 8),
    ...mk(5, 5, 100, 8.5), ...mk(6, 6, 100, 8.08), ...mk(7, 7, 100, 8.5), ...mk(8, 8, 100, 8.5), ...mk(9, 9, 100, 8.5),
  ];
  const r = runD5({ p: { ...DEFAULTS }, all });
  assert.equal(r.findings.length, 1, JSON.stringify({ f: r.findings.map((x) => x.id), u: r.unchecked }));
  const f = r.findings[0];
  assert.equal(f.firstDay, day(5), 'firstDay must be the first 8.5% line, not the first stable one');
  // excess over the 8% baseline: the four clean 8.5% lines pay 0.50 each = 2.00; the rounded 8.08 line is an outlier, never counted.
  assert.equal(f.money, 2.0);
});
test('D5: cent-rounded boundary rows (realized 0.49pt) join the segment confirmed by their level', () => {
  // nominal +0.5pt step on a 15% base; rounding realizes 15.49 on the boundary lines, 15.5 later.
  const all = [
    ...mk(1, 11, 100, 15), ...mk(2, 12, 100, 15), ...mk(3, 13, 100, 15), ...mk(4, 14, 100, 15),
    ...mk(5, 15, 100, 15.49), ...mk(6, 16, 100, 15.49), ...mk(7, 17, 100, 15.5), ...mk(8, 18, 100, 15.5), ...mk(9, 19, 100, 15.5),
  ];
  const r = runD5({ p: { ...DEFAULTS }, all });
  assert.equal(r.findings.length, 1, JSON.stringify({ f: r.findings.map((x) => x.id), u: r.unchecked }));
  assert.equal(r.findings[0].firstDay, day(5), 'firstDay must be the first 15.49 line');
  // five lines at the new level pay 0.49/0.50 over the 15% baseline: 0.49*2 + 0.50*3 = 2.48
  assert.equal(r.findings[0].money, 2.48);
});
test('D5: a nominal 0.5pt step that cent-rounding realizes as 0.48-0.49pt is still flagged (eval seed 1002)', () => {
  // 15.01% baseline rows, then 15.49/15.50% rows: no single row is 0.5pt from the first row's rate.
  const all = [
    ...mk(1, 21, 39.9, 5.99), ...mk(2, 22, 79.8, 11.97), ...mk(3, 23, 119.7, 17.96), ...mk(4, 24, 119.7, 17.96),
    ...mk(5, 25, 119.7, 18.55), ...mk(6, 26, 119.7, 18.55), ...mk(7, 27, 79.8, 12.37), ...mk(8, 28, 39.9, 6.18), ...mk(9, 29, 119.7, 18.55), ...mk(10, 30, 39.9, 6.18),
  ];
  const r = runD5({ p: { ...DEFAULTS }, all });
  assert.equal(r.findings.length, 1, JSON.stringify({ f: r.findings.map((x) => x.id), u: r.unchecked }));
  assert.equal(r.findings[0].firstDay, day(5));
});
