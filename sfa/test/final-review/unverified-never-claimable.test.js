// A finding that rests on a file whose completeness was never checked is never claimable and is in no total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';
const run = (unverifiedFiles) => {
  const f = { id: 'x', rule: 'D1', proposal: 'claim', money: 12.5, currency: 'EUR', marketplace: 'Amazon.com', refs: [{ file: 'a.csv', line: 2 }], refsFiles: ['a.csv'], confidence: 'depends on your numbers' };
  const r = applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles });
  return { f, r };
};
test('UV-1 control: the same finding from a checked file is claimable and in the total', () => {
  const { f, r } = run([]);
  assert.equal(f.claimable, true); assert.equal(r.totalsByCurrency.EUR, 12.5);
});
test('UV-2 a finding from an unverified file is not claimable, not in "you can claim", and in no total', () => {
  const { f, r } = run(['a.csv']);
  assert.equal(f.claimable, false); assert.equal(f.claimState, 'unverified_file'); assert.equal(f.unverified, true);
  assert.equal(Object.hasOwn(r.totalsByCurrency, 'EUR'), false);
  assert.equal(r.totals.byCurrency.EUR?.claimable?.count ?? 0, 0);
  assert.equal(r.totals.byCurrency.EUR?.needsReview?.count ?? 0, 0);
});
test('UV-3 a finding that cites no file at all is also held when any file is unverified', () => {
  const f = { id: 'y', rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers' };
  const r = applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles: ['a.csv'] });
  assert.equal(f.claimable, false); assert.equal(Object.hasOwn(r.totalsByCurrency, 'EUR'), false);
});
