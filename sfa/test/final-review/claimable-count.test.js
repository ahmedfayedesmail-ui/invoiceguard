// Survivor 123 (scoped table on b8c5ca8): the claimable cell counts every claimable finding in a currency, money and count together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';
const mk = (id, money) => ({ id, rule: 'D1', proposal: 'claim', money, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers' });
const gate = (findings) => applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
test('one claimable finding: count 1', () => assert.equal(gate([mk('a', 3)]).totals.byCurrency.EUR.claimable.count, 1));
for (const n of [2, 3, 5]) test(`${n} claimable findings: count ${n} and the money adds up`, () => {
  const c = gate(Array.from({ length: n }, (_, i) => mk('f' + i, 2.5))).totals.byCurrency.EUR.claimable;
  assert.equal(c.count, n); assert.equal(c.minor, n * 250); assert.equal(c.money, n * 2.5);
});

// QA additions: other states never move the claimable cell, currencies count separately, zero-decimal currencies keep minor equal to money.
const mkc = (id, money, currency, extra = {}) => ({ ...mk(id, money), currency, ...extra });
test('needs_review and estimate_only findings next to claimable ones do not change the claimable count or money', () => {
  const t = gate([mk('a', 2.5), mk('b', 2.5), mkc('r', 4, 'EUR', { holds: [{ code: 'NEEDS_REVIEW', text: 'held' }] }), mkc('e', 3, 'EUR', { rule: 'D6', rateSource: 'seller' })]).totals.byCurrency.EUR;
  assert.equal(t.claimable.count, 2); assert.equal(t.claimable.minor, 500);
  assert.equal(t.needsReview.count, 1); assert.equal(t.estimate.count, 1);
});
test('EUR and USD claimable findings are each counted in their own currency', () => {
  const b = gate([mk('a', 2.5), mk('b', 2.5), mkc('c', 1, 'USD'), mkc('d', 1, 'USD'), mkc('e', 1, 'USD')]).totals.byCurrency;
  assert.equal(b.EUR.claimable.count, 2); assert.equal(b.USD.claimable.count, 3);
  assert.equal(b.EUR.claimable.minor, 500); assert.equal(b.USD.claimable.minor, 300);
});
test('a zero-decimal currency (JPY): minor equals the whole-yen amount, count is exact', () => {
  const c = gate([mkc('a', 120, 'JPY'), mkc('b', 80, 'JPY')]).totals.byCurrency.JPY.claimable;
  assert.equal(c.count, 2); assert.equal(c.money, 200); assert.equal(c.minor, 200);
});
