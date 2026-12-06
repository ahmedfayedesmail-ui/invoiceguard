// B5 packages: the client package, accounting CSVs and the client report. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from '../d-report/d-helpers.js';
import { readZip, sha256Hex, parseCsvLine, SourceBook } from '../../src/report/index.js';
import { makeExcerpt } from '../../src/package/excerpt.js';
import { buildClientPackage, PackageError, packageFileName } from '../../src/package/build.js';
import { decimalOf, accountingFindingsCsv, accountingTotalsCsv, FINDINGS_COLUMNS } from '../../src/package/accounting-csv.js';

const { report, sources, book } = fixture();
const ex = await makeExcerpt(report, book, { generatedAt: GEN_AT });
const dec = (b) => new TextDecoder().decode(b);
const base = { generatedAt: GEN_AT, clientRef: 'C014', period: '2026-10' };
const files = (p) => new Map(readZip(p.zip).map((e) => [e.name, dec(e.bytes)]));
const excerptPkg = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: ex });
const fullPkg = await buildClientPackage(report, { ...base, grade: 'full', excerpt: ex, dropped: sources.map((s) => ({ text: s.text })) });
const parse = (text, delim = ',') => { const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); const split = (l) => (delim === ',' ? parseCsvLine(l) : l.split(delim)); const h = split(lines[0]); return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [h[i], v]))); };

test('decimalOf is exact integer arithmetic: exponents 0, 2, 3, negatives, small values, decimal comma', () => {
  assert.equal(decimalOf(41595, 'EUR'), '415.95'); assert.equal(decimalOf(5, 'EUR'), '0.05'); assert.equal(decimalOf(-5, 'EUR'), '-0.05');
  assert.equal(decimalOf(1234, 'JPY'), '1234'); assert.equal(decimalOf(1234567, 'KWD'), '1234.567'); assert.equal(decimalOf(41595, 'EUR', ','), '415,95');
  assert.equal(decimalOf(null, 'EUR'), ''); assert.equal(decimalOf(1.5, 'EUR'), '');
});

test('the package holds the bundle files, the accountant files, and a manifest that matches every byte', async () => {
  const f = files(excerptPkg);
  for (const n of ['PACKAGE.txt', 'PACKAGE-MANIFEST.txt', 'client-report.md', 'client-report.html', 'accounting-findings.csv', 'accounting-totals.csv', 'MANIFEST.txt', 'findings.csv', 'report.json', 'evidence-1.csv']) assert.ok(f.has(n), n);
  const listed = new Map(); for (const l of f.get('PACKAGE-MANIFEST.txt').split('\n')) { const m = /^ {2}([0-9a-f]{64}) +\d+ +(\S+)$/.exec(l); if (m) listed.set(m[2], m[1]); }
  for (const e of readZip(excerptPkg.zip)) { if (e.name === 'PACKAGE-MANIFEST.txt') continue; assert.equal(await sha256Hex(e.bytes), listed.get(e.name), e.name); }
  assert.equal(listed.size, f.size - 1);
  for (const e of readZip(excerptPkg.zip)) assert.equal(e.method, 0, 'stored, not compressed');
});

test('excerpt and full packages carry byte-identical report files and differ only where the grade is stated', () => {
  const a = files(excerptPkg), b = files(fullPkg); const diff = [...a.keys()].filter((k) => a.get(k) !== b.get(k)).sort();
  assert.deepEqual(diff, ['PACKAGE-MANIFEST.txt', 'PACKAGE.txt', 'accounting-findings.csv', 'accounting-totals.csv', 'client-report.html', 'client-report.md']);
  assert.match(a.get('PACKAGE.txt'), /package grade: excerpt/); assert.match(b.get('PACKAGE.txt'), /package grade: full/);
  assert.match(a.get('PACKAGE.txt'), /load the original files again/); assert.doesNotMatch(b.get('PACKAGE.txt'), /load the original files again/);
});

test('the grade is stamped in every accountant file, and an excerpt is never described as the whole files', () => {
  for (const [g, p] of [['excerpt', excerptPkg], ['full', fullPkg]]) {
    const f = files(p);
    for (const r of parse(f.get('accounting-findings.csv'))) assert.equal(r.package_grade, g);
    for (const r of parse(f.get('accounting-totals.csv'))) assert.equal(r.package_grade, g);
    assert.match(f.get('client-report.md'), new RegExp(`Package grade: \\*\\*${g}\\*\\*`)); assert.match(f.get('client-report.html'), new RegExp(`Package grade: ${g}\\.`));
  }
  assert.match(files(excerptPkg).get('client-report.md'), /whole files were not loaded/); assert.doesNotMatch(files(fullPkg).get('client-report.md'), /whole files were not loaded/);
});

