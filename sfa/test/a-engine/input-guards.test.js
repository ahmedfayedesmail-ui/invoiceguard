// S-5 input guard and the aggregate input cap. SYNTHETIC data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { AGGREGATE_MAX_BYTES } from '../../src/engine/derive/load.js';

const g = generate({ seed: 3, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
test('S-5 null, string and array input return a plain NO_INPUT result', () => {
  for (const bad of [null, 'x', 5, []]) { const r = runAudit(bad); assert.equal(r.ok, false); assert.equal(r.error, 'NO_INPUT'); }
});
test('S-5 a declared input that is not a list is ignored with a data quality line', () => {
  const r = runAudit({ settlements: g.files, declared: { a: 1 } });
  assert.equal(r.ok, true); assert.ok(r.dataQuality.some((x) => /declared dimensions were not a list/.test(x)));
});
test('aggregate cap: several files each under the limit but summing over it are refused with the the size, the limit and what to do', () => {
  assert.equal(AGGREGATE_MAX_BYTES, 60e6);
  const big = 'a'.repeat(25e6); const r = runAudit({ settlements: [big, big, big] });
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_LARGE'); assert.match(r.message, /^Your files add up \d+\.\d MB\. The limit is 60 MB\. Nothing was checked, and nothing was cut off silently\. Split the report into smaller date ranges/);
});
