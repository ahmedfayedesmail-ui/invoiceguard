import test from 'node:test';
import assert from 'node:assert/strict';
import { referral, dimensions } from '../oracle-ext.mjs';
const H = 'settlement-id\ttransaction-type\torder-id\tmarketplace-name\tamount-type\tamount-description\tamount\tposted-date\torder-item-code\tsku\tquantity-purchased\tcurrency';
const pair = (n, price, comm, day) => [
  ['S', 'Order', 'R' + n, 'Amazon.es', 'ItemPrice', 'Principal', price, day, 'I' + n, 'K', '1', 'EUR'].join('\t'),
  ['S', 'Order', 'R' + n, 'Amazon.es', 'ItemFees', 'Commission', comm, day, 'I' + n, 'K', '1', 'EUR'].join('\t')];
test('referral: 15% to 21% on 100.00 lines, 3 each side, excess 3 x 6.00', () => {
  const L = [H];
  for (let i = 1; i <= 3; i++) L.push(...pair(i, '100.00', '-15.00', `2026-01-0${i}`));
  for (let i = 4; i <= 6; i++) L.push(...pair(i, '100.00', '-21.00', `2026-01-0${i}`));
  const r = referral([{ name: 'x', text: L.join('\n') }]).findings;
  assert.equal(r.length, 1); assert.equal(r[0].amountMinor, '1800'); assert.equal(r[0].direction, 'up'); assert.equal(r[0].firstDay, '2026-01-04');
  assert.equal(r[0].state, 'needs_review'); assert.equal(r[0].oldRatePct, 15); assert.equal(r[0].newRatePct, 21);
});
test('referral: 0.5 point step found, 0.4 point not; down step labelled down; 2-line side ignored', () => {
  const mk = (a, b, na, nb) => { const L = [H]; let n = 0; for (let i = 0; i < na; i++) L.push(...pair(++n, '100.00', a, `2026-01-${String(n).padStart(2, '0')}`)); for (let i = 0; i < nb; i++) L.push(...pair(++n, '100.00', b, `2026-01-${String(n).padStart(2, '0')}`)); return referral([{ name: 'x', text: L.join('\n') }]).findings; };
  assert.equal(mk('-15.00', '-15.50', 3, 3).length, 1);
  assert.equal(mk('-15.00', '-15.40', 3, 3).length, 0);
  assert.equal(mk('-15.00', '-8.00', 3, 3)[0].direction, 'down');
  assert.equal(mk('-15.00', '-21.00', 3, 2).length, 0);
});
const pv = (l, m, s, w, du = 'centimeters', wu = 'kilograms') => ({ name: 'p', text: `sku\tlongest-side\tmedian-side\tshortest-side\tunit-of-dimension\titem-package-weight\tunit-of-weight\nK\t${l}\t${m}\t${s}\t${du}\t${w}\t${wu}\n` });
const dec = [{ sku: 'K', longest: 20, median: 10, shortest: 5, dimUnit: 'cm', weight: 0.5, weightUnit: 'kg' }];
test('D3: equal, rounding-only, unit-converted equal => no finding; inflated side => finding', () => {
  assert.equal(dimensions(pv('20.0', '10.0', '5.0', '0.50'), dec).findings.length, 0);
  assert.equal(dimensions(pv('7.87', '3.94', '1.97', '1.10', 'inches', 'pounds'), dec).findings.length, 0);
  const f = dimensions(pv('20.0', '10.0', '5.1', '0.50'), dec).findings;
  assert.equal(f.length, 1); assert.equal(f[0].diffs[0].measure, 'shortest'); assert.equal(f[0].direction, 'inflated'); assert.equal(f[0].amountMinor, null);
  assert.equal(dimensions(pv('20.0', '10.0', '5.0', '0.51'), dec).findings[0].diffs[0].measure, 'weight');
  assert.equal(dimensions(pv('20', '10', '5', '0.5', 'furlongs'), dec).skipped[0].reason, 'UNKNOWN_UNIT');
  assert.equal(dimensions(undefined, dec).findings.length, 0);
});
