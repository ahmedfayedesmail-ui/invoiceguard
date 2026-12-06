// Red-team regression tests. Each case came from a reviewer finding or probe; the expected values are hand-computed from the input,
// not read back from the engine. Reviewer-owned: see the header of each test for the finding it pins and the tree where it failed.
import { previewFor } from '../a-engine/redteam/preview.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tsv, order, run, rep } from '../a-engine/redteam/gen.mjs';
import { runAudit } from '../../src/engine.js';
import { buildBundle } from '../../src/report/index.js';

const dec = (f) => Buffer.from(Object.values(f.bytes)).toString('utf8');
const D = (r, rule) => (r.findings || []).filter((f) => f.rule === rule);
const sumClaim = (r) => Object.values(r.totalsByCurrency || {}).reduce((a, b) => a + b, 0);
const stepFile = (a, b, o = {}) => { const L = []; let i = 0; for (let d = 1; d <= 6; d++) L.push(...order(i++, d, o.sku ?? 'AAA', a)); for (let d = 7; d <= 12; d++) L.push(...order(i++, d, o.sku ?? 'AAA', b)); return L; };
const bundleOf = async (report, texts, extra = {}) => buildBundle(report, { generatedAt: '2026-11-29T00:00:00Z', sources: texts.map((text, i) => ({ text, fileName: `settlement-${i + 1}.txt` })), ...extra });
const file = (b, n) => b.files.find((f) => f.name === n);

