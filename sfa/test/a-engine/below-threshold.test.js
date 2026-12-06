import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
const run = (faults) => runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults }).files });
const bt = (r) => r.health.coverage.belowThreshold;
test('A below-threshold: a sustained fee change under the step threshold is counted per currency and never flagged', () => {
  const small = run([{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 401 }]); // 3.95 to 4.01 per unit: 1.5 percent and 0.06
  const none = run([]); const big = run([{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }]);
  assert.ok(!small.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002'), 'not flagged');
  assert.equal(bt(small).byCurrency.EUR.series, 1);
  assert.ok(typeof bt(none).byCurrency === 'object' && bt(none).byCurrency !== null, 'shape: bt(none).byCurrency is a real object, so a missing key is a missing key'); assert.equal(bt(none).byCurrency.EUR, undefined); assert.ok(typeof bt(big).byCurrency === 'object' && bt(big).byCurrency !== null, 'shape: bt(big).byCurrency is a real object, so a missing key is a missing key'); assert.equal(bt(big).byCurrency.EUR, undefined, 'a real step is a finding, not a below-threshold series');
  assert.deepEqual(bt(none).thresholds, { percent: 4, amount: 0.1 }); // round 6 (B10): stepPct default 5 -> 4, measured in bench/fn
  assert.equal(Object.getPrototypeOf(bt(none).byCurrency), Object.prototype); assert.equal(bt(none).unknownCurrencySeries, 0);
});
