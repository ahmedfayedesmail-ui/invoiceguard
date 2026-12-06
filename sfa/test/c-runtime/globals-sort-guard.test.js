// windowsFast assumes the steps are sorted by time. If a later change to the sort breaks that, the fast path must not silently return different members: it falls back to windowsSlow.
// Test that failed before the guard: both cases below returned different members from windowsSlow on the reversed input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { windowsSlow, windowsFast } from '../../src/engine/derive/globals.js';
const P = { globalMinSkus: 3, globalSharePct: 50, globalSpreadPts: 5 };
const step = (id, day, pct) => ({ id, pct, seg: { rows: [{ t: day * 86400000 }] }, cur: 'EUR', mkt: 'm' });
const ids = (s) => [...s].map((x) => x.id);
test('windowsFast on steps NOT sorted by time returns exactly what windowsSlow returns', () => {
  const sorted = [step(0, 0, 10), step(1, 1, 10.5), step(2, 2, 11), step(3, 9, 10), step(4, 9, 10.2), step(5, 10, 10.1), step(6, 30, 50)];
  for (const g of [[...sorted].reverse(), [sorted[3], sorted[0], sorted[5], sorted[1], sorted[6], sorted[2], sorted[4]]]) {
    for (const need of [() => 1, () => 3]) { const a = new Set(), b = new Set(); windowsSlow(g, P, need, a); windowsFast(g, P, need, b); assert.deepEqual(ids(b), ids(a)); }
  }
});
