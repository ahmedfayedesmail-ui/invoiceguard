import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/ingest/index.js';

// Sub-cent reader fix (wave 2): detection is exact on the raw string and follows the currency's
// own minor-unit exponent (KWD 3, JPY 0, default 2), not a hardcoded 2. Only an amount that
// LOSES value at its currency's exponent is counted and rounded; the original raw string stays
// on the flagged row so nothing downstream has to say "the original value is gone".
const H = ['settlement-id', 'settlement-start-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'sku', 'quantity-purchased'];
const line = (o) => H.map((h) => o[h] ?? '').join('\t');
const base = { 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10,00', sku: 'AB-1' };
const filler = [{ ...base, 'order-id': '9', sku: 'F-1' }, { ...base, 'order-id': '10', sku: 'F-2' }];
const file = (...rows) => [H.join('\t'), ...rows.map(line), ...filler.map(line)].join('\n') + '\n';

test('EUR: a sub-cent amount is counted, cent-rounded, and keeps its raw string on the row', () => {
  const r = parseSettlement(file({ ...base, amount: '-8,0049' }));
  assert.equal(r.stats.subCentAmounts, 1);
  assert.equal(r.rows[0].amount, -8.00);
  assert.equal(r.rows[0].subCent, true);
  assert.equal(r.rows[0].amountRaw, '-8,0049');
});

test('EUR: a trailing zero past the exponent loses nothing and is not counted', () => {
  const r = parseSettlement(file({ ...base, amount: '2,100' }));
  assert.equal(r.stats.subCentAmounts ?? 0, 0);
  assert.equal(r.rows[0].amount, 2.1);
  assert.equal(r.rows[0].subCent, undefined);
});

test('KWD: three decimals are the currency precision, not sub-cent', () => {
  const r = parseSettlement(file({ ...base, currency: 'KWD', amount: '1,234' }));
  assert.equal(r.stats.subCentAmounts ?? 0, 0, 'KWD 1.234 is exact');
  assert.equal(r.rows[0].amount, 1.234);
});

test('KWD: a fourth decimal is sub-precision and keeps the raw string', () => {
  const r = parseSettlement(file({ ...base, currency: 'KWD', amount: '1,2345' }));
  assert.equal(r.stats.subCentAmounts, 1);
  assert.equal(r.rows[0].amount, 1.235);
  assert.equal(r.rows[0].amountRaw, '1,2345');
});

test('JPY: a fractional yen is sub-precision for a zero-exponent currency', () => {
  const r = parseSettlement(file({ ...base, currency: 'JPY', amount: '1000,50' }));
  assert.equal(r.stats.subCentAmounts, 1);
  assert.equal(r.rows[0].amount, 1001);
  assert.equal(r.rows[0].amountRaw, '1000,50');
});

test('JPY: a whole-yen amount is exact', () => {
  const r = parseSettlement(file({ ...base, currency: 'JPY', amount: '1000' }));
  assert.equal(r.stats.subCentAmounts ?? 0, 0);
  assert.equal(r.rows[0].amount, 1000);
});

test('a blank currency falls back to two decimals, as before', () => {
  const r = parseSettlement(file({ ...base, currency: '', amount: '3,456' }));
  assert.equal(r.stats.subCentAmounts, 1);
  assert.equal(r.rows[0].amount, 3.46);
});
