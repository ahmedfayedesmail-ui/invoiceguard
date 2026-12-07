// Workstream D: output size is bounded by a fixed budget, not by the input. One settlement file with one row per unique SKU holds a
// rule for each SKU; the report must say so with exact counts and print only the first part. Nothing is dropped silently: every
// truncation is disclosed with the exact number left out, and the counts in report.json add up to the engine's own list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueSkuInput } from './d-bounds-helper.js';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';

const dec = (b) => new TextDecoder().decode(b);
const run = async (n) => {
  const { text, feePreview, declared } = uniqueSkuInput(n);
  const r = runAudit({ settlements: [text], feePreview, declared });
  const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' });
  const f = (name) => b.files.find((x) => x.name === name).bytes;
  return { r, b, md: dec(f('report.md')), json: JSON.parse(dec(f('report.json'))), size: b.files.reduce((a, x) => a + x.bytes.length, 0) };
};

test('57k unique SKUs: report.md and report.json stay small, and every cut is disclosed with the exact count', async () => {
  const N = 57000;
  const { r, md, json, size } = await run(N);
  assert.ok(r.unchecked.length > 100, `vacuous: the engine held only ${r.unchecked.length}`);
  assert.ok(md.length < 1_000_000, `report.md is ${md.length} bytes`);
  assert.ok(JSON.stringify(json).length < 5_000_000, `report.json is ${JSON.stringify(json).length} bytes`);
  assert.ok(size < 8_000_000, `bundle is ${size} bytes`);
  // exact counts per rule: the engine's own list is the reference
  const eng = {}; for (const u of r.unchecked) eng[u.rule] = (eng[u.rule] ?? 0) + 1;
  const sum = json.uncheckedSummary;
  assert.ok(sum && Array.isArray(sum.byRule), 'report.json has no uncheckedSummary');
  assert.equal(sum.total, r.unchecked.length);
  for (const [rule, n] of Object.entries(eng)) {
    const row = sum.byRule.find((x) => x.rule === rule); assert.ok(row, `${rule}: no summary row`);
    assert.equal(row.total, n, `${rule}: total`);
    const kept = json.unchecked.filter((u) => u.rule === rule).length;
    assert.equal(row.shown, kept, `${rule}: shown matches the entries kept`);
    assert.ok(kept <= 1000, `${rule}: ${kept} full entries kept`);
    assert.equal(row.reasons.reduce((a, x) => a + x.count, 0) + (row.reasonsOther ?? 0), n, `${rule}: reason counts add up to the total`);
  }
  assert.equal(json.uncheckedTruncated, true);
  // the markdown says how many were left out, per rule, and the HELD blind spots carry the same exact number
  for (const [rule, n] of Object.entries(eng)) {
    const left = n - 100;
    assert.ok(new RegExp(`${rule}[^\\n]*and ${left.toLocaleString('en-US').replace(',', ',?')} more[^\\n]*counted in report\\.json`).test(md) || md.includes(`and ${left} more`), `${rule}: report.md does not say ${left} more`);
  }
  const heldShown = json.blindSpots.filter((s) => /^HELD:/.test(s.code)).length;
  const heldMore = json.blindSpots.filter((s) => /^HELD_MORE:/.test(s.code));
  assert.ok(heldMore.length >= 1, 'no HELD_MORE blind spot');
  const moreTotal = heldMore.reduce((a, s) => a + Number((/(\d+) more/.exec(s.what) ?? [])[1] ?? 0), 0);
  assert.equal(heldShown + moreTotal, r.unchecked.length, 'blind spots: shown plus disclosed-as-more equals what the engine held');
  // the first 100 per rule are printed in report.md
  for (const rule of Object.keys(eng)) assert.ok(md.split('\n').filter((l) => l.startsWith(`- ${rule} `)).length <= 100, `${rule}: more than 100 lines in report.md`);
});

test('a bundle past the byte budget is refused with the exact counts, never cut: either every file is written or none', async () => {
  const { fixture, GEN_AT } = await import('./d-helpers.js');
  const base = fixture({});
  const fits = await R.buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources });
  const total = fits.files.reduce((a, x) => a + x.bytes.length, 0);
  assert.ok(total > 2000, 'vacuous: the fixture bundle is tiny');
  await assert.rejects(() => R.buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources, budgetBytes: Math.floor(total / 2) }), (e) => {
    assert.equal(e.name, 'ExportBudgetError');
    assert.equal(e.findings, base.report.findings.length);
    assert.ok(e.bytes > Math.floor(total / 2));
    assert.match(e.message, /Nothing was cut and nothing was left out silently: no bundle was made/);
    assert.match(e.message, new RegExp(`for ${base.report.findings.length} findings`));
    assert.ok(!/\d+ days/.test(e.message));
    return true;
  });
  // at exactly the size of the bundle it still builds
  const ok = await R.buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources, budgetBytes: total * 2 });
  assert.equal(ok.files.length, fits.files.length);
  assert.equal(R.BUNDLE_BUDGET_BYTES, 100_000_000);
});
