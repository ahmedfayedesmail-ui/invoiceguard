// Mutation survivor 115 (wave 5): the aggregate input cap (all files summed) is enforced, not just the per-file cap.
// Two files, each under the 60 MB limit, that together exceed it must be refused with TOO_LARGE before any parsing,
// exactly like one oversized file — nothing checked, nothing silently cut off.
// Note on mutation survivor 115: applying the mutation (per-file branch `> Infinity`) leaves both tests green, because the
// aggregate total check subsumes the per-file one (any single file over the cap also makes the total exceed it). Recorded as
// a redundant guard in /tmp/mut-survivor-check.log, not as caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFiles, AGGREGATE_MAX_BYTES, utf8Bytes } from '../../src/engine/derive/load.js';

const health = () => ({ dataQuality: [], blindSpots: [], rejected: [], files: [] });
const HALF = Math.floor(AGGREGATE_MAX_BYTES / 2);

test('two files that each fit but together pass the aggregate cap are refused as TOO_LARGE', () => {
  const a = 'a'.repeat(HALF + 1), b = 'b'.repeat(HALF + 1);
  assert.ok(utf8Bytes(a) <= AGGREGATE_MAX_BYTES && utf8Bytes(b) <= AGGREGATE_MAX_BYTES, 'each file alone is inside the per-file cap');
  const h = health();
  const r = loadFiles({ p: { maxRows: 1000 }, input: { settlements: [a, b] }, health: h });
  assert.equal(r.files.length, 0, 'nothing was parsed');
  assert.equal(h.rejected.length, 1);
  assert.equal(h.rejected[0].error, 'TOO_LARGE');
  assert.match(h.rejected[0].message, /add up/i, 'the message says the files add up over the limit');
  assert.match(h.rejected[0].message, /Nothing was checked/, 'and that nothing was checked');
});

test('files that together stay at or under the cap are not refused for size', () => {
  const a = 'a'.repeat(HALF - 10), b = 'b'.repeat(HALF - 10);
  const h = health();
  loadFiles({ p: { maxRows: 1000 }, input: { settlements: [a, b] }, health: h });
  assert.equal(h.rejected.filter((x) => x.error === 'TOO_LARGE').length, 0);
});
