// Mutation survivor 101 (wave 5) documented as UNREACHABLE, not silently accepted: the gate's own currency guard
// (defineProperty, never assignment) can never be fed a prototype-slot key, because decide() holds any figure whose
// currency is not a three-letter ISO code before any total is built. This test pins that reachability fact from the
// public entry point: a crafted currency key is held with HELD_CURRENCY_UNKNOWN and appears in no total.
// Consequence for the mutation ledger: mutation 101 survives because there is no path to it; that is recorded as
// "unreachable guard", not as "caught".
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';

const gate = (findings) => applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
const mk = (id, money, currency) => ({ id, rule: 'D1', proposal: 'claim', money, currency, marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers' });

test('a currency that is not a three-letter code is held before any total is built, so no crafted key reaches the totals', () => {
  // 'eur' left this list on red-team ruling (Dec 6): three letters in any case are a currency and fold to upper case (GT-4 in test/contracts/gate-two-figures.test.js); everything else here stays held.
  for (const crafted of ['__proto__', 'constructor', 'EURO', '', ' EUR ', 'E1']) {
    const r = gate([mk('p1', 3, crafted)]);
    assert.deepEqual(Object.keys(r.totalsByCurrency), [], `no total key for ${JSON.stringify(crafted)}`);
    assert.deepEqual(Object.keys(r.totals.byCurrency), [], `no cells key for ${JSON.stringify(crafted)}`);
    assert.equal(r.totals.heldNoCurrency.count, 1, 'the figure is counted as held, not dropped');
    assert.equal(Object.getPrototypeOf(r.totalsByCurrency), Object.prototype, 'the totals object keeps its prototype');
    assert.equal({}.polluted, undefined, 'nothing global changed');
  }
});
