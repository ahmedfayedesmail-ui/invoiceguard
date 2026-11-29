// F12c / F12d: partly overlapping files count each order line once; different orders with equal amounts stay separate. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const fees = [...rep(3, 6), ...rep(3.5, 12)]; // truth: 12 orders at the new level, +0.50 each = 6.00 over 12 units
const all = run(fees, 'DUP-SKU', 0, 1);
const slice = (a, b) => all.slice(a * 2, b * 2); // two rows per order
const d1 = (r) => (r.findings || []).filter((f) => f.rule === 'D1');
const money = (r) => Math.round(d1(r).reduce((s, f) => s + (f.money ?? 0), 0) * 100) / 100;

test('F12c: files that share 3 of 7 order lines (under 50%) give the true 6.00 over 12 units', () => {
  const r = runAudit({ settlements: [tsv(slice(0, 14), { sid: '1' }), tsv(slice(11, 18), { sid: '2' })] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(money(r), 6);
  assert.equal(d1(r).reduce((s, f) => s + (f.units ?? 0), 0), 12);
  assert.ok(r.dataQuality.some((x) => /counted once/.test(x)), r.dataQuality.join(' | '));
});
test('F12c control: the same files with no overlap give the same 6.00', () => {
  const r = runAudit({ settlements: [tsv(slice(0, 14), { sid: '1' }), tsv(slice(14, 18), { sid: '2' })] });
  assert.equal(money(r), 6);
  assert.ok(!r.dataQuality.some((x) => /counted once/.test(x)));
});
test('F12d: different order ids with identical sku, dates and amounts are separate orders, nothing is merged', () => {
  const other = run(fees, 'DUP-SKU', 500, 1);
  const r = runAudit({ settlements: [tsv(all.slice(0, 20), { sid: '1' }), tsv(other.slice(0, 20), { sid: '2' })] });
  assert.ok(!r.dataQuality.some((x) => /counted once/.test(x)));
  assert.notEqual(r.error, 'DUPLICATE_UPLOAD');
  const rows = r.health.files.reduce((n, f) => n + f.rows, 0);
  assert.equal(rows, 40);
});
test('F12e: the same settlement id in two files with different content is not merged by dedupe (reliability refusal stays)', () => {
  const a = tsv(slice(0, 8), { sid: '7', total: 999 }), b = tsv(slice(6, 12), { sid: '7', total: 999 });
  const r = runAudit({ settlements: [a, b] });
  assert.equal(r.reliable, false);
});

test('F18: baseline in file A (summary does not add up), new level in file B (reconciles): nothing is claimable, state unreliable_file, baseline rows cited', () => {
  const fe = [...rep(3, 6), ...rep(3.5, 8)]; const L = run(fe, 'BASE-SKU', 0, 1);
  const a = tsv(L.slice(0, 12), { sid: '1', total: 12345 }); // wrong stated total
  const b = tsv(L.slice(12), { sid: '2' }); // reconciles
  const r = runAudit({ settlements: [a, b] });
  const f = r.findings.filter((x) => x.rule === 'D1');
  assert.ok(f.length >= 1);
  for (const x of f) {
    assert.equal(x.claimState, 'unreliable_file'); assert.equal(x.claimable, false);
    assert.ok(x.reasons.some((z) => z.code === 'UNRELIABLE_FILE'));
    assert.ok(x.baselineRefs.length > 0 && x.baselineRefs.some((q) => q.file === 0));
  }
  assert.equal((r.totals.byCurrency.EUR?.claimable.ready.minor ?? 0), 0);
});
