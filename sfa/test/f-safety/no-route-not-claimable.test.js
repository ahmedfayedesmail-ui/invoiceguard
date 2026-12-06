// Behaviour pinned here: a finding on a store with no verified filing route (routes.js) is not claimable even when its figure is clean and the
// Fee Preview covers it. It reads needs review, keeps the reason as hold data, is in no claimable total and gets no filing file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { applyGate } from '../../src/gate/apply.js';
import { runAudit } from '../../src/engine.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { FAULTS } from '../d-report/d-helpers.js';

const AT = '2026-12-01T05:00:00.000Z';
const run = (mk, cur = 'EUR') => {
  const g = generate({ seed: 41, periodDays: 56, faults: FAULTS, marketplace: mk.includes('Amazon.com (') ? mk : mk + ' (SYNTHETIC)', currency: cur });
  const sources = g.files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })).concat([{ source: 'fee_preview', fileName: 'fee-preview.txt', text: g.feePreview }]);
  return { report: runAudit({ settlements: g.files, feePreview: g.feePreview }), sources };
};

test('control: the verified US store with a covering Fee Preview is still claimable', () => {
  const { report } = run('Amazon.com', 'USD');
  const d1 = report.findings.find((f) => f.rule === 'D1');
  assert.equal(d1.claimState, 'claimable');
  assert.ok(report.totals.byCurrency.USD.claimable.minor > 0);
});

for (const [label, mk, cur] of [['lookalike NotAmazon.com', 'NotAmazon.com', 'USD'], ['lookalike evil-amazon.com', 'evil-amazon.com', 'USD'], ['a URL naming amazon.com', 'https://evil.example/amazon.com', 'USD'], ['Amazon.com with a zero-width space', 'Amazon.c\u200bom', 'USD'], ['Amazon.com.evil.example', 'Amazon.com.evil.example', 'USD'], ['ES', 'Amazon.es', 'EUR'], ['DE', 'Amazon.de', 'EUR'], ['FR', 'Amazon.fr', 'EUR'], ['IT', 'Amazon.it', 'EUR'], ['UK', 'Amazon.co.uk', 'GBP'], ['NL', 'Amazon.nl', 'EUR'], ['SE', 'Amazon.se', 'SEK'], ['PL', 'Amazon.pl', 'PLN'], ['unknown store', 'Zorbmart', 'EUR']]) {
  test(`no verified route (${label}): a clean D1 with a covering Fee Preview reads needs review, in no claimable total, with no filing file`, async () => {
    const { report, sources } = run(mk, cur);
    const d1 = report.findings.find((f) => f.rule === 'D1');
    assert.ok(d1, 'D1 present');
    assert.equal(d1.claimState, 'needs_review');
    assert.equal(d1.claimable, false);
    assert.ok(d1.claimHold.some((h) => h.code === 'HELD_NO_ROUTE'), 'the reason is kept as hold data');
    assert.ok((d1.reasons ?? []).some((r) => r.code === 'HELD_NO_ROUTE'));
    const t = report.totals.byCurrency[cur];
    assert.equal(t?.claimable?.minor ?? 0, 0, 'claimable total is empty');
    assert.ok((t?.needsReview?.minor ?? 0) > 0, 'the amount sits in needs review');
    const names = readZip((await buildBundle(report, { generatedAt: AT, sources })).zip).map((e) => e.name);
    assert.ok(!names.some((n) => /^case-text-|^submission-/.test(n)), 'no filing file: ' + names.join(','));
  });
}

// A bare code in the file's marketplace column is not a store name, and a Fee Preview row must name the store it covers.
const usRun = (mutate) => {
  const g = generate({ seed: 41, periodDays: 56, faults: FAULTS, marketplace: 'Amazon.com (SYNTHETIC)', currency: 'USD' });
  const m = mutate(g);
  return runAudit({ settlements: m.files, feePreview: m.feePreview }).findings.find((f) => f.rule === 'D1');
};
const blankStore = (p) => p.split('\n').map((l, i) => { if (i === 0 || !l.trim()) return l; const c = l.split('\t'); c[3] = ''; return c.join('\t'); }).join('\n');
for (const bare of ['US', 'us']) test(`a bare "${bare}" in the file's marketplace column is not a verified store, even with a Fee Preview that leaves its store column blank`, () => {
  const d1 = usRun((g) => ({ files: g.files.map((t) => t.replaceAll('Amazon.com (SYNTHETIC)', bare)), feePreview: blankStore(g.feePreview) }));
  assert.equal(d1.claimState, 'needs_review'); assert.equal(d1.claimable, false); // held either way: the preview names no store, and the file names no store we know
});
test('a Fee Preview row with a blank store column does not release the hold', () => {
  const d1 = usRun((g) => ({ files: g.files, feePreview: blankStore(g.feePreview) }));
  assert.equal(d1.claimState, 'needs_review'); assert.ok(d1.claimHold.some((h) => h.code === 'HELD_CLAIM_REPORT_MISSING'), JSON.stringify(d1.claimHold.map((h) => h.code)));
});
for (const spelling of ['Amazon.com.', ' amazon.COM ', 'www.amazon.com', 'Amazon.com (synthetic)']) test(`benign spelling ${JSON.stringify(spelling)} still reads as the US store`, () => {
  const d1 = usRun((g) => ({ files: g.files.map((t) => t.replaceAll('Amazon.com (SYNTHETIC)', spelling)), feePreview: g.feePreview.replaceAll('Amazon.com', spelling.trim()) }));
  assert.equal(d1.claimState, 'claimable', JSON.stringify(d1.claimHold));
});

test('gate level: a bare code in the marketplace field is not a verified store; the store name is', () => {
  const mk = (id, marketplace) => ({ id, rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', marketplace, refs: [], refsFiles: [], confidence: 'depends on your numbers' });
  const findings = [mk('name', 'Amazon.com'), mk('bare', 'US'), mk('lower', 'us'), mk('blank', ''), mk('none', undefined)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(by.name.claimState, 'claimable');
  for (const id of ['bare', 'lower', 'blank', 'none']) { assert.equal(by[id].claimState, 'needs_review', id); assert.ok(by[id].reasons.some((r) => r.code === 'HELD_NO_ROUTE'), id); }
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 300);
});
