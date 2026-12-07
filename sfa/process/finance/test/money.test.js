// Money is an integer count of minor units. These tests exist because a float that looks right is the
// way a money bug ships: 0.1 + 0.2 must be exactly 30, and "12.345" in a two-decimal currency must be
// refused rather than quietly rounded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinor, formatMinor, addMinor, sumMinor, allocateMinor, exponentFor, normaliseCurrency, isMinor, MoneyError } from '../money.js';

const codeOf = (fn) => { try { fn(); return 'ok'; } catch (e) { return e instanceof MoneyError ? e.code : 'NOT_A_MONEY_ERROR'; } };

test('a decimal amount becomes whole minor units with no float in the way', () => {
  assert.equal(parseMinor('0.10', 'EUR'), 10);
  assert.equal(parseMinor('0.20', 'EUR'), 20);
  assert.equal(parseMinor('1234.56', 'EUR'), 123456);
  assert.equal(parseMinor('-0.01', 'EUR'), -1);
  assert.equal(parseMinor('+7.00', 'EUR'), 700);
  assert.equal(parseMinor('12', 'EUR'), 1200);
  assert.equal(parseMinor('.5', 'EUR'), 50);
  assert.equal(parseMinor('7', 'JPY'), 7);
  assert.equal(parseMinor('1.234', 'KWD'), 1234);
});

test('0.10 + 0.20 is exactly 30, and a long chain of cents does not drift', () => {
  assert.equal(addMinor(parseMinor('0.10', 'EUR'), parseMinor('0.20', 'EUR')), parseMinor('0.30', 'EUR'));
  const cents = Array.from({ length: 1000 }, () => 1);
  assert.equal(sumMinor(cents), 1000);
  assert.equal(formatMinor(sumMinor(cents), 'EUR'), '10.00');
});

test('amounts that cannot be read exactly are refused, never reinterpreted', () => {
  assert.equal(codeOf(() => parseMinor('1,234.56', 'EUR')), 'AMOUNT_UNREADABLE');
  assert.equal(codeOf(() => parseMinor('1e3', 'EUR')), 'AMOUNT_UNREADABLE');
  assert.equal(codeOf(() => parseMinor('12.345', 'EUR')), 'AMOUNT_TOO_MANY_DECIMALS');
  assert.equal(codeOf(() => parseMinor('', 'EUR')), 'AMOUNT_EMPTY');
  assert.equal(codeOf(() => parseMinor('   ', 'EUR')), 'AMOUNT_EMPTY');
  assert.equal(codeOf(() => parseMinor('abc', 'EUR')), 'AMOUNT_UNREADABLE');
  assert.equal(codeOf(() => parseMinor('12.3.4', 'EUR')), 'AMOUNT_UNREADABLE');
  assert.equal(codeOf(() => parseMinor(12.34, 'EUR')), 'AMOUNT_NOT_TEXT');
  assert.equal(codeOf(() => parseMinor('1.00', 'EURO')), 'CURRENCY_INVALID');
  assert.equal(codeOf(() => parseMinor('1.00', '')), 'CURRENCY_INVALID');
});

test('formatting gives back the same decimal text, for every exponent', () => {
  assert.equal(formatMinor(123456, 'EUR'), '1234.56');
  assert.equal(formatMinor(-1, 'EUR'), '-0.01');
  assert.equal(formatMinor(0, 'EUR'), '0.00');
  assert.equal(formatMinor(7, 'JPY'), '7');
  assert.equal(formatMinor(1234, 'KWD'), '1.234');
  for (const [text, cur] of [['0.00', 'EUR'], ['-99.99', 'EUR'], ['1234567.89', 'EUR'], ['0', 'JPY'], ['12.345', 'KWD']]) {
    assert.equal(formatMinor(parseMinor(text, cur), cur), text);
  }
});

test('a currency is three letters and nothing else is guessed', () => {
  assert.equal(normaliseCurrency('eur'), 'EUR');
  assert.equal(exponentFor('JPY'), 0);
  assert.equal(exponentFor('KWD'), 3);
  assert.equal(exponentFor('EUR'), 2);
  assert.equal(codeOf(() => normaliseCurrency('EU')), 'CURRENCY_INVALID');
  assert.equal(codeOf(() => normaliseCurrency('EURO')), 'CURRENCY_INVALID');
  assert.equal(codeOf(() => normaliseCurrency(null)), 'CURRENCY_INVALID');
});

test('splitting an amount never loses or invents a minor unit', () => {
  assert.deepEqual(allocateMinor(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocateMinor(1000, [1, 1, 1]), [334, 333, 333]);
  assert.deepEqual(allocateMinor(0, [5, 5]), [0, 0]);
  assert.deepEqual(allocateMinor(-100, [1, 1, 1]), [-34, -33, -33]);
  assert.deepEqual(allocateMinor(7, [3, 0, 4]), [3, 0, 4]);
  assert.equal(codeOf(() => allocateMinor(10, [0, 0])), 'WEIGHTS_ALL_ZERO');
  assert.equal(codeOf(() => allocateMinor(10, [])), 'WEIGHTS_EMPTY');
  assert.equal(codeOf(() => allocateMinor(10, [-1, 2])), 'WEIGHT_INVALID');
  assert.equal(codeOf(() => allocateMinor(1.5, [1])), 'AMOUNT_NOT_INTEGER');
});

test('the split adds back to the amount for a thousand awkward cases', () => {
  let seed = 42;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; };
  for (let i = 0; i < 1000; i++) {
    const total = next() % 1000000;
    const n = 1 + (next() % 9);
    const weights = Array.from({ length: n }, () => next() % 1000);
    if (weights.every((w) => w === 0)) weights[0] = 1;
    const parts = allocateMinor(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total, 'split of ' + total + ' over ' + JSON.stringify(weights));
    assert.ok(parts.every(isMinor));
  }
});

test('a total too large to hold exactly is refused instead of rounded', () => {
  assert.equal(codeOf(() => addMinor(Number.MAX_SAFE_INTEGER, 1)), 'AMOUNT_OUT_OF_RANGE');
  assert.equal(codeOf(() => parseMinor('99999999999999999999.99', 'EUR')), 'AMOUNT_OUT_OF_RANGE');
});
