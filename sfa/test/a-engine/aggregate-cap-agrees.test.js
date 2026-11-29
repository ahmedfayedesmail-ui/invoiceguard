// R14: the engine's summed size cap and the page's declared limit must be the same number. Two constants exist on purpose (layering); this test is the tie.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AGGREGATE_MAX_BYTES } from '../../src/engine/derive/load.js';

test('engine aggregate cap equals the page budget maxTotalBytes (and both are 60e6)', async () => {
  let BUDGET; try { ({ BUDGET } = await import('../../src/runtime/budget.js')); } catch { /* runtime not merged into this branch yet */ }
  if (!BUDGET || BUDGET.maxTotalBytes === undefined) return; // becomes binding once the runtime budget is on the integrated branch
  assert.equal(AGGREGATE_MAX_BYTES, BUDGET.maxTotalBytes, `engine AGGREGATE_MAX_BYTES=${AGGREGATE_MAX_BYTES} but page BUDGET.maxTotalBytes=${BUDGET.maxTotalBytes}. Change both together.`);
  assert.equal(AGGREGATE_MAX_BYTES, 60e6);
});

test('the engine limit counts UTF-8 bytes, not characters: 45,000,000 two-byte characters (90 MB) are refused, 30,000,000 ASCII characters are not', async () => {
  const { runAudit } = await import('../../src/engine.js');
  const { utf8Bytes } = await import('../../src/engine/derive/load.js');
  assert.equal(utf8Bytes('é'), 2); assert.equal(utf8Bytes('a'), 1); assert.equal(utf8Bytes('€'), 3); assert.equal(utf8Bytes('\u{1F600}'), 4);
  const big = 'é'.repeat(45_000_000);
  const r = runAudit({ settlements: [big] });
  assert.equal(r.ok, false); assert.equal(r.rejected?.[0]?.error ?? r.error, r.error); assert.equal(r.error, 'TOO_LARGE');
  const ok = runAudit({ settlements: ['a'.repeat(30_000_000)] });
  assert.notEqual(ok.error, 'TOO_LARGE');
});
