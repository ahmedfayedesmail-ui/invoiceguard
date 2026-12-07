// R1: progress goes through hooks.onProgress (third argument), never params; a throwing hook never fails the run. SYNTHETIC data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit, RULE_ORDER } from '../../src/engine/index.js';

const g = generate({ seed: 3, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
test('onProgress gets rule start and end for every rule, in order, with rulesTotal from the rule list', () => {
  const ev = []; const r = runAudit({ settlements: g.files, declared: g.declared }, {}, { onProgress: (o) => ev.push(o) });
  assert.equal(r.ok, true);
  const rules = ev.filter((e) => e.stage === 'rules');
  assert.deepEqual(rules.filter((e, i) => i % 2 === 0).map((e) => e.rule), RULE_ORDER);
  assert.ok(rules.every((e) => e.rulesTotal === RULE_ORDER.length));
  assert.equal(rules.at(-1).rulesDone, RULE_ORDER.length);
  assert.ok(ev.every((e) => Object.values(e).every((v) => typeof v === 'string' || Number.isFinite(v))));
});
test('the hook never lands inside params or the report, and a throwing hook does not fail the run', () => {
  const r = runAudit({ settlements: g.files, declared: g.declared }, {}, { onProgress: () => { throw new Error('boom'); } });
  assert.equal(r.ok, true);
  assert.doesNotThrow(() => structuredClone(r));
  assert.deepEqual(runAudit({ settlements: g.files, declared: g.declared }, {}, { onProgress() {} }).findings.map((f) => f.id), runAudit({ settlements: g.files, declared: g.declared }).findings.map((f) => f.id));
});
