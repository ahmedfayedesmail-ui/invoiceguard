// RN1 round 2: counterexamples against N1's fixes (tip 6caf09b local combined). SYNTHETIC only, test-only. Defect tests are node todo unless RN1_STRICT=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './helpers.js';
import { loadClientTimeline, buildClientTimeline, filterTimeline, NONE_MARKETPLACE, UNSAFE_TOTAL } from '../../src/office/fee-timeline.js';
import { buildDossierZip, DOSSIER_LIMITS } from '../../src/office/fee-dossier.js';
import { openWorkspace } from '../../src/workspace/workspace.js';
const { newWs, addP, feeRows, file, reopen, readZipIndep, editWs, STRICT } = H;
const defect = (name, fn) => test(name, { todo: false }, fn);
const A = 'a'.repeat(64), B = 'b'.repeat(64), Cc = 'c'.repeat(64);
const grp = (o = {}) => { const { l = 100, units = 8, sha = A, first = '2026-01-01', last = '2026-01-31', sku = 'S', mp = 'M', cur = 'EUR', feeLine = 'F' } = o;
  return { marketplace: mp, currency: cur, sku, feeLine, rows: 8, units, firstDay: first, lastDay: last, levels: [{ perUnitMinor: l, rows: 8, units, firstDay: first, lastDay: last, first: { file: 0, line: 3 }, last: { file: 0, line: 9 }, fileSha256: sha }], singleRowLevels: 0,
    startEdge: { perUnitMinor: l, agree: 5, of: 5, day: first, refs: [{ file: 0, line: 3, day: first, fileSha256: sha }] }, endEdge: { perUnitMinor: l, agree: 5, of: 5, day: last, refs: [{ file: 0, line: 9, day: last, fileSha256: sha }] } }; };
const ent = (id, label, start, end, groups, sha, extra = {}) => ({ summary: { id, label, periodStart: start, periodEnd: end, ...(extra.summary ?? {}) }, snapshot: { toolVersion: extra.tv ?? 'v1', feeDigest: { v: 1, files: [sha], unusableRows: 0, groups } } });
const mdOf = async (t, o = {}) => readZipIndep((await buildDossierZip(t, o)).bytes).find((e) => e.name === 'fee-timeline.md').text;
const jsOf = async (t, o = {}) => readZipIndep((await buildDossierZip(t, o)).bytes).find((e) => e.name === 'fee-timeline.json').text;

