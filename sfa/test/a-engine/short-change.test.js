import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
const run = (faults) => runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults }).files });
test('A a short temporary fee change (fewer than 3 rows, then back) is counted and shown in the D1 limits, never flagged', () => {
  const none = run([]);
  assert.equal(none.health.coverage.shortChanges.series, 0);
  assert.ok(!none.health.coverage.perRule.find((r) => r.rule === 'D1').limits.some((l) => /fewer than 3 rows and then went back/.test(l)));
  const s = run([{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, untilDay: 21, newFee: 800 }]);
  const sc = s.health.coverage.shortChanges;
  assert.equal(sc.series, 1); assert.equal(sc.renameDetected, false); assert.match(sc.note, /renamed part way through cannot be detected/);
  assert.ok(s.health.coverage.perRule.find((r) => r.rule === 'D1').limits.some((l) => /fewer than 3 rows and then went back/.test(l)));
  assert.ok(s.health.notes.some((n) => /^SKU SYN-SKU-002: a fee change lasted fewer than 3 rows and then went back/.test(n)), 'a note names the SKU');
  assert.ok(!none.health.notes.some((n) => /went back/.test(n)));
  assert.ok(!s.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002'), 'not flagged');
});