test('accounting-findings: minor units are integers, the decimal agrees with them, claimable rows add up to the totals file, estimates stay out of amount', () => {
  const f = files(fullPkg); const rows = parse(f.get('accounting-findings.csv')); const tot = parse(f.get('accounting-totals.csv'));
  assert.equal(rows.length, report.findings.length); assert.deepEqual(Object.keys(rows[0]), FINDINGS_COLUMNS);
  const sums = {};
  for (const r of rows) {
    if (r.amount_minor !== '') { assert.match(r.amount_minor, /^-?\d+$/); assert.equal(decimalOf(Number(r.amount_minor), r.currency), r.amount); assert.ok(['claimable', 'needs_review'].includes(r.amount_kind)); assert.ok(['claimable', 'needs_review'].includes(r.claim_state)); }
    else assert.equal(r.amount_kind, 'none');
    if (r.amount_kind === 'claimable') sums[r.currency] = (sums[r.currency] ?? 0) + Number(r.amount_minor);
    if (r.claim_state === 'listing_only' || r.claim_state === 'estimate_only') assert.equal(r.amount, '');
  }
  for (const t of tot.filter((x) => x.bucket === 'claimable')) assert.equal(Number(t.amount_minor), sums[t.currency] ?? 0);
  for (const cur of new Set(tot.map((t) => t.currency))) { const g = (b) => Number(tot.find((t) => t.currency === cur && t.bucket === b).amount_minor); assert.equal(g('claimable'), g('claimable_ready') + g('claimable_held') + g('claimable_past_window') + g('claimable_no_route_stated')); }
});

test('whole-file packages say which figures were rebuilt from cited rows; excerpt packages say a snapshot was used', () => {
  const full = parse(files(fullPkg).get('accounting-findings.csv')), part = parse(files(excerptPkg).get('accounting-findings.csv'));
  assert.ok(full.some((r) => r.figure_rebuilt_from === 'cited rows') || full.some((r) => r.figure_rebuilt_from !== 'no money figure'));
  assert.ok(part.some((r) => /snapshot/.test(r.figure_rebuilt_from)));
  assert.ok(!full.some((r) => /snapshot/.test(r.figure_rebuilt_from)));
});

test('locale es: BOM, semicolons, decimal comma, and the same minor units', () => {
  const opts = { book, generatedAt: GEN_AT, meta: { clientRef: 'C1', period: 'p', grade: 'full' } };
  const es = accountingFindingsCsv(report, { ...opts, locale: 'es' }), pl = accountingFindingsCsv(report, { ...opts, locale: 'plain' });
  assert.ok(es.startsWith('\uFEFF') && !pl.startsWith('\uFEFF')); assert.ok(es.split('\r\n')[0].includes(';'));
  const a = parse(es, ';'), b = parse(pl);
  assert.deepEqual(a.map((r) => r.amount_minor), b.map((r) => r.amount_minor));
  for (const r of a) if (r.amount) assert.match(r.amount, /^-?\d+,\d\d$/);
  const t = accountingTotalsCsv(report, { ...opts, locale: 'es' }); assert.ok(parse(t, ';').every((r) => /^-?\d+,\d\d$/.test(r.amount)));
});

test('a text cell that starts like a formula is neutralised in the accounting CSV (SKU, formula, reasons)', async () => {
  const hostile = JSON.parse(JSON.stringify(report)); hostile.findings[0].sku = '=HYPERLINK("http://x.invalid","a")'; hostile.findings[0].formula += ''; hostile.findings[1].formula = '@SUM(1+1)*cmd|calc ' + hostile.findings[1].formula;
  const csv = accountingFindingsCsv(hostile, { book, generatedAt: GEN_AT, meta: { clientRef: 'C1', period: 'p', grade: 'full' } });
  for (const line of csv.split('\r\n').slice(1)) for (const cell of parseCsvLine(line)) assert.doesNotMatch(cell, /^[=+@]/, cell.slice(0, 40));
  assert.ok(!/(^|,)=HYPERLINK/.test(csv));
});