test('R2-1 union overlap controls: nested and staggered overlaps never give an adjacent change', () => {
  const T = buildClientTimeline([ent('1', 'A', '2026-01-01', '2026-03-31', [grp({ l: 100, first: '2026-01-01', last: '2026-03-31', sha: A })], A), ent('2', 'B', '2026-02-01', '2026-02-28', [grp({ l: 100, first: '2026-02-01', last: '2026-02-28', sha: B })], B), ent('3', 'C', '2026-03-01', '2026-03-31', [grp({ l: 150, first: '2026-03-01', last: '2026-03-31', sha: Cc })], Cc)]);
  assert.ok(T.boundaryChanges.every((b) => !b.adjacentPeriods && !b.estimate)); assert.ok(T.gaps.filter((g) => g.kind === 'overlap').length >= 2);
});
defect('R2-E1 (high) union overlap leaves a hole: A=Jan1-Mar31, B=Feb, C=Apr1. C starts the day after the union ends, so it is "adjacent" to B although B ended Feb 28 and A covers March. The B->C change must not be adjacent / carry an estimate', () => {
  const T = buildClientTimeline([ent('1', 'A', '2026-01-01', '2026-03-31', [grp({ sku: 'OTHER', first: '2026-01-01', last: '2026-03-31', sha: A })], A), ent('2', 'B', '2026-02-01', '2026-02-28', [grp({ l: 100, first: '2026-02-01', last: '2026-02-28', sha: B })], B), ent('3', 'C', '2026-04-01', '2026-04-30', [grp({ l: 150, first: '2026-04-01', last: '2026-04-30', sha: Cc })], Cc)]);
  const b = T.boundaryChanges.find((x) => x.sku === 'S'); assert.ok(b, 'change found'); assert.ok(b.adjacentPeriods === false && b.estimate === null, `adjacent=${b.adjacentPeriods} estimate=${b.estimate?.minor}; ${T.gaps.map((g) => g.kind)}`);
});
test('R2-2 dates_mismatch: rows one day outside the declared period refuse the estimate and are named (conservative; note: a real file with posted dates spilling over a boundary loses its estimate)', () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100, first: '2026-01-01', last: '2026-01-31', sha: A })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 150, first: '2026-01-31', last: '2026-02-28', sha: B })], B)]);
  assert.ok(T.gaps.some((g) => g.kind === 'dates_mismatch')); const b = T.boundaryChanges[0]; assert.equal(b.estimate, null); assert.equal(b.adjacentPeriods, false);
});
test('R2-3 shared file: any side with a file stored under two periods refuses the estimate, with a reason', () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100, first: '2026-01-01', last: '2026-01-31', sha: A })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 100, first: '2026-02-01', last: '2026-02-28', sha: A })], A), ent('3', 'P3', '2026-03-01', '2026-03-31', [grp({ l: 150, first: '2026-03-01', last: '2026-03-31', sha: B })], B)]);
  const b = T.boundaryChanges.find((x) => x.toLabel === 'P3'); assert.equal(b.estimate, null); assert.match(b.estimateRefused.join(' '), /more than one period/);
});
test('R2-4 unsafe estimate boundary: 2 x 4503599627370495 = 9007199254740990 is shown exactly; 2 x 4503599627370496 = 2^53 is refused with the stated reason, never a blank or rounded amount', async () => {
  const mk = (u) => buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100, first: '2026-01-01', last: '2026-01-31', sha: A })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 102, units: u, first: '2026-02-01', last: '2026-02-28', sha: B })], B)]);
  const ok = mk(4503599627370495); assert.equal(ok.boundaryChanges[0].estimate.minor, 9007199254740990); assert.match(await mdOf(ok), /about 90071992547409\.90 EUR/);
  const bad = mk(4503599627370496); assert.equal(bad.boundaryChanges[0].estimate, null); assert.equal(bad.boundaryChanges[0].estimateUnavailable, UNSAFE_TOTAL); const md = await mdOf(bad); assert.match(md, /Total unavailable/); assert.doesNotMatch(md, /about\s+(EUR|,)/);
});
async function threeMonths() { const ws = newWs(); const c = ws.addClient('Acme'); const P = [['2026-09', '2026-09-01', '2026-09-30', 3, 1], ['2026-10', '2026-10-01', '2026-10-31', 3, 2], ['2026-11', '2026-11-01', '2026-11-30', 5, 3]];
  for (const [l, a, b, f, s] of P) await addP(ws, c, l, file(feeRows({ from: a, fee: f, seed: s + 40 }), { id: l }), { periodStart: a, periodEnd: b }); return { ws, c, bytes: (await ws.save()).bytes }; }
