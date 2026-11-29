// The report keeps its own list of claim states (src/report/state.js) until the gate lands and it is retired.
// Two lists of the same states can drift, so this compares them: same codes, same order. The shared list is
// src/contracts/errors.js CLAIM_STATES (the contract the gate and validate-report use).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAIM_STATES as REPORT_STATES, STATE_TEXT } from '../../src/report/state.js';
import { CLAIM_STATES as CONTRACT_STATES } from '../../src/contracts/errors.js';

test('the report and the contract list the same claim states in the same order', () => {
  assert.deepEqual([...REPORT_STATES], [...CONTRACT_STATES], 'src/report/state.js and src/contracts/errors.js disagree about the claim states: a state one side does not know renders as nothing or is rejected');
});
test('every claim state has a description', () => {
  for (const s of REPORT_STATES) assert.ok(STATE_TEXT[s], `${s} has no STATE_TEXT`);
});
