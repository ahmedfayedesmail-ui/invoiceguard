// Behaviour pinned here: a finding held for evidence is shown as "needs review" with its specific hold reason; its amount is excluded from
// claimable totals; no filing file or claim text is created for it; the hold reason is kept as separate data; a finding is "claimable" only
// once the applied fees are verified, the required evidence is present and a documented, usable filing route exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { FAULTS } from '../d-report/d-helpers.js';

const GEN_AT = '2026-12-01T05:00:00.000Z';
const US_PREVIEW = (g) => g.feePreview.replaceAll('Amazon.es', 'Amazon.com');
const gen = () => generate({ seed: 41, periodDays: 56, faults: FAULTS, marketplace: 'Amazon.com (SYNTHETIC)' });
const build = (withPreview, previewText) => {
  const g = gen();
  const fp = previewText ?? (withPreview ? US_PREVIEW(g) : null);
  const input = fp != null ? { settlements: g.files, feePreview: fp } : { settlements: g.files };
  const report = runAudit(input);
  const sources = g.files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text }))
    .concat(fp != null ? [{ source: 'fee_preview', fileName: 'fee-preview.txt', text: fp }] : []);
  return { report, sources };
};

test('held: with no fee report the US D1 finding is needs_review, not claimable, and names what unlocks it', () => {
  const { report } = build(false);
  const d1 = report.findings.find((f) => f.rule === 'D1');
  assert.ok(d1, 'fixture must produce a D1 finding');
  assert.equal(d1.claimState, 'needs_review', 'a claim missing its required report cannot read as claimable');
  assert.equal(d1.claimable, false);
  const codes = (d1.reasons ?? []).map((r) => r.code);
  assert.ok(codes.includes('HELD_CLAIM_REPORT_MISSING'), 'the hold reason is kept as its own data: ' + codes.join(','));
  assert.ok((d1.money ?? 0) > 0, 'the figure stays visible on the finding');
});

test('held: the held figure is in no claimable total', () => {
  const { report } = build(false);
  const t = report.totals ?? {};
  const cur = Object.keys(t.byCurrency ?? {})[0];
  assert.equal(t.byCurrency?.[cur]?.claimable?.minor ?? 0, 0, 'claimable must be 0 when its only finding is held');
  assert.ok((t.byCurrency?.[cur]?.needsReview?.minor ?? 0) > 0, 'the figure moved to the needs-review bucket');
});

test('held: no filing file is written for the held finding (other findings keep theirs)', async () => {
  const { report, sources } = build(false);
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
  const json = JSON.parse(new TextDecoder().decode(ents.find((e) => e.name === 'report.json').bytes));
  const d1 = json.findings.find((f) => f.rule === 'D1');
  assert.ok(d1, 'D1 in report.json');
  const names = ents.map((e) => e.name);
  assert.ok(!names.includes(`case-text-${d1.rank}.txt`), 'no paste-ready claim text for the held finding: ' + names.join(','));
  assert.ok(!names.includes(`submission-${d1.rank}.csv`), 'no submission file for the held finding');
});

test('held: loading the fee report lifts the hold and the finding is claimable again', async () => {
  const { report, sources } = build(true);
  const d1 = report.findings.find((f) => f.rule === 'D1');
  assert.equal(d1.claimState, 'claimable');
  const codes = (d1.reasons ?? []).map((r) => r.code);
  assert.ok(!codes.includes('HELD_CLAIM_REPORT_MISSING'), 'the hold must not be claimed when the report it names is loaded: ' + codes.join(','));
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
  assert.ok(ents.some((e) => /^case-text-/.test(e.name)), 'a claimable finding on a verified store still gets its case text');
});