const edited = (bytes, label, fn) => editWs(bytes, new RegExp(readZipIndep(bytes).find((e) => /periods\/[^/]+\.json$/.test(e.name) && JSON.parse(e.text).label === label).name.replace(/[.\/]/g, '\\$&') + '$'), fn);
const states = async (bytes, c) => { try { return (await loadClientTimeline(await openWorkspace(bytes), c)).periods.map((p) => p.state).join(','); } catch (e) { return 'threw ' + e.message; } };
test('R2-5 digestProblem rejects after a repaired MANIFEST: float/negative/string levels, bad day, ref line 0, ref file out of range, files not equal to inputs, groups null', async () => {
  const { c, bytes } = await threeMonths();
  for (const [name, fn] of [['float', (j) => { j.feeDigest.groups[0].startEdge.perUnitMinor = 1.5; }], ['neg', (j) => { j.feeDigest.groups[0].levels[0].perUnitMinor = -1; }], ['string', (j) => { j.feeDigest.groups[0].startEdge.perUnitMinor = '5'; }], ['badday', (j) => { j.feeDigest.groups[0].firstDay = '2026-13-01'; }], ['line0', (j) => { j.feeDigest.groups[0].endEdge.refs[0].line = 0; }], ['filerange', (j) => { j.feeDigest.groups[0].endEdge.refs[0].file = 7; }], ['files', (j) => { j.feeDigest.files = [Cc]; }], ['null', (j) => { j.feeDigest.groups = null; }], ['unsafe units', (j) => { j.feeDigest.groups[0].units = 2 ** 53; }]]) {
    assert.match(await states(edited(bytes, '2026-10', (j) => { fn(j); return j; }), c), /ok,digest_error,ok/, name);
  }
});
defect('R2-E3a (medium) bypass: an edge ref whose fileSha256 is not the digest file at that ref.file index is accepted with a repaired MANIFEST (fabricated source hash is shown)', async () => {
  const { c, bytes } = await threeMonths(); const s = await states(edited(bytes, '2026-10', (j) => { j.feeDigest.groups[0].startEdge.refs[0].fileSha256 = 'f'.repeat(64); return j; }), c); assert.match(s, /digest_error/, s);
});
test('R2-E3b control: deleting snapshot.inputs (to skip the files-vs-inputs check) is itself refused by the workspace integrity check, so it is not a bypass', async () => {
  const { c, bytes } = await threeMonths(); const s = await states(edited(bytes, '2026-10', (j) => { delete j.inputs; j.feeDigest.files = ['e'.repeat(64)]; j.feeDigest.groups.forEach((g) => { for (const e of [g.startEdge, g.endEdge]) if (e) e.refs.forEach((r) => { r.fileSha256 = 'e'.repeat(64); }); g.levels.forEach((l) => { l.fileSha256 = 'e'.repeat(64); }); }); return j; }), c); assert.match(s, /threw|digest_error/, s);
});
defect('R2-E3c (medium) bypass: two groups with the same series key in one period are accepted (the series is merged or double counted)', async () => {
  const { c, bytes } = await threeMonths(); const s = await states(edited(bytes, '2026-10', (j) => { j.feeDigest.groups.push(structuredClone(j.feeDigest.groups[0])); return j; }), c); assert.match(s, /digest_error/, s);
});
test('R2-6 every label in dossier Markdown goes through mdText: hostile period labels, SKU, marketplace, fee line, tool version, client/workspace names, filter values', async () => {
  const H1 = (t) => `[${t}](https://evil.example/${t}) ![i](https://evil.example/${t}.png) <img src=x onerror=1> \u202e${t} https://evil.example/${t}`;
  const T = buildClientTimeline([ent('1', H1('L1'), '2026-01-01', '2026-01-31', [grp({ l: 100, sku: H1('sku'), mp: H1('mp'), feeLine: H1('fee'), first: '2026-01-01', last: '2026-01-31', sha: A })], A, { tv: H1('tv1') }), ent('2', H1('L2'), '2026-02-01', '2026-02-28', [grp({ l: 150, sku: H1('sku'), mp: H1('mp'), feeLine: H1('fee'), first: '2026-02-01', last: '2026-02-28', sha: B })], B, { tv: H1('tv2') })]);
  const md = await mdOf(filterTimeline(T, { sku: H1('sku'), marketplace: H1('mp') }), { clientLabel: H1('cl'), workspaceLabel: H1('ws') });
  assert.ok(!/!?\[[^\]]*\]\([^)]*\)/.test(md), 'link syntax'); assert.ok(!/<\s*img|<script|[<>]/.test(md.replace(/&[lg]t;/g, '')), 'raw angle bracket'); assert.ok(!/[\u202a-\u202e\u2066-\u2069\u200b-\u200f]/.test(md), 'bidi');
  assert.ok(!/(^|[^\\.\w])https?:\/\/evil/.test(md.replace(/https?:\\?\/\\?\/evil/g, 'X'))); assert.ok(!/(?<![\\\w.])evil\.example/.test(md), 'host-shaped run not escaped: ' + (md.match(/.{20}(?<![\\\w.])evil\.example.{10}/) || [])[0]);
});
test('R2-7 bounds at the boundary: 20000 points and 5000 changes build; 20001 / 5001 are refused (DOSSIER_TOO_BIG) before any output; an over-16MB selection is refused', async () => {
  const base = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100, first: '2026-01-01', last: '2026-01-31', sha: A })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 150, first: '2026-02-01', last: '2026-02-28', sha: B })], B)]);
  const ser = base.timelines[0]; const mk = (n, pts) => ({ ...base, timelines: Array.from({ length: n }, (_, i) => ({ ...ser, sku: 'S' + i, points: Array.from({ length: pts }, () => ser.points[0]) })) });
  assert.equal(DOSSIER_LIMITS.points, 20000); assert.equal(DOSSIER_LIMITS.changes, 5000); assert.equal(DOSSIER_LIMITS.bytes, 16 * 1024 * 1024);
  await buildDossierZip(mk(10000, 2), {}); await assert.rejects(buildDossierZip({ ...mk(10000, 2), timelines: [...mk(10000, 2).timelines, { ...ser, sku: 'X', points: [ser.points[0]] }] }, {}), (e) => e.code === 'DOSSIER_TOO_BIG');
  const ch = (n) => ({ ...base, boundaryChanges: Array.from({ length: n }, (_, i) => ({ ...base.boundaryChanges[0], sku: 'S' + i })) });
  await buildDossierZip(ch(5000), {}); await assert.rejects(buildDossierZip(ch(5001), {}), (e) => e.code === 'DOSSIER_TOO_BIG');
  const fat = { ...base, timelines: Array.from({ length: 3000 }, (_, i) => ({ ...ser, sku: 'S' + i + 'x'.repeat(5600) })) }; await assert.rejects(buildDossierZip(fat, {}), (e) => e.code === 'DOSSIER_TOO_BIG' && /MB/.test(e.message));
});
async function withFindings() { const ws = newWs(); const c = ws.addClient('Acme'); const mk = async (l, a, b, f, s, n) => { const t = file(feeRows({ from: a, fee: f, seed: s }), { id: l }); const rep = { ok: true, reliable: true, findings: [{ rule: 'r', refs: [3, 4, 5].map((line) => ({ source: 'settlement', file: 0, line })), currency: 'EUR', sku: 'RN1-A', feeLine: 'F', money: 1 }] }; await ws.addPeriod(c, { label: l, report: rep, sources: [{ source: 'settlement', text: t }], periodStart: a, periodEnd: b }); return t; };
  const f1 = await mk('P1', '2026-09-01', '2026-09-30', 3, 1), f2 = await mk('P2', '2026-10-01', '2026-10-31', 5, 2); return { ws, c, f1, f2 }; }
