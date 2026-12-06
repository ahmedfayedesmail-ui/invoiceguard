// The carry hold reads every line a finding rests on, including the earlier-level lines (baselineRefs), not only its main refs.
// Unit level: the whole-engine tests reach the same hold by another path, so this pins the wrapper itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCarryHoldsDeep } from '../../src/engine/derive/carry-deep.js';

const rows = [{ file: 'a', line: 3, currencyAssumed: true }, { file: 'a', line: 9 }];
test('a carried currency on an earlier-level line holds a finding whose main refs are clean', () => {
  const f = { refs: [{ file: 'a', line: 9 }], baselineRefs: [{ file: 'a', line: 3 }], holds: [], assumptions: [] };
  assert.equal(applyCarryHoldsDeep([f], rows), 1);
  assert.ok(f.holds.some((h) => h.code === 'CURRENCY_ASSUMED'));
});
test('the same finding with no carried line anywhere is not held', () => {
  const f = { refs: [{ file: 'a', line: 9 }], baselineRefs: [{ file: 'a', line: 9 }], holds: [], assumptions: [] };
  assert.equal(applyCarryHoldsDeep([f], rows), 0);
  assert.deepEqual(f.holds, []);
});