// A Fee Preview that is present but does not give THIS finding's measurements releases nothing (QA red 1, security P1).
const d1State = (previewText) => { const { report } = build(false, previewText); const d1 = report.findings.find((f) => f.rule === 'D1'); return { d1, report }; };
const HEAD = () => gen().feePreview.split('\n')[0];
const usable = () => US_PREVIEW(gen());
for (const [name, mk] of [
  ['empty string', () => ''],
  ['text that is not a fee report', () => 'hello'],
  ['header only', () => HEAD() + '\n'],
  ['a different SKU only', () => usable().replaceAll('SYN-SKU-', 'OTHER-SKU-')],
  ['a different store for the SKU', () => usable().replaceAll('Amazon.com', 'Amazon.de')],
  ['a different currency for the SKU', () => usable().replaceAll('\tEUR\t', '\tGBP\t')],
  ['the SKU row without dimensions or weight', () => usable().split('\n').map((l, i) => (i === 0 ? l : l.replace(/\t[\d.]+\tcentimeters\t[\d.]+\tkilograms\t/, '\t\t\t\t\t'))).join('\n')],
  ['the SKU twice with different measurements (ambiguous)', () => { const L = usable().split('\n'); return [...L, L.find((l) => l.startsWith('SYN-SKU-002')).replace('25.0', '90.0')].join('\n'); }],
  ['a row whose dimensions and weight are all zero', () => usable().split('\n').map((l, i) => (i === 0 ? l : l.replace(/\t25\.0\t17\.0\t7\.0\tcentimeters\t0\.50\tkilograms\t/, '\t0\t0\t0\tcentimeters\t0\tkilograms\t'))).join('\n')],
  ['a row whose store is a single letter (substring of the marketplace)', () => usable().replaceAll('Amazon.com', 'a')],
  ['a row whose store is a dot', () => usable().replaceAll('Amazon.com', '.')],
  ['a prototype-key SKU', () => HEAD() + '\n__proto__\tX\tB\tAmazon.com\t1\t1\t1\t1\tcentimeters\t1\tkilograms\tEUR\t1\tB\t1\tN\n'],
]) {
  test(`held stays held: a Fee Preview that is ${name} does not release the hold`, async () => {
    const { d1, report } = d1State(mk());
    assert.ok(d1, 'D1 present');
    assert.equal(d1.claimState, 'needs_review');
    assert.ok(d1.claimHold.length > 0 && (d1.reasons ?? []).some((r) => r.code === 'HELD_CLAIM_REPORT_MISSING'));
    assert.equal(report.totals.byCurrency[d1.currency]?.claimable?.minor ?? 0, 0);
  });
}
test('held stays held: a duplicate-header Fee Preview does not release the hold', () => {
  const t = usable().split('\n'); t[0] = t[0] + '\tsku';
  assert.equal(d1State(t.join('\n')).d1.claimState, 'needs_review');
});
test('a usable Fee Preview releases only the findings whose own SKU it covers', () => {
  const { d1 } = d1State(usable());
  assert.equal(d1.claimState, 'claimable');
});

test('held: no ask, route, window, paste text or route label is printed for the held finding in report.md, next-steps.csv, findings.csv or evidence', async () => {
  const { report, sources } = build(false);
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
  const txt = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const md = txt('report.md');
  const sec = md.slice(md.indexOf('SYN-SKU-002'), md.indexOf('SYN-SKU-002') + 6000).split('\n## ')[0];
  for (const bad of [/ask Seller Support to check the fulfilment fee/i, /Where to open this claim/, /type "remeasure"/, /published requirements/, /Claim window as the research/, /Amazon's own route/]) assert.ok(!bad.test(sec), 'report.md held section leaks: ' + bad);
  const rows = txt('next-steps.csv').split('\n').filter((l) => /,D1,/.test(l));
  assert.ok(rows.length >= 1);
  for (const r of rows) { assert.ok(/needs_review/.test(r)); assert.ok(!/Seller Support|remeasure|Where to open/i.test(r), 'next-steps row asks or routes: ' + r.slice(0, 200)); }
  const fr = txt('findings.csv').split('\n').filter((l) => /,D1,/.test(l));
  for (const r of fr) assert.ok(!/Route stated in the Amazon pages/.test(r), 'route label on a held finding');
  const jf = JSON.parse(txt('report.json')).findings.find((f) => f.rule === 'D1');
  assert.equal(jf.nextStep.paste, ''); assert.equal(jf.nextStep.hasRoute, false); assert.equal(jf.routeStatus, 'held');
  for (const e of ents) if (/^evidence-\d+\.csv$|^evidence-/.test(e.name) && e.name.endsWith('.txt')) assert.ok(!/Where to open this claim/.test(new TextDecoder().decode(e.bytes)));
});

// Window conflict: no shipped engine rule produces deadline.conflict today (only the claim-windows data can say "conflict", and no rule is mapped to
// that pack), so this is pinned at the derive step with a finding that carries one. It is NOT an end-to-end audit fixture.
import { deriveClaimHolds } from '../../src/engine/derive/claim-holds.js';
test('window conflict: a finding that carries two disagreeing windows is held even when the Fee Preview covers it', () => {
  const f = { rule: 'D1', sku: 'S', marketplace: 'Amazon.com', currency: 'USD', claimState: 'claimable', deadline: { conflict: { a: { window: '60 days', source: 'source A' }, b: { window: '90 days', source: 'source B' } } } };
  const preview = { ok: true, rows: [{ sku: 'S', store: 'Amazon.com', currency: 'USD', hasDims: true, hasWeight: true, longest: 1, median: 1, shortest: 1, weight: 1 }], ambiguousKeys: [] };
  const c = { findings: [f], preview, input: { feePreview: 'x' }, health: { dataQuality: [] } };
  deriveClaimHolds(c);
  assert.deepEqual(f.claimHold.map((h) => h.code), ['HELD_CLAIM_WINDOW_CONFLICT']);
});
