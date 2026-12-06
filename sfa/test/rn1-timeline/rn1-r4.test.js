// RN1 round 4: further counterexamples against N1 r4 (075e093-equivalent). SYNTHETIC only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { buildClientTimeline } from '../../src/office/fee-timeline.js';
import { buildDossierZip, verifyDossierZip } from '../../src/office/fee-dossier.js';
import { STRICT } from './helpers.js';
const defect = (name, fn) => test(name, { todo: false }, fn);
const A = 'a'.repeat(64), B = 'b'.repeat(64), Cc = 'c'.repeat(64), D = 'd'.repeat(64);
const grp = (o = {}) => { const { l = 100, units = 8, sha = A, first = '2026-01-01', last = '2026-01-31', sku = 'S' } = o;
  return { marketplace: 'M', currency: 'EUR', sku, feeLine: 'F', rows: 8, units, firstDay: first, lastDay: last, levels: [{ perUnitMinor: l, rows: 8, units, firstDay: first, lastDay: last, first: { file: 0, line: 3 }, last: { file: 0, line: 9 }, fileSha256: sha }], singleRowLevels: 0,
    startEdge: { perUnitMinor: l, agree: 5, of: 5, day: first, refs: [{ file: 0, line: 3, day: first, fileSha256: sha }] }, endEdge: { perUnitMinor: l, agree: 5, of: 5, day: last, refs: [{ file: 0, line: 9, day: last, fileSha256: sha }] } }; };
const ent = (id, label, s, e, groups, sha) => ({ summary: { id, label, periodStart: s, periodEnd: e }, snapshot: { toolVersion: 'v1', feeDigest: { v: 1, files: [sha], unusableRows: 0, groups } } });
const chg = (T) => T.boundaryChanges.filter((x) => x.sku === 'S');
test('R4-1 touching/nested overlaps: a legit adjacent pair still gets its estimate (no over-refusal); a 1-day overlap or a gap does not', () => {
  const ok = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100 })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 150, first: '2026-02-01', last: '2026-02-28', sha: B })], B)]);
  assert.equal(chg(ok)[0].adjacentPeriods, true); assert.ok(chg(ok)[0].estimate);
  const ov = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100 })], A), ent('2', 'P2', '2026-01-31', '2026-02-28', [grp({ l: 150, first: '2026-01-31', last: '2026-02-28', sha: B })], B)]);
  assert.ok(!chg(ov)[0].adjacentPeriods && !chg(ov)[0].estimate);
});
defect('R4-2 (high) a period WITHOUT the series sits between two periods that have it: Jan(S=100), Feb(other SKU only), Mar(S=150). The Jan->Mar change must not be called adjacent or carry an estimate (Feb is a month with no S rows)', () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100 })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ sku: 'OTHER', first: '2026-02-01', last: '2026-02-28', sha: B })], B), ent('3', 'P3', '2026-03-01', '2026-03-31', [grp({ l: 150, first: '2026-03-01', last: '2026-03-31', sha: Cc })], Cc)]);
  const b = chg(T)[0]; assert.ok(b, 'change found'); assert.ok(b.adjacentPeriods === false && b.estimate === null, `adjacent=${b.adjacentPeriods} estimate=${b.estimate?.minor}`);
});
defect('R4-3 (low) order: periods supplied out of order and with equal start dates give the same changes as sorted input', () => {
  const p = [ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100 })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 150, first: '2026-02-01', last: '2026-02-28', sha: B })], B), ent('3', 'P3', '2026-03-01', '2026-03-31', [grp({ l: 200, first: '2026-03-01', last: '2026-03-31', sha: Cc })], Cc)];
  const a = buildClientTimeline(p), b = buildClientTimeline([p[2], p[0], p[1]]); const k = (T) => JSON.stringify(chg(T).map((x) => [x.fromLabel, x.toLabel, x.adjacentPeriods, x.estimate?.minor]));
  assert.equal(k(a), k(b));
});
// --- V6 direction: the one-way check
const sha = (b) => createHash('sha256').update(b).digest('hex');
function zipStore(es) { const parts = [], cd = []; let off = 0; for (const e of es) { const nm = Buffer.from(e.name), d = Buffer.from(e.data), crc = crc32(d);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22); lh.writeUInt16LE(nm.length, 26); parts.push(lh, nm, d);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42); cd.push(c, nm); off += 30 + nm.length + d.length; }
  const cdb = Buffer.concat(cd), eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(es.length, 8); eo.writeUInt16LE(es.length, 10); eo.writeUInt32LE(cdb.length, 12); eo.writeUInt32LE(off, 16); return new Uint8Array(Buffer.concat([...parts, cdb, eo])); }
const mk = (j, md) => { const J = Buffer.from(JSON.stringify(j)), M = Buffer.from(md); const man = Buffer.from(JSON.stringify({ format: 'sfa-fee-dossier.v1', entries: { 'fee-timeline.json': { sha256: sha(J), bytes: J.length }, 'fee-timeline.md': { sha256: sha(M), bytes: M.length } } })); return zipStore([{ name: 'MANIFEST.json', data: man }, { name: 'fee-timeline.json', data: J }, { name: 'fee-timeline.md', data: M }]); };
test('R4-4 V6 is one-directional by design: JSON with no changes + Markdown that LISTS a change, and Markdown with a changed number, still verify. Control that records the residual hole (the reader checks integrity, not meaning); not a defect unless the architect wants a full cross-check', async () => {
  const base = { format: 'sfa-fee-dossier.v1', periods: [], series: [], boundaryChanges: [] };
  const r = await verifyDossierZip(mk(base, '# Fee-level timeline\n\nS: 1.00 EUR to 9.00 EUR, estimate about 999.00 EUR\n')); assert.ok(r, 'accepted: residual hole is documented in the report');
});
test('R4-5 V6 forward check holds: JSON lists a change but Markdown says none is visible, is refused; bytes in MANIFEST must match', async () => {
  await assert.rejects(() => verifyDossierZip(mk({ format: 'sfa-fee-dossier.v1', periods: [], series: [], boundaryChanges: [{ sku: 'S' }] }, '# t\n\nNo level change between periods is visible in this selection.\n')), /disagree|DOSSIER_BAD/);
});
test('R4-6 end to end: a dossier built from N1 output with changes verifies, and the same ZIP with excerpts ON gets the distinct filename', async () => {
  const T = buildClientTimeline([ent('1', 'P1', '2026-01-01', '2026-01-31', [grp({ l: 100 })], A), ent('2', 'P2', '2026-02-01', '2026-02-28', [grp({ l: 150, first: '2026-02-01', last: '2026-02-28', sha: B })], B)]);
  const off = await buildDossierZip(T, {}), on = await buildDossierZip(T, { includeExcerpts: true });
  assert.notEqual(off.name, on.name); assert.match(on.name, /excerpts/); await verifyDossierZip(off.bytes); await verifyDossierZip(on.bytes);
});
