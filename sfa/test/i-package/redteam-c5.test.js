// C5 red team, round 6: attack export hygiene and honesty of the client package (B5).
// Every test is synthetic. Tests marked RED fail on the base commit and name the hole they pin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from '../d-report/d-helpers.js';
import { readZip, parseCsvLine } from '../../src/report/index.js';
import { makeExcerpt, verifyRedrop, validateExcerpt } from '../../src/package/excerpt.js';
import { buildClientPackage, PackageError } from '../../src/package/build.js';
import { accountingFindingsCsv, accountingTotalsCsv, FINDINGS_COLUMNS, TOTALS_COLUMNS } from '../../src/package/accounting-csv.js';

import { resolveTotals } from '../../src/report/totals.js';

const { report, sources, book } = fixture();
const ex = await makeExcerpt(report, book, { generatedAt: GEN_AT });
const dec = (b) => new TextDecoder().decode(b);
const files = (p) => new Map(readZip(p.zip).map((e) => [e.name, dec(e.bytes)]));
const base = { generatedAt: GEN_AT, clientRef: 'C014', period: '2026-10' };
// The fixture report carries totalsByCurrency for its own finding set (see d-helpers); any test that
// changes the findings must restate them, the way d-helpers does.
const stripTotals = (r) => {
  const c = JSON.parse(JSON.stringify(r)); delete c.totals;
  const derived = resolveTotals({ findings: c.findings });
  c.totalsByCurrency = Object.fromEntries(Object.entries(derived.byCurrency).map(([cur, b]) => [cur, b.claimable.minor / 100]));
  return c;
};

