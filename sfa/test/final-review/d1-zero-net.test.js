// Survivor 108 (scoped table on b8c5ca8): a fee step whose excess is cancelled by credits on the same order lines must not become a D1 finding at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const audit = (lines) => runAudit({ settlements: [tsv(lines, { mk: 'Amazon.de' })] });
const base = () => run(rep(6.2, 5), 'S1', 0, 1);
const step = () => run(rep(9, 5), 'S1', 100, 10);
const credits = () => step().filter((r) => r['amount-type'] === 'ItemFees').map((r) => ({ ...r, 'transaction-type': 'Refund', amount: (-Number(r.amount)).toFixed(2) }));
const d1 = (r) => r.findings.filter((f) => f.rule === 'D1');
test('control: the step alone is a D1 finding with money', () => {
  const f = d1(audit([...base(), ...step()])); assert.equal(f.length, 1); assert.equal(f[0].money, 14);
});
test('credits that cancel the whole excess leave no D1 finding and no claimable money', () => {
  const r = audit([...base(), ...step(), ...credits()]);
  assert.equal(d1(r).length, 0, 'no D1 finding for a net-zero step');
  assert.equal(r.claimable?.minor ?? 0, 0);
});
test('a partial credit leaves a positive net excess: the D1 finding stays, for the net amount only', () => {
  const part = step().filter((r) => r['amount-type'] === 'ItemFees').map((r) => ({ ...r, 'transaction-type': 'Refund', amount: '1.00' }));
  const f = d1(audit([...base(), ...step(), ...part]));
  assert.equal(f.length, 1); assert.equal(f[0].money, 9); // 5 x (2.80 - 1.00)
});
