// Survivor 123 (scoped table on b8c5ca8): the claimable cell counts every claimable finding in a currency, money and count together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';
const mk = (id, money) => ({ id, rule: 'D1', proposal: 'claim', money, currency: 'EUR', refs: [], refsFiles: [], confidence: 'depends on your numbers' });
const gate = (findings) => applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
test('one claimable finding: count 1', () => assert.equal(gate([mk('a', 3)]).totals.byCurrency.EUR.claimable.count, 1));
for (const n of [2, 3, 5]) test(`${n} claimable findings: count ${n} and the money adds up`, () => {
  const c = gate(Array.from({ length: n }, (_, i) => mk('f' + i, 2.5))).totals.byCurrency.EUR.claimable;
  assert.equal(c.count, n); assert.equal(c.minor, n * 250); assert.equal(c.money, n * 2.5);
});
