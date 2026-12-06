// A wait belongs on the edge: the interval between two ADJACENT events of a case. These tests failed on the
// first-to-first definition (every ordered pair of activities in a case) and pass on the adjacent-pair definition.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepWaits } from '../../web/app/model/finding.js';
const H = 3600000;
const ev = (caseId, activity, t, i) => ({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: i, settlementId: 'T' }, synthetic: true });
const log = (rows) => ({ meta: { origin: 'synthetic', label: 't', processId: 't', processName: 't' }, events: rows.map((r, i) => ev(r[0], r[1], r[2], i + 1)) });
const key = (a, b) => a + '\u0000' + b;

test('a case X1>X2>B has no X1-to-B wait', () => {
  const steps = stepWaits(log([['c1', 'X1', 0], ['c1', 'X2', H], ['c1', 'B', 3 * H]]));
  const st = steps.get(key('X1', 'B'));
  assert.ok(!st || st.waits.length === 0, 'X1 to B must carry no wait for a case that goes through X2');
  assert.equal(steps.get(key('X1', 'X2')).waits[0].ms, H);
  assert.equal(steps.get(key('X2', 'B')).waits[0].ms, 2 * H);
});

test('two identical timestamps are not measurable, never zero', () => {
  const steps = stepWaits(log([['c1', 'A', H], ['c1', 'B', H]]));
  const st = steps.get(key('A', 'B'));
  assert.equal(st.waits.length, 0);
  assert.deepEqual(st.notMeasurable, ['c1']);
  assert.equal(st.why['same-or-earlier-timestamp'], 1);
});

test('a case that repeats an edge contributes the longest repeat, once', () => {
  const steps = stepWaits(log([['c1', 'X1', 0], ['c1', 'B', H], ['c1', 'X1', 2 * H], ['c1', 'B', 7 * H]]));
  const st = steps.get(key('X1', 'B'));
  assert.equal(st.waits.length, 1);
  assert.equal(st.waits[0].ms, 5 * H);
});