test('multi-currency: one row per currency and bucket, never a cross-currency sum', async () => {
  const finding = (over) => ({ id: 'X', rule: 'D1', kind: 'sku_fee_step', title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits of this evidence', assumptions: [], refs: [{ source: 'settlement', file: 0, line: 2 }], refsTotal: 1, refsTruncated: false, claimState: 'claimable', sku: 'S', firstDay: '2026-09-10', ...over });
  const mixed = { schemaVersion: 2, ok: true, dataQuality: [], explained: [], unchecked: [], findings: [finding({ id: 'e1', currency: 'EUR', money: 1234.56, sku: 'S1' }), finding({ id: 'e2', currency: 'EUR', money: 0.44, sku: 'S2' }), finding({ id: 'j1', currency: 'JPY', money: 1234, sku: 'S3' }), finding({ id: 'e3', currency: 'EUR', money: 10, claimState: 'needs_review', sku: 'S4' })], health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, params: {} };
  const src = [{ source: 'settlement', fileName: 'settlement-1.txt', text: 'settlement-id\tamount\nSYN-SET-1\t-10.00\n' }];
  const p = await buildClientPackage(mixed, { ...base, grade: 'full', sources: src });
  const tot = parse(files(p).get('accounting-totals.csv'));
  const get = (cur, b) => tot.find((t) => t.currency === cur && t.bucket === b);
  assert.equal(get('EUR', 'claimable').amount_minor, '123500'); assert.equal(get('JPY', 'claimable').amount_minor, '1234'); assert.equal(get('JPY', 'claimable').amount, '1234');
  assert.equal(get('EUR', 'needs_review').amount_minor, '1000');
  assert.ok(!tot.some((t) => t.currency === '' || t.currency === 'ALL'));
  const rows = parse(files(p).get('accounting-findings.csv')); assert.deepEqual(rows.map((r) => r.currency), ['EUR', 'EUR', 'EUR', 'JPY']);
  assert.match(files(p).get('client-report.md'), /never added together/);
});

test('the client report has no verdict wording, no markup from typed names, and the html is inert', async () => {
  const BANNED = [/no (errors?|problems?|issues?|overcharges?|discrepanc\w+) (were |was )?(found|detected)/i, /fees? (are|were|is) (all )?(correct|accurate|right|fine)/i, /everything (checks? out|is (fine|correct|ok))/i, /all fees? (are |were )?(verified|checked|correct)/i, /(looks?|is|are) (all )?(good|clean|correct)\b/i, /nothing (is )?wrong/i, /worth (chasing|pursuing)/i, /(no|0) (issues|errors)\b/i];
  const p = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: ex, clientName: 'Acme <script>alert(1)</script> [x](http://evil.invalid)', preparedBy: '"><img src=x onerror=alert(1)>', officeName: 'Gestoría <b>&</b>' });
  const f = files(p);
  for (const n of ['client-report.md', 'client-report.html', 'PACKAGE.txt']) for (const re of BANNED) assert.doesNotMatch(f.get(n), re, n);
  const html = f.get('client-report.html');
  const tags = new Set([...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)/g)].map((m) => m[1].toLowerCase()));
  assert.deepEqual([...tags].filter((t) => !['html', 'head', 'meta', 'title', 'style', 'body', 'h1', 'h2', 'h3', 'p', 'br', 'strong', 'ul', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code'].includes(t)), [], 'only inert tags');
  assert.ok(![...html.matchAll(/<[^>]*>/g)].some((m) => /\son\w+\s*=|javascript:|\bsrc=|\bhref=/i.test(m[0])), 'no attribute can run or fetch');
  assert.match(html, /Content-Security-Policy/); assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(f.get('client-report.md'), /<script|<img|\]\(http/);
  assert.equal((await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: ex })).fileName, 'sfa-package-C014-2026-10-excerpt.zip');
});

test('a client name never reaches a file name; a name used as the reference is refused', async () => {
  for (const ref of ['Acme Consulting SL', '../x', 'a'.repeat(25), '', 'C1;rm', 'Ünï']) await assert.rejects(() => buildClientPackage(report, { ...base, clientRef: ref, grade: 'excerpt', excerpt: ex }), (e) => e instanceof PackageError && e.code === 'BAD_CLIENT_REF', JSON.stringify(ref));
  for (const per of ['', '../../etc', 'x'.repeat(30), '<b>']) await assert.rejects(() => buildClientPackage(report, { ...base, period: per, grade: 'excerpt', excerpt: ex }), (e) => e.code === 'BAD_PERIOD');
  assert.equal(packageFileName('C1', 'Q3 2026', 'full'), 'sfa-package-C1-Q3-2026-full.zip');
});