// A two-currency report whose engine order interleaves currencies, so exportView reorders it.
const reorderFixture = () => {
  const mk = (over) => ({ id: 'X', rule: 'D7', kind: 'k', title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits of this evidence', assumptions: [], refs: [{ source: 'settlement', file: 0, line: 2 }], refsTotal: 1, refsTruncated: false, firstDay: '2026-09-10', ...over });
  const src = [{ source: 'settlement', fileName: 'settlement-1.txt', text: 'settlement-id\tamount\nSYN-SET-1\t-10.00\n' }];
  const r = { schemaVersion: 2, ok: true, dataQuality: [], explained: [], unchecked: [], health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, params: {},
    findings: [
      mk({ id: 'j1', rule: 'D2', currency: 'JPY', money: 1234, claimState: 'needs_review' }), // needs_uncited_rows
      mk({ id: 'e1', rule: 'D7', currency: 'EUR', money: 10, netAmount: -10, claimState: 'claimable' }), // exact from cited rows
    ] };
  return { r, src };
};

test('C5-A: reproduction records follow the finding, not the raw array position, when currencies reorder the export', async () => {
  const { r, src } = reorderFixture();
  const p = await buildClientPackage(r, { ...base, grade: 'full', sources: src });
  const rows = files(p).get('accounting-findings.csv').replace(/^﻿/, '').split(/\r\n/).filter(Boolean).map((l) => parseCsvLine(l));
  const byId = Object.fromEntries(rows.slice(1).map((c) => [c[5], c]));
  assert.equal(byId['e1'][8], 'EUR');
  // The EUR finding rebuilds exactly from its cited rows; the JPY one needs uncited rows. The package must not swap them.
  assert.equal(byId['e1'][23], 'cited rows', 'EUR finding mislabelled');
  assert.notEqual(byId['j1'][23], 'cited rows', 'JPY finding wears the EUR reproduction');
  const man = files(p).get('MANIFEST.txt');
  const sec = man.split('REPRODUCIBILITY OF EACH FIGURE')[1] ?? '';
  assert.match(sec, /finding 1 \(D7\): exact/, 'MANIFEST reproduction rank must be the bundle rank');
});

test('C5-B: a finding id on the prototype chain bypasses the missing-reproduction refusal', async () => {
  const tampered = JSON.parse(JSON.stringify(ex)); tampered.reproduction = {};
  const r0 = JSON.parse(JSON.stringify(report));
  r0.findings = [{ ...r0.findings[0], id: '__proto__', claimState: 'needs_review' }];
  const r = stripTotals(r0);
  await assert.rejects(
    () => buildClientPackage(r, { ...base, grade: 'excerpt', excerpt: tampered }),
    /no reproduction record|not built/,
    'a figure with no reproduction record in the excerpt must refuse the build, whatever the id is');
});

test('C5-C: duplicate finding ids make excerpt reproduction ambiguous and must refuse the excerpt build', async () => {
  const r = JSON.parse(JSON.stringify(report));
  r.findings = [r.findings[0], { ...r.findings[0], sku: 'SYN-SKU-999' }];
  const rr = stripTotals(r);
  const exDup = await makeExcerpt(rr, book, { generatedAt: GEN_AT });
  assert.equal(Object.keys(exDup.reproduction).length, 1, 'one record for two findings: the keying is ambiguous');
  await assert.rejects(
    () => buildClientPackage(rr, { ...base, grade: 'excerpt', excerpt: exDup }),
    /not built|duplicate/i,
    'an excerpt-grade package cannot tell which record belongs to which finding');
});

test('C5-D: a text cell equal to "1,5" must not split a plain-locale row (numeric fast-path skips quoting)', () => {
  const r = JSON.parse(JSON.stringify(report));
  r.findings[0].doesNotProve = '1,5';
  r.findings[1].formula = '12,75';
  const csv = accountingFindingsCsv(r, { book, generatedAt: GEN_AT, meta: { clientRef: 'C1', period: 'p', grade: 'full' } });
  const lines = csv.replace(/^﻿/, '').split(/\r\n/).filter(Boolean);
  const n = parseCsvLine(lines[0]).length;
  assert.equal(n, FINDINGS_COLUMNS.length);
  lines.slice(1).forEach((l, i) => assert.equal(parseCsvLine(l).length, n, `row ${i + 1} split into the wrong number of cells`));
});

test('C5-E: claimable money too large for integer minor units must refuse the build, never print a blank amount beside a zero total', async () => {
  const r0 = JSON.parse(JSON.stringify(report));
  r0.findings = [{ ...r0.findings[0], claimState: 'claimable', money: 1e18, currency: 'EUR' }];
  const r = stripTotals(r0);
  await assert.rejects(
    () => buildClientPackage(r, { ...base, grade: 'full', sources }),
    /not built|minor|figure/i,
    'a claimable figure the export cannot represent must not vanish from the totals');
});

test('C5-F: claimable money with sub-minor precision must refuse the build, never round silently', async () => {
  const r = { schemaVersion: 2, ok: true, dataQuality: [], explained: [], unchecked: [], health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, params: {},
    findings: [{ id: 'p1', rule: 'D7', kind: 'k', title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits of this evidence', assumptions: [], refs: [{ source: 'settlement', file: 0, line: 2 }], refsTotal: 1, refsTruncated: false, firstDay: '2026-09-10', claimState: 'claimable', money: 10.005, currency: 'EUR', netAmount: -10.005 }] };
  const src = [{ source: 'settlement', fileName: 'settlement-1.txt', text: 'settlement-id\tamount\nSYN-SET-1\t-10.005\n' }];
  // The figure reproduces exactly from the cited row, so only a precision check can stop it.
  await assert.rejects(
    () => buildClientPackage(r, { ...base, grade: 'full', sources: src }),
    /not built|minor|precision|round/i,
    '10.005 EUR must not reach the package as 10.01 without a word');
});

test('C5-G: money held because its currency is unreadable is named in the totals CSV, not absent from it', async () => {
  const r0 = JSON.parse(JSON.stringify(report));
  r0.findings = [...r0.findings, { ...r0.findings[0], id: 'nocur-1', claimState: 'needs_review', money: 777, currency: 'euro' }];
  const r = stripTotals(r0);
  const p = await buildClientPackage(r, { ...base, grade: 'full', sources });
  const t = files(p).get('accounting-totals.csv');
  const lines = t.replace(/^﻿/, '').split(/\r\n/).filter(Boolean);
  const head = parseCsvLine(lines[0]);
  assert.deepEqual(head, TOTALS_COLUMNS);
  const rows = lines.slice(1).map((l) => Object.fromEntries(parseCsvLine(l).map((v, i) => [head[i], v])));
  const held = rows.find((x) => x.bucket === 'held_no_currency');
  assert.ok(held, 'no row says that money with an unreadable currency is held out of every total');
  assert.match(held.note, /could not be read/);
  assert.equal(held.amount, '', 'held money shows no figure, never a zero');
});

test('C5-H: reproduction fields from the excerpt reach MANIFEST.txt sanitised (no line injection, no forged text)', async () => {
  const hEx = JSON.parse(JSON.stringify(ex));
  const k = Object.keys(hEx.reproduction)[0];
  hEx.reproduction[k] = { status: 'exact', declared: '1\n  deadbeef  00000099  findings.csv\nFORGED LINE', recomputed: 1, note: 'plain note' };
  let p;
  try { p = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: hEx }); } catch { return; } // refusing the tampered excerpt is also a pass
  const man = files(p).get('MANIFEST.txt');
  assert.ok(!man.includes('FORGED LINE'), 'tampered excerpt text reached MANIFEST.txt');
  assert.ok(!/deadbeef  00000099/.test(man), 'a forged hash line reached MANIFEST.txt');
});

test('C5-K: validateExcerpt rejects malformed reproduction entries', () => {
  const kEx = JSON.parse(JSON.stringify(ex));
  const k = Object.keys(kEx.reproduction)[0];
  for (const bad of ['not an object', { status: 'exact-ish' }, { status: 'exact', note: 42 }, { status: 'exact', declared: 'lots' }]) {
    kEx.reproduction[k] = bad;
    assert.throws(() => validateExcerpt(kEx), /reproduction/i, JSON.stringify(bad));
  }
});

// --- Characterisations that pass today and pin the admitted behaviour ---

test('a tampered excerpt can flip a mismatch to exact; the package must say the snapshot is carried, not verified', async () => {
  const jEx = JSON.parse(JSON.stringify(ex));
  const k = Object.keys(jEx.reproduction).find((key) => jEx.reproduction[key].status === 'exact') ?? Object.keys(jEx.reproduction)[0];
  jEx.reproduction[k] = { status: 'mismatch', declared: 1, recomputed: 2, note: 'x' };
  await assert.rejects(() => buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: jEx }), /not built|reproduc/i);
  jEx.reproduction[k] = { status: 'exact', declared: 1, recomputed: 1, note: '' };
  const p = await buildClientPackage(report, { ...base, grade: 'excerpt', excerpt: jEx });
  const f = files(p);
  // The only defence is wording: the package must state, wherever the grade is explained, that the carried
  // snapshot is not tamper-evident. RED if no file says so.
  const joined = [f.get('PACKAGE.txt'), f.get('client-report.md'), f.get('accounting-findings.csv')].join('\n');
  assert.match(joined, /not re-checkable|carried, not re-checked/i, 'grade wording missing');
  assert.match(joined, /not (signed|tamper)|can be edited|without (detection|proof)/i, 'nothing says the carried snapshot can be edited without detection');
});

test('re-drop accepts a file that differs only by a BOM (the audit strips it), so the refusal text must not claim any re-save changes the hash', async () => {
  const withBom = sources.map((s) => ({ text: '﻿' + s.text }));
  const r = await verifyRedrop(ex, withBom);
  assert.equal(r.ok, true, 'BOM-only difference is accepted by design (SourceBook strips the BOM)');
  // RED: the refusal message overclaims. Pin the honest wording.
  const bad = await verifyRedrop(ex, [{ text: 'changed' }]);
  assert.ok(!/any change, even a re-save/i.test(JSON.stringify(bad.issues)), 'refusal text claims any change changes the hash, but a BOM change does not');
});
