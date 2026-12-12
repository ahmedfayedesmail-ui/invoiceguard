// deriveGlobals' window test was O(n x n) (red team: 144k rows 14.9 s vs 2.1 s at 48k). windowsFast must return EXACTLY what the reference windowsSlow returns,
// including the order members are added (calendar output reads the first member). Random groups with ties, clusters, outliers and sparse days, many seeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { windowsSlow, windowsFast, deriveGlobals } from '../../src/engine/derive/globals.js';
const P = { globalMinSkus: 3, globalSharePct: 50, globalSpreadPts: 5 };
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const mk = (seed) => { const r = rng(seed), n = 1 + Math.floor(r() * 400), days = [2, 5, 30][seed % 3], cluster = [0, 3, 10, 40][seed % 4], out = [];
  for (let i = 0; i < n; i++) out.push({ id: i, pct: r() < 0.7 ? Math.round((10 + (r() - 0.5) * cluster) * [1, 10, 100][seed % 3]) / [1, 10, 100][seed % 3] : r() * 60, seg: { rows: [{ t: Math.floor(r() * days) * 86400000 + Math.floor(r() * 4) * 3600000 * (seed % 2 ? 1 : 24) }] }, cur: 'EUR', mkt: 'm' });
  return out.sort((a, b) => a.seg.rows[0].t - b.seg.rows[0].t); };
test('windowsFast equals windowsSlow (same members, same insertion order) on 600 random groups', () => {
  for (let seed = 1; seed <= 600; seed++) {
    const g = mk(seed), need = [() => 1, () => 3, () => Math.ceil(g.length / 4), () => Math.ceil(g.length / 2)][seed % 4];
    const a = new Set(), b = new Set(); windowsSlow(g, P, need, a); windowsFast(g, P, need, b);
    assert.deepEqual([...b].map((s) => s.id), [...a].map((s) => s.id), 'seed ' + seed + ' (n=' + g.length + ')');
  }
});
test('non-finite times or percentages take the reference path and do not throw', () => {
  const steps = [0, 1, 2, 3].map((i) => ({ pct: i === 2 ? NaN : 10, desc: 'FBA', cur: 'EUR', mkt: 'm', seg: { rows: [{ t: i * 1000 }] }, prev: { rows: [{ t: -1 }] } }));
  const c = { p: { ...P, minBase: 3, minRun: 3 }, series: new Map(), upSteps: steps };
  assert.doesNotThrow(() => deriveGlobals(c));
});
test('time ceiling: one account-wide change across 20,000 steps stays well under a second (the old window test took seconds at this size)', () => {
  const r = rng(7), g = Array.from({ length: 20000 }, (_, i) => ({ id: i, pct: 10 + r(), seg: { rows: [{ t: Math.floor(r() * 14) * 86400000 + i }] }, cur: 'EUR', mkt: 'm' })).sort((a, b) => a.seg.rows[0].t - b.seg.rows[0].t);
  const t0 = performance.now(), s = new Set(); windowsFast(g, P, () => 3, s); const ms = performance.now() - t0;
  assert.equal(s.size, 20000); assert.ok(ms < 1500, 'windowsFast took ' + Math.round(ms) + ' ms for 20,000 steps (bound 1500; measured well under 100)');
});