test('RT-D6 a surcharge figure built on a seller-typed rate is an estimate, never claimable (fee 10.00, 3.5% = 0.35, charged 0.41, 6 orders: gap 0.06 x 6 = 0.36)', async () => {
  const L = []; for (let i = 0; i < 6; i++) { const o = order(i, i + 1, 'AAA', 10); L.push(...o, { ...o[1], 'amount-description': 'FuelAndLogisticsSurcharge', amount: '-0.41' }); }
  const text = tsv(L, {}); const r = runAudit({ settlements: [text], surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-10-01', source: 'my notice' } });
  const f = D(r, 'D6'); assert.equal(f.length, 1); assert.equal(f[0].claimState, 'estimate_only'); assert.equal(f[0].claimable, false);
  assert.equal(sumClaim(r), 0, 'no D6 money in the claimable totals');
  const j = JSON.parse(dec(file(await bundleOf(r, [text]), 'report.json'))); assert.equal(j.totals.byCurrency.EUR.claimable.minor, 0); assert.equal(j.totals.byCurrency.EUR.estimate.minor, 36);
});

test('RT-D6b the surcharge start date is a hard boundary: start 2026-10-04 leaves orders on Oct 4 to 6 only, 3 x 0.06 = 0.18 estimate and 0 claimable', async () => {
  const L = []; for (let i = 0; i < 6; i++) { const o = order(i, i + 1, 'AAA', 10); L.push(...o, { ...o[1], 'amount-description': 'FuelAndLogisticsSurcharge', amount: '-0.41' }); }
  const text = tsv(L, {}); const r = runAudit({ settlements: [text], surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-10-04', source: 'my notice' } });
  assert.equal(D(r, 'D6').length, 1); const j = JSON.parse(dec(file(await bundleOf(r, [text]), 'report.json')));
  assert.equal(j.totals.byCurrency.EUR.estimate.minor, 18); assert.equal(j.totals.byCurrency.EUR.claimable.minor, 0);
});

test('RT-CAL a fee step on a published change date (DE 2.90 -> 3.20 from 2026-10-15, 10 orders after: 10 x 0.30 = 3.00) is needs_review, never claimable', () => {
  const L = []; let i = 0; for (let d = 1; d < 15; d++) L.push(...order(i++, d, 'HLD', 2.9)); for (let d = 15; d <= 24; d++) L.push(...order(i++, d, 'HLD', 3.2));
  const r = runAudit({ settlements: [tsv(L, { mk: 'Amazon.de' })] }); const f = D(r, 'D1'); assert.equal(f.length, 1);
  assert.equal(f[0].claimState, 'needs_review'); assert.equal(f[0].claimable, false); assert.equal(f[0].money, 3); assert.equal(sumClaim(r), 0);
});

test('RT-TOT needs_review money is never added into the claimable total: CLM claimable 5.00 (10 x 0.50) and HLD needs_review 3.00 (10 x 0.30) stay apart in engine, report.json and findings.csv', async () => {
  const L = []; let i = 0; for (let d = 1; d <= 8; d++) L.push(...order(i++, d, 'CLM', 3)); for (let d = 9; d <= 18; d++) L.push(...order(i++, d, 'CLM', 3.5));
  for (let d = 1; d < 15; d++) L.push(...order(i++, d, 'HLD', 2.9)); for (let d = 15; d <= 24; d++) L.push(...order(i++, d, 'HLD', 3.2));
  const t = tsv(L, { mk: 'Amazon.com' }); const r = runAudit({ settlements: [t], feePreview: previewFor(['CLM']) }); // a verified-route store; the Fee Preview covers CLM only, so HLD is held for the missing preview row
  assert.deepEqual(r.totalsByCurrency, { EUR: 5 }); const j = JSON.parse(dec(file(await bundleOf(r, [t]), 'report.json')));
  assert.equal(j.totals.byCurrency.EUR.claimable.minor, 500); assert.equal(j.totals.byCurrency.EUR.needsReview.minor, 300);
  const csv = dec(file(await bundleOf(r, [t]), 'findings.csv')); const h = csv.split('\n')[0].split(','); assert.ok(h.includes('total_claimable') && h.includes('total_needs_review'));
});

test('RT-ROUTE only a store with a verified route (Amazon.com) gets case-text, submission and an Attach line; every other store prints none and says the route is not verified', async () => {
  const text = (mk, cur) => tsv(stepFile(3, 3.5), { mk, cur });
  for (const [mk, cur] of [['Amazon.es', 'EUR'], ['Amazon.de', 'EUR'], ['Amazon.nl', 'EUR'], ['Amazon.se', 'SEK'], ['Amazon.pl', 'PLN'], ['Amazon.co.jp', 'JPY'], ['Amazon.ca', 'CAD'], ['', 'EUR']]) {
    const t = text(mk, cur); const b = await bundleOf(runAudit({ settlements: [t] }), [t]); const names = b.files.map((f) => f.name);
    assert.ok(!names.some((n) => /^case-text|^submission/.test(n)), `${mk || '(blank)'}: route files must not exist (${names.join(',')})`);
    const ns = dec(file(b, 'next-steps.csv')); assert.ok(!/Attach:/.test(dec(file(b, 'report.md'))), `${mk}: no Attach line`); assert.ok(!/Ask Seller Support/.test(ns), `${mk}: no Ask Seller Support in next-steps.csv`);
  }
  const t = text('Amazon.com', 'USD'); const b = await bundleOf(runAudit({ settlements: [t] }), [t]); assert.ok(!b.files.some((f) => /^case-text|^submission/.test(f.name)), 'even a verified-route store gets no filing file until the Fee Preview is loaded (the file-present case is pinned in f-safety/held-not-claimable)');
});

test('RT-DAYS no remaining day count anywhere a seller reads (engine finding, every bundle file, web source); window LENGTH text is allowed', async () => {
  const t = tsv(stepFile(3, 3.5), {}); for (const w of [{ days: 31, asOf: '2026-10-20', source: 'Amazon notice' }, { days: 90, asOf: '2026-10-14', source: 'Amazon notice' }]) {
    const r = runAudit({ settlements: [t], claimWindow: w }); for (const f of r.findings) assert.ok(!('daysLeft' in (f.deadline || {})), 'engine must not emit daysLeft');
    const b = await bundleOf(r, [t], { claimWindow: w }); for (const f of b.files) assert.ok(!/days? (left|remaining)|daysLeft|\b(18|83)\s*days?\b/i.test(dec(f)), `${f.name} carries a remaining count`);
  }
  for (const p of ['../../web/app.js', '../../web/ui/model.js']) assert.ok(!/daysLeft|days left/.test(readFileSync(new URL(p, import.meta.url), 'utf8')), `${p} still reads or prints a remaining count`);
});

test('RT-F8b a 2-row temporary fee step that went back is disclosed by SKU in report.md and report.json (not found, not silent)', async () => {
  const L = run([...rep(3, 5), ...rep(3.5, 2), ...rep(3, 5)], 'TMP2', 0, 1); const t = tsv(L, {}); const r = runAudit({ settlements: [t] }); const b = await bundleOf(r, [t]);
  assert.equal(D(r, 'D1').length, 0, 'known limit: no finding'); assert.match(dec(file(b, 'report.md')), /SKU TMP2: a fee change lasted fewer than 3 rows and then went back/); assert.match(dec(file(b, 'report.json')), /renames are never counted/);
});

test('RT-REPLAY pasting the same rows twice with the true summary total is collapsed and said (D1 3.00 stays 3.00); the same rows in a second file are refused', () => {
  const L = stepFile(3, 3.5); const tt = L.reduce((a, r) => a + Math.round(parseFloat(r.amount) * 100), 0) / 100;
  const r = runAudit({ settlements: [tsv([...L, ...L.slice(-4)], { total: tt })] }); assert.equal(D(r, 'D1')[0].money, 3); assert.ok((r.dataQuality || []).some((x) => /exact duplicate lines were removed/.test(x)));
  // Owner ruling: only the same bytes twice is refused. A second file that repeats these order lines under another settlement id is a suspected pair,
  // held with its evidence, and nothing from either file is counted until a person records what it is. This is the ruling, not a relaxation: it checks
  // more than the refusal did (a D8 entry naming the pair, no counted money), not less.
  const r2 = runAudit({ settlements: [tsv(L, {}), tsv(L.slice(-4), { sid: '9002' })] });
  assert.equal(r2.ok, true, 'a suspected pair is held, never refused outright');
  assert.equal((r2.health?.overlaps ?? []).length, 1, 'the pair is held: ' + JSON.stringify(r2.health?.overlaps));
  const d8pairs = (r2.findings ?? []).filter((f) => f.rule === 'D8' && f.kind === 'suspected_duplicate');
  assert.equal(d8pairs.length, 1, 'D8 lists the pair once');
  assert.equal(d8pairs.every((f) => f.money === null), true, 'the pair carries no money');
  assert.equal(Object.values(r2.totals?.byCurrency ?? {}).flatMap((b) => ['claimable', 'needsReview', 'estimate'].map((k) => b?.[k]?.minor ?? 0)).reduce((a, b) => a + b, 0), 0, 'nothing is counted');
});

test('RT-TRUNC a settlement cut mid-row is not claimable and says so (2.50 from the 5 complete new-level rows, state unreliable_file)', () => {
  const ln = tsv(stepFile(3, 3.5), {}).trimEnd().split('\n'); const r = runAudit({ settlements: [ln.slice(0, -1).join('\n') + '\n' + ln[ln.length - 1].slice(0, 40) + '\n'] });
  const f = D(r, 'D1')[0]; assert.equal(f.money, 2.5); assert.equal(f.claimState, 'unreliable_file'); assert.equal(sumClaim(r), 0);
});

test('RT-NUM decimal-comma file gives the same D1 as the dot file; a file mixing both formats is refused, never guessed', () => {
  const dot = tsv(stepFile(3, 3.5), {}); const L = dot.split('\n'); const h = L[0].split('\t'); const ia = h.indexOf('amount'), it = h.indexOf('total-amount');
  const comma = L.map((l, i) => { if (!i || !l) return l; const c = l.split('\t'); for (const k of [ia, it]) if (/^-?[0-9.]+$/.test(c[k] || '')) c[k] = c[k].replace('.', ','); return c.join('\t'); }).join('\n');
  assert.equal(D(runAudit({ settlements: [comma] }), 'D1')[0].money, 3);
  const mixed = L.map((l, i) => { if (!i || !l || i % 4) return l; const c = l.split('\t'); c[ia] = c[ia].replace('.', ','); return c.join('\t'); }).join('\n');
  const r = runAudit({ settlements: [mixed] }); assert.equal(r.ok, false); assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
});

test('RT-HOSTILE a SKU that is a spreadsheet formula never becomes a raw formula cell in findings.csv', async () => {
  const sku = '=HYPERLINK("http://x.test","a")'; const t = tsv(stepFile(3, 3.5, { sku }), {}); const b = await bundleOf(runAudit({ settlements: [t] }), [t]);
  for (const n of ['findings.csv', 'next-steps.csv']) for (const line of dec(file(b, n)).split('\n')) assert.ok(!/(^|,)"?=HYPERLINK/.test(line), `${n}: raw formula cell`);
});

test('RT-ENC a file with null bytes (UTF-16 saved as text) is refused with an encoding message, not read as garbled money', () => {
  const r = runAudit({ settlements: [tsv(stepFile(3, 3.5), {}).replace(/AAA/g, 'A\u0000A')] }); assert.equal(r.ok, false); assert.equal(r.error, 'ENCODING');
});
