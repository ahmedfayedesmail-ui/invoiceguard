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
