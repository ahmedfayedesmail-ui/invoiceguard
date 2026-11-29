// Every performance bug found becomes a bound here. Bounds are ~20-30x the 1-core reference measurement so a slow machine passes,
// while a return to quadratic behaviour (minutes at these sizes) fails. Each test names the bug it guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { parseSettlement } from '../../src/parse.js';
import { synth } from '../../tools/bench/synth.js';
const timed = (f) => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };
const N = 100_000;
for (const [profile, bug] of [['oneSku', 'all rows in one SKU: per-SKU work must be linear (quadratic median took 7.8 s at 100k in an earlier version)'], ['oneSeries', 'all rows one fee series: segmentation windows and sorting must stay near-linear'], ['manyMkts', 'hundreds of marketplaces: per-marketplace grouping must not rescan rows'], ['manySkus', 'tens of thousands of SKUs: per-SKU series bookkeeping must be linear'], ['longSkus', 'long SKU strings: keys built per row must not make memory or time explode'], ['mixed', 'ordinary mix']]) {
  test(`100k rows, ${profile}: audited within 30 s (${bug})`, () => { const text = synth(N, profile); const [r, ms] = timed(() => runAudit({ settlements: [text] })); assert.equal(r.ok, true); assert.ok(ms < 30000, `${profile}: ${Math.round(ms)} ms`); });
}
test('wide rows (400 extra columns, 20k rows): parse is linear in bytes, within 30 s', () => { const text = synth(20_000, 'wideCols'); const [p, ms] = timed(() => parseSettlement(text)); assert.equal(p.ok, true); assert.ok(ms < 30000, Math.round(ms) + ' ms'); });
test('parse time scales about linearly: 4x the rows costs under 12x the time (a quadratic step would cost 16x)', () => {
  const a = synth(25_000, 'oneSku'), b = synth(100_000, 'oneSku'); parseSettlement(a); // warm up
  const [, ta] = timed(() => parseSettlement(a)); const [, tb] = timed(() => parseSettlement(b)); assert.ok(tb < Math.max(ta, 20) * 12, `25k: ${Math.round(ta)} ms, 100k: ${Math.round(tb)} ms`);
});
test('audit time scales about linearly: 4x the rows costs under 12x the time', () => {
  const a = synth(25_000, 'oneSeries'), b = synth(100_000, 'oneSeries'); runAudit({ settlements: [a] });
  const [, ta] = timed(() => runAudit({ settlements: [a] })); const [, tb] = timed(() => runAudit({ settlements: [b] })); assert.ok(tb < Math.max(ta, 20) * 12, `25k: ${Math.round(ta)} ms, 100k: ${Math.round(tb)} ms`);
});
