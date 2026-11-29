import test from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET } from '../../src/runtime/budget.js';
import { LIMITS } from '../../src/ingest/settlement.js';

// The page (src/runtime/budget.js) and the engine (src/ingest/settlement.js) each hold the declared limit.
// If this fails, someone changed one and not the other. Both values are printed below.
test('page limit and engine limit agree (bytes, summed across files)', () => {
  assert.equal(LIMITS.maxBytes, BUDGET.maxTotalBytes,
    `LIMIT MISMATCH: engine src/ingest/settlement.js LIMITS.maxBytes=${LIMITS.maxBytes} vs page src/runtime/budget.js BUDGET.maxTotalBytes=${BUDGET.maxTotalBytes}. Change both, and docs/ws/c/BUDGET.md follows limitSentence().`);
});
