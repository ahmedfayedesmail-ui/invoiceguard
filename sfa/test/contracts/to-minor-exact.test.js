// D9: a figure not exact in minor units is refused, never rounded; exported functions refuse non-amounts. Each case failed before the fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, sumMinor } from '../../src/contracts/currency.js';
import { toMinor as toMinorReport, exponentOf } from '../../src/report/money.js';
test('TM-1 sub-minor digits are refused, not rounded', () => {
  for (const [v, c] of [[1.005, 'EUR'], [2.675, 'EUR'], [1.2345, 'EUR'], [0.5, 'JPY'], [1.5, 'JPY'], [2.5, 'JPY'], [1.0005, 'KWD'], ['1.005', 'EUR'], ['0.5', 'JPY']]) assert.equal(toMinor(v, c), null, `${v} ${c}`);
});
test('TM-2 exact figures, float noise from sums, and zero-padded strings are accepted', () => {
  assert.equal(toMinor(1.005, 'KWD'), 1005); assert.equal(toMinor(0.3, 'EUR'), 30); assert.equal(toMinor(1234567.89, 'EUR'), 123456789); assert.equal(toMinor(500, 'JPY'), 500);
  assert.equal(toMinor('5.000', 'EUR'), 500); assert.equal(toMinor('-12.5', 'EUR'), -1250); 
});
test('TM-2b a float artefact needing 17 significant digits is not a money amount (ruling)', () => { assert.equal(toMinor(0.1 + 0.2, 'EUR'), null); assert.equal(toMinor(1e-7, 'EUR'), null); assert.equal(toMinor(1e21, 'EUR'), null); assert.equal(toMinor(-0.001, 'EUR'), null); });
test('TM-3 not-an-amount inputs are refused', () => {
  for (const v of ['', null, undefined, true, false, '0x10', ' 5', '5 ', '1e3', NaN, Infinity, {}, [], '5,00', '.5', '5.']) assert.equal(toMinor(v, 'EUR'), null, String(v));
});
test('TM-4 the report module and the contract module are the same function', () => assert.equal(toMinorReport, toMinor));
test('TM-5 a sum with a refused figure has no figure, not a rounded one', () => {
  const r = sumMinor([{ money: 1.005, currency: 'EUR' }, { money: 2, currency: 'EUR' }]); assert.equal(r.minor, null); assert.equal(r.money, null);
});
test('TM-6 one exponent table', () => { assert.equal(exponentOf('JPY'), 0); assert.equal(exponentOf('KWD'), 3); assert.equal(exponentOf('EUR'), 2); });
