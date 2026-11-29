// A: claimState "advisory" (cost-only findings FR-001, FR-007): never claimable, never in any total. Synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';

test('an advisory proposal gets claimState advisory, no money, and adds to no bucket', () => {
  const mk = (id, rule, proposal, money) => ({ id, rule, proposal, money, currency: 'EUR', refs: [], refsFiles: [] });
  const findings = [mk('a', 'FR001', 'advisory', 12.5), mk('b', 'D1', 'claim', 3), mk('c', 'FR007', 'advisory', 99)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  for (const id of ['a', 'c']) { assert.equal(by[id].claimState, 'advisory'); assert.equal(by[id].claimable, false); assert.equal(by[id].money, null); assert.ok(by[id].extraMoney > 0); }
  const t = out.totals.byCurrency.EUR;
  assert.equal(t.claimable.ready.minor, 300);
  assert.equal(t.needsReview.count + t.estimate.count, 0);
});
