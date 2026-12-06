// Red team B5 (53b7278). load.js:230-231 states the rule - a part of a split settlement is never given another file's
// total as its own expectation - and nothing asserted it: mutating load.js:233 so each part gets the combined total as its
// own `expected` left F12a, F12i, F12p, F12k and F12l green. F12p is the home for it because its two files state 85.00 and
// 82.50, so "its own total" and "the combined total" are different readings there.
//
// This lives here rather than as a key inside F12p because test/a-engine/redteam/scenarios.mjs is the red team's file and
// test/a-engine/redteam-pin.test.js pins its digest: a product-side edit of that file would make PINNED a digest of
// something we edited. The fixture is still F12p's own build(), so the two readings are the ones the red team named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from '../a-engine/redteam/scenarios.mjs';
import { runAudit } from '../../src/index.js';

const r2 = (n) => Math.round(n * 100) / 100;
const f12p = SCENARIOS.find((s) => s.id === 'F12p');
// The total each file states for itself: the total-amount cell of its summary row (column 5 of the Flat File V2 header).
const statedOf = (text) => Number(String(text).split('\n')[1].split('\t')[4]);

test('B5 each part of a split keeps its own stated total as its expected, and statedBy names each file\'s own figure', () => {
  assert.ok(f12p, 'F12p is in the red team scenarios');
  const { settlements } = f12p.build();
  const stated = settlements.map(statedOf);
  assert.deepEqual(stated, [85, 82.5], 'F12p\'s two files state 85.00 and 82.50');
  const combined = r2(stated[0] + stated[1]);
  assert.equal(combined, 167.5, 'the combined total is the reading a part must never be given');

  const r = runAudit(f12p.build());
  const parts = (r.health?.files ?? []).flatMap((f) => (f.reconcile ?? []).map((x) => ({ ...x, file: f.file }))).filter((x) => String(x.settlementId) === '9001').sort((a, b) => a.file - b.file);
  assert.equal(parts.length, 2, 'both parts are in the report');

  // (1) expected is what THIS part stated, never the combined figure.
  assert.deepEqual(parts.map((x) => r2(x.expected)), stated, 'each part\'s expected is its own stated total');
  assert.ok(parts.every((x) => r2(x.expected) !== combined), 'no part carries the combined total as its own expectation');
  // (2) actual is the part's own rows, never the combined figure either.
  assert.deepEqual(parts.map((x) => r2(x.actual)), stated, 'each part\'s actual is its own rows');
  // (3) statedBy names each file's own figure, beside the file it came from.
  for (const part of parts) {
    assert.ok(Array.isArray(part.statedBy) && part.statedBy.length === 2, `settlement ${part.settlementId} carries what each file stated`);
    assert.deepEqual(part.statedBy.map((b) => [b.file, r2(b.stated)]), [[1, stated[0]], [2, stated[1]]], 'statedBy names each file\'s own figure, in file order');
  }
});
