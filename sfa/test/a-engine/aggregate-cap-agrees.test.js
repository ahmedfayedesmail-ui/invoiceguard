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

test('declared boundary: text that is under the limit as UTF-16 (2 bytes per char) but over it as UTF-8 (3 bytes) is refused clearly by the engine, nothing audited, nothing truncated', async () => {
  const { runAudit } = await import('../../src/engine.js');
  const text = 'あ'.repeat(21_000_000); // 42 MB as UTF-16, 63 MB as UTF-8
  const r = runAudit({ settlements: [text] });
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_LARGE'); assert.deepEqual(r.findings, []);
  assert.match(r.message, /MB\. The limit is 60 MB\. Nothing was checked, and nothing was cut off silently\. Split the report/);
});