test('full grade is refused without whole files, with a changed file, with a missing file, and from an excerpt-only call', async () => {
  const code = async (ctx) => { try { await buildClientPackage(report, { ...base, ...ctx }); return 'built'; } catch (e) { return e.code ?? e.message; } };
  assert.equal(await code({ grade: 'full' }), 'NO_WHOLE_FILES');
  assert.equal(await code({ grade: 'full', excerpt: ex }), 'NO_WHOLE_FILES');
  assert.equal(await code({ grade: 'full', excerpt: ex, dropped: [{ text: sources[0].text + '\n' }, { text: sources[1].text }] }), 'REDROP_REFUSED');
  assert.equal(await code({ grade: 'full', excerpt: ex, dropped: [{ text: sources[0].text }] }), 'REDROP_REFUSED');
  assert.equal(await code({ grade: 'excerpt' }), 'NO_EXCERPT'); assert.equal(await code({ grade: 'gold', excerpt: ex }), 'BAD_GRADE');
  assert.equal(await code({ grade: 'excerpt', excerpt: { format: 'x' } }), 'BAD_EXCERPT'); assert.equal(await code({ grade: 'excerpt', excerpt: ex, locale: 'fr' }), 'BAD_LOCALE');
  assert.equal(await code({ grade: 'excerpt', excerpt: ex, generatedAt: 'nope' }), 'NO_GENERATED_AT');
  const refusal = await buildClientPackage(report, { ...base, grade: 'full', excerpt: ex, dropped: [{ text: 'x' }] }).catch((e) => e);
  assert.ok(refusal.issues.length >= 2 && refusal.issues.every((i) => i.code));
});

test('an excerpt whose stored reproduction says a figure does not rebuild is refused, not packaged', async () => {
  const bad = JSON.parse(JSON.stringify(ex)); const k = Object.keys(bad.reproduction)[0]; bad.reproduction[k] = { status: 'mismatch', declared: 1, recomputed: 2, note: 'x' };
  await assert.rejects(() => buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: bad }), /not built|reproduc/i);
  const gone = JSON.parse(JSON.stringify(ex)); delete gone.reproduction[Object.keys(gone.reproduction)[0]];
  await assert.rejects(() => buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: gone }), /not built|reproduc/i);
});

test('the package is deterministic: same inputs, same bytes', async () => {
  const again = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: ex });
  assert.equal(await sha256Hex(again.zip), await sha256Hex(excerptPkg.zip));
});

test('a held period or finding never prints as zero in the accounting rows', () => {
  const rows = parse(files(fullPkg).get('accounting-findings.csv'));
  for (const r of rows.filter((x) => x.claim_state === 'needs_review' || x.claim_state === 'listing_only')) if (r.amount_kind === 'none') { assert.equal(r.amount, ''); assert.equal(r.amount_minor, ''); }
});

test('an estimate or listing that carries a money field is never written into the amount column (defence in depth; the bundle refuses such a report anyway)', () => {
  const r = JSON.parse(JSON.stringify(report)); const f = r.findings.find((x) => x.claimState === 'listing_only'); f.money = 99.99;
  const rows = parse(accountingFindingsCsv(r, { book, generatedAt: GEN_AT, meta: { clientRef: 'C1', period: 'p', grade: 'full' } }));
  assert.equal(rows.find((x) => x.claim_state === 'listing_only' && x.rule === f.rule).amount, '');
});

test('the few-step path: sources, a reference and a period are the only inputs; the excerpt it returns re-drops into the same full package', async () => {
  const { prepareClientPackage } = await import('../../src/package/build.js');
  const r = await prepareClientPackage(report, { sources, generatedAt: GEN_AT, clientRef: 'C014', period: '2026-10' });
  assert.equal(r.full.grade, 'full'); assert.deepEqual(JSON.parse(r.excerptJson), r.excerpt);
  const again = await buildClientPackage(report, { ...base, grade: 'full', excerpt: JSON.parse(r.excerptJson), dropped: sources.map((s) => ({ text: s.text })) });
  assert.equal(await sha256Hex(again.zip), await sha256Hex(r.full.zip));
  const viaExcerpt = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: JSON.parse(r.excerptJson) });
  assert.equal(await sha256Hex(viaExcerpt.zip), await sha256Hex(excerptPkg.zip));
});
