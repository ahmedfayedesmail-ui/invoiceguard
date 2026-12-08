import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exponentOf, isKnown, statusAt, assertUsableAt, verifyInternal, verifyOfficialSource, registryTrust,
  instantOf, normaliseCurrency, CurrencyError, REGISTRY
} from '../src/core/currency.js';
 
test('known exponents are correct', () => {
  assert.equal(exponentOf('EUR'), 2);
  assert.equal(exponentOf('JPY'), 0);
  assert.equal(exponentOf('KWD'), 3);
  assert.equal(exponentOf('CLF'), 4);
  assert.equal(exponentOf('USD'), 2);
});
 
test('unknown currency throws', () => {
  assert.throws(() => exponentOf('ZZZ'), (e) => e instanceof CurrencyError && e.code === 'CURRENCY_UNKNOWN');
  assert.equal(isKnown('ZZZ'), false);
});
 
test('normaliseCurrency rejects non-three-letter codes', () => {
  assert.throws(() => normaliseCurrency(''), (e) => e.code === 'CURRENCY_INVALID');
  assert.throws(() => normaliseCurrency('EU'), (e) => e.code === 'CURRENCY_INVALID');
  assert.throws(() => normaliseCurrency('12E'), (e) => e.code === 'CURRENCY_INVALID');
});
 
test('instantOf rejects invalid and missing dates', () => {
  assert.throws(() => instantOf('not-a-date'), (e) => e.code === 'DATE_INVALID');
  assert.throws(() => instantOf(''), (e) => e.code === 'DATE_MISSING');
  assert.throws(() => instantOf(new Date('invalid')), (e) => e.code === 'DATE_INVALID');
});
 
test('lifecycle: HRK is active before 2023, withdrawn on and after 2023-01-01', () => {
  assert.equal(statusAt('HRK', new Date('2022-12-31')).status, 'ACTIVE');
  assert.equal(statusAt('HRK', new Date('2023-01-01')).status, 'WITHDRAWN');
  assert.equal(statusAt('HRK', new Date('2023-06-01')).status, 'WITHDRAWN');
  assert.throws(() => assertUsableAt('HRK', new Date('2023-01-01')), (e) => e.code === 'CURRENCY_NOT_USABLE');
});
 
test('lifecycle: EUR not valid before 1999-01-01', () => {
  assert.equal(statusAt('EUR', new Date('1998-12-31')).status, 'NOT_YET_VALID');
  assert.equal(statusAt('EUR', new Date('1999-01-01')).status, 'ACTIVE');
  assert.equal(statusAt('EUR', new Date('2026-12-08')).status, 'ACTIVE');
});
 
test('internal verification passes on the seed table', () => {
  const r = verifyInternal();
  assert.equal(r.status, 'PASS', JSON.stringify(r.problems));
  assert.equal(r.problems.length, 0);
});
 
test('official SIX gate is FAIL_CLOSED while no hash is pinned', () => {
  const r = verifyOfficialSource();
  assert.equal(r.status, 'FAIL_CLOSED');
  assert.ok(r.unblock);
});
 
test('registry declares itself partial and not authoritative', () => {
  assert.equal(REGISTRY.authoritative, false);
  assert.equal(REGISTRY.coverage, 'partial-seed');
  assert.ok(REGISTRY.declaration.includes('seed'));
});
 
test('trust report keeps internal and official separate', () => {
  const r = registryTrust();
  assert.equal(r.internal.status, 'PASS');
  assert.equal(r.official.status, 'FAIL_CLOSED');
  assert.ok(r.statement.includes('NOT established'));
});