test('R2-8 excerpts OFF by default: no source row text and no order id anywhere in the ZIP (json, md, manifest) even when lines are stored; ON: labelled, md-escaped, order ids only inside the labelled excerpt', async () => {
  const { ws, c, f2 } = await withFindings(); const t = await loadClientTimeline(await reopen(ws), c); const ids = f2.split('\n').slice(2).map((l) => l.split('\t')[7]).filter(Boolean); assert.ok(ids.length >= 8);
  assert.ok(t.boundaryChanges[0].firstSeenAtNew.some((r) => r.lineText), 'precondition: line text is stored');
  const off = readZipIndep((await buildDossierZip(t, {})).bytes); for (const e of off) for (const id of ids) assert.ok(!e.text.includes(id) && !e.text.includes(id.replace(/-/g, '\\-')), 'order id in ' + e.name);
  assert.ok(!off.some((e) => /lineText|FBAPerUnitFulfillmentFee\s*\t|OI\d/.test(e.text)), 'row text');
  const on = readZipIndep((await buildDossierZip(t, { includeExcerpts: true })).bytes); const md = on.find((e) => e.name === 'fee-timeline.md').text, js = on.find((e) => e.name === 'fee-timeline.json').text;
  assert.match(md, /verbatim source excerpt, may contain order IDs and client data/); assert.ok(JSON.parse(js).excerptsIncluded === true); assert.ok(ids.some((id) => md.includes(id.replace(/-/g, '\\-')) || md.includes(id)));
  const lines = md.split('\n').filter((l) => /OI\d|Order\\?\t/.test(l)); assert.ok(lines.every((l) => /verbatim source excerpt/.test(l)), 'row text outside a labelled excerpt line');
});
test('R2-9 blank-marketplace sentinel: filter selects only blank-marketplace series, is distinct from All, and a series literally named like the sentinel is not selected by it', () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ sku: 'BLANK', mp: '' }), grp({ sku: 'MP', mp: 'Amazon.es' }), grp({ sku: 'SENT', mp: NONE_MARKETPLACE })], A)]);
  assert.deepEqual(filterTimeline(T, { marketplace: NONE_MARKETPLACE }).timelines.map((s) => s.sku).sort(), ['BLANK']); assert.equal(filterTimeline(T, { marketplace: '' }).timelines.length, 3);
});
defect('R2-E2 (low) the dossier selection line and JSON show the blank-marketplace filter as the raw sentinel (control character, printed as " none" / "\\u0000none"), not as "Blank marketplace"', async () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ sku: 'BLANK', mp: '' })], A)]); const v = filterTimeline(T, { marketplace: NONE_MARKETPLACE });
  assert.match(await mdOf(v), /marketplace: Blank marketplace/i); assert.ok(!(await jsOf(v)).includes('\\u0000'), 'JSON selection carries a NUL sentinel');
});
test('R2-10 a reader exists (verifyDossierZip, r3); it is covered in rn1-verify.test.js', () => {
  const src = readFileSync(new URL('../../src/office/fee-dossier.js', import.meta.url), 'utf8'); assert.ok(/export (async )?function verifyDossierZip/.test(src));
});
