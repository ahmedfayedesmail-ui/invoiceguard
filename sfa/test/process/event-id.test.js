import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, eventIds } from '../../src/process/event-id.js';
const ev = (c, a, t, line) => ({ caseId: c, activity: a, timestamp: t, source: { line } });
test('sha256 equals node crypto on edge lengths', () => { for (const s of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'é'.repeat(100), 'y'.repeat(1000)]) assert.equal(sha256Hex(s), createHash('sha256').update(s).digest('hex'), s.length + ''); });
const ids = (evs) => [...eventIds(evs).values()].map((x) => x.id).sort();
test('the set of ids does not change with row order, and row position is not in the id', () => {
  const a = [ev('c1', 'A', 1000, 1), ev('c1', 'A', 1000, 2), ev('c1', 'B', 2000, 3)];
  const b = [ev('c1', 'B', 2000, 1), ev('c1', 'A', 1000, 2), ev('c1', 'A', 1000, 3)];
  assert.deepEqual(ids(a), ids(b)); assert.equal(new Set(ids(a)).size, 3);
});
test('two identical events get occurrence 0 and 1; dropping one collapses the pair to the survivor id', () => {
  const pair = eventIds([ev('c1', 'A', 1000, 1), ev('c1', 'A', 1000, 2)]); assert.deepEqual([...pair.values()].map((x) => x.occurrence), [0, 1]);
  const one = ids([ev('c1', 'A', 1000, 1)]); assert.ok(ids([ev('c1', 'A', 1000, 1), ev('c1', 'A', 1000, 2)]).includes(one[0]));
});
test('a changed step, time or case is a different event', () => {
  const base = ids([ev('c1', 'A', 1000, 1)])[0];
  for (const e of [ev('c1', 'B', 1000, 1), ev('c1', 'A', 1001, 1), ev('c2', 'A', 1000, 1)]) assert.notEqual(ids([e])[0], base);
});

test('the id is the full 64 hex digest, prefixed, and never a shortened one', () => {
  const [id] = ids([ev('c1', 'A', 1000, 1)]);
  assert.match(id, /^ev-[0-9a-f]{64}$/, id);
  const expected = 'ev-' + createHash('sha256').update(JSON.stringify(['c1', 'A', 1000, 0])).digest('hex');
  assert.equal(id, expected);
  assert.notEqual(id, 'ev-' + expected.slice(3, 19), 'the id is a truncated digest');
});
