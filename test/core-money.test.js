import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  money, zero, fromDecimal, toDecimal, add, subtract, negate, absolute, compare, equals,
  isZero, sum, allocate, allocateByMoney, multiplyByInteger, totalsByCurrency,
  toPersist, fromPersist, serialize, deserialize, fromLegacyReal, assertPersistable,
  PERSIST_MAX_MINOR, MoneyError
} from '../src/core/money.js';
 
test('parses 2-decimal currency exactly', () => {
  assert.equal(fromDecimal('1234.56', 'EUR').minor, 123456n);
  assert.equal(fromDecimal('0.01', 'EUR').minor, 1n);
  assert.equal(fromDecimal('-0.99', 'EUR').minor, -99n);
  assert.equal(fromDecimal('1000.00', 'EUR').minor, 100000n);
});
 
test('parses 0-decimal (JPY) exactly', () => {
  assert.equal(fromDecimal('1000', 'JPY').minor, 1000n);
  assert.equal(fromDecimal('0', 'JPY').minor, 0n);
});
 
test('parses 3-decimal (KWD) exactly', () => {
  assert.equal(fromDecimal('1.234', 'KWD').minor, 1234n);
  assert.equal(fromDecimal('0.001', 'KWD').minor, 1n);
});
 
test('refuses sub-unit precision', () => {
  assert.throws(() => fromDecimal('1.234', 'EUR'), (e) => e instanceof MoneyError && e.code === 'AMOUNT_TOO_PRECISE');
  assert.throws(() => fromDecimal('10.5', 'JPY'), (e) => e.code === 'AMOUNT_TOO_PRECISE');
});
 
test('refuses float input', () => {
  assert.throws(() => fromDecimal(1.1, 'EUR'), (e) => e.code === 'AMOUNT_NOT_STRING');
});
 
test('refuses decimal comma and grouping', () => {
  assert.throws(() => fromDecimal('1,234.56', 'EUR'), (e) => e.code === 'AMOUNT_UNREADABLE');
  assert.throws(() => fromDecimal('1.234,56', 'EUR'), (e) => e.code === 'AMOUNT_UNREADABLE');
});
 
test('add and subtract enforce same currency', () => {
  const a = fromDecimal('10.00', 'EUR');
  const b = fromDecimal('2.50', 'EUR');
  assert.equal(add(a, b).minor, 1250n);
  assert.equal(subtract(a, b).minor, 750n);
  assert.throws(() => add(a, money(1n, 'USD')), (e) => e.code === 'CURRENCY_MISMATCH');
});
 
test('arithmetic is safe well beyond 2^53', () => {
  const big = money(PERSIST_MAX_MINOR + 1000n, 'EUR');
  assert.equal(add(big, money(1n, 'EUR')).minor, PERSIST_MAX_MINOR + 1001n);
  assert.equal(multiplyByInteger(big, 2n).minor, (PERSIST_MAX_MINOR + 1000n) * 2n);
});
 
test('toPersist enforces the safe-integer bound', () => {
  const safe = money(PERSIST_MAX_MINOR, 'EUR');
  assert.doesNotThrow(() => toPersist(safe));
  const unsafe = money(PERSIST_MAX_MINOR + 1n, 'EUR');
  assert.throws(() => toPersist(unsafe), (e) => e.code === 'MONEY_NOT_PERSISTABLE');
});
 
test('allocate distributes 100 EUR into 3 equal parts with no remainder lost', () => {
  const parts = allocate(fromDecimal('100.00', 'EUR'), [1, 1, 1]);
  assert.deepEqual(parts.map((p) => p.minor), [3334n, 3333n, 3333n]);
  assert.equal(sum(parts).minor, 10000n);
});
 
test('allocate distributes 10 minor units across weights 7:2:1', () => {
  const parts = allocate(fromDecimal('0.10', 'EUR'), [7, 2, 1]);
  assert.deepEqual(parts.map((p) => p.minor), [7n, 2n, 1n]);
  assert.equal(sum(parts).minor, 10n);
});
 
test('allocate preserves sign', () => {
  const parts = allocate(fromDecimal('-100.00', 'EUR'), [1, 1, 1]);
  assert.equal(sum(parts).minor, -10000n);
  assert.ok(parts.every((p) => p.minor <= 0n));
});
 
test('allocate rejects all-zero weights', () => {
  assert.throws(() => allocate(fromDecimal('1.00', 'EUR'), [0, 0]), (e) => e.code === 'WEIGHTS_ALL_ZERO');
});
 
test('toDecimal round-trips', () => {
  for (const [v, c] of [['1234.56', 'EUR'], ['0.01', 'EUR'], ['1000', 'JPY'], ['1.234', 'KWD'], ['-0.07', 'USD'], ['0.0000', 'CLF']]) {
    assert.equal(toDecimal(fromDecimal(v, c)), v === '0.0000' ? '0.0000' : v, c + ' ' + v);
  }
});
 
test('serialize/deserialize is lossless', () => {
  const a = fromDecimal('123456789012345.67', 'EUR');
  assert.ok(equals(deserialize(serialize(a)), a));
});
 
test('fromLegacyReal converts clean values and quarantines over-precise ones', () => {
  assert.equal(fromLegacyReal(12.34, 'EUR').minor, 1234n);
  assert.equal(fromLegacyReal(1000, 'JPY').minor, 1000n);
  assert.throws(() => fromLegacyReal(12.345, 'EUR'), (e) => e.code === 'LEGACY_PRECISION_LOSS');
});
 
test('sum of empty list requires explicit currency', () => {
  assert.throws(() => sum([]), (e) => e.code === 'SUM_EMPTY_NO_CURRENCY');
  assert.ok(isZero(sum([], 'EUR')));
});
