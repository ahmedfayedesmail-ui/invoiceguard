// RN1 round 3: counterexamples against verifyDossierZip (reader-side bound, N1 b8d6ef3-equivalent). SYNTHETIC only. Own ZIP writer, own bytes. Defect tests are node todo unless RN1_STRICT=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { buildClientTimeline } from '../../src/office/fee-timeline.js';
import { buildDossierZip, verifyDossierZip, DOSSIER_LIMITS } from '../../src/office/fee-dossier.js';
import { STRICT } from './helpers.js';
const defect = (name, fn) => test(name, { todo: false }, fn);
const sha = (b) => createHash('sha256').update(b).digest('hex');
/** raw ZIP writer. e: {name, data, method?: 0|8, usize?, csize?, crc?} (lies allowed) */
function zip(es) {
  const parts = [], cd = []; let off = 0;
  for (const e of es) {
    const nm = Buffer.from(e.name), data = Buffer.from(e.data), method = e.method ?? 0, comp = method === 8 ? deflateRawSync(data) : data;
    const crc = e.crc ?? crc32(data), cs = e.csize ?? comp.length, us = e.usize ?? data.length;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(cs, 18); lh.writeUInt32LE(us, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, comp);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(method, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(cs, 20); c.writeUInt32LE(us, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42); cd.push(c, nm);
    off += 30 + nm.length + comp.length;
  }
  const cdb = Buffer.concat(cd), eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(es.length, 8); eo.writeUInt16LE(es.length, 10); eo.writeUInt32LE(cdb.length, 12); eo.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cdb, eo]));
}
const dossier = (json, md, o = {}) => { const J = Buffer.from(typeof json === 'string' ? json : JSON.stringify(json)), M = Buffer.from(md); const man = Buffer.from(JSON.stringify({ format: 'sfa-fee-dossier.v1', entries: { 'fee-timeline.json': { sha256: sha(J), bytes: J.length }, 'fee-timeline.md': { sha256: sha(M), bytes: M.length } } }));
  return [{ name: 'MANIFEST.json', data: man, ...(o.man ?? {}) }, { name: 'fee-timeline.json', data: J, ...(o.j ?? {}) }, { name: 'fee-timeline.md', data: M, ...(o.m ?? {}) }]; };
const rejects = async (bytes, re) => assert.rejects(() => verifyDossierZip(bytes), (e) => (re ? re.test(e.code + ' ' + e.message) : true));
const small = { format: 'sfa-fee-dossier.v1', periods: [], series: [], boundaryChanges: [] };

test('V1 round trip: a dossier built by N1 verifies with an independent hash check; a tampered byte in json/md/manifest, a wrong hash, an extra or missing entry are rejected', async () => {
  const g = (l, first, last, sha) => ({ marketplace: 'M', currency: 'EUR', sku: 'S', feeLine: 'F', rows: 8, units: 8, firstDay: first, lastDay: last, levels: [], singleRowLevels: 0, startEdge: { perUnitMinor: l, agree: 5, of: 5, day: first, refs: [{ file: 0, line: 3, day: first, fileSha256: sha }] }, endEdge: { perUnitMinor: l, agree: 5, of: 5, day: last, refs: [{ file: 0, line: 9, day: last, fileSha256: sha }] } });
  const T = buildClientTimeline([{ summary: { id: '1', label: 'P1', periodStart: '2026-01-01', periodEnd: '2026-01-31' }, snapshot: { feeDigest: { v: 1, files: ['a'.repeat(64)], unusableRows: 0, groups: [g(100, '2026-01-01', '2026-01-31', 'a'.repeat(64))] } } }]);
  const z = (await buildDossierZip(T, {})).bytes; const r = await verifyDossierZip(z); assert.equal(r.manifest.format, 'sfa-fee-dossier.v1'); assert.ok(r.markdown.length > 100);
  const ok = dossier(small, '# md\n'); await verifyDossierZip(zip(ok));
  await rejects(zip(dossier(small, '# md\n', { m: { data: '# md changed\n' } }).map((e, i) => (i === 2 ? { ...e, data: Buffer.from('# changed\n') } : e))), /does not match|DOSSIER_BAD/);
  await rejects(zip([...ok, { name: 'extra.txt', data: 'x' }]), /DOSSIER_BAD|exactly/); await rejects(zip(ok.slice(0, 2)), /DOSSIER_BAD|exactly/);
  await rejects(zip(ok.map((e) => (e.name === 'MANIFEST.json' ? { ...e, data: Buffer.from(JSON.stringify({ format: 'other', entries: {} })) } : e))), /DOSSIER_BAD|format/);
});
test('V2 hostile ZIP structure is rejected without being read: crc lie, size lie (stored), traversal / absolute / duplicate / case-duplicate names, invalid UTF-8, non-JSON', async () => {
  const ok = dossier(small, '# md\n');
  await rejects(zip(ok.map((e) => (e.name === 'fee-timeline.md' ? { ...e, crc: 123 } : e))));
  await rejects(zip(ok.map((e) => (e.name === 'fee-timeline.md' ? { ...e, usize: 3, csize: 3 } : e))));
  await rejects(zip([...ok.slice(0, 2), { name: '../fee-timeline.md', data: '# md\n' }]));
  await rejects(zip([...ok, { name: 'MANIFEST.json', data: '{}' }]));
  await rejects(zip([ok[0], ok[1], { name: 'FEE-TIMELINE.MD', data: '# md\n' }]));
  const bad = Buffer.from([0xff, 0xfe, 0x41]); const J = Buffer.from(JSON.stringify(small)); const man = Buffer.from(JSON.stringify({ format: 'sfa-fee-dossier.v1', entries: { 'fee-timeline.json': { sha256: sha(J) }, 'fee-timeline.md': { sha256: sha(bad) } } }));
  await rejects(zip([{ name: 'MANIFEST.json', data: man }, { name: 'fee-timeline.json', data: J }, { name: 'fee-timeline.md', data: bad }]), /DOSSIER_BAD|text|JSON/);
  await rejects(zip(dossier('{not json', '# md\n')), /DOSSIER_BAD/);
});
test('V3 bomb: a deflate entry that declares 50 bytes but inflates to 40 MB is rejected quickly, not inflated into memory', async () => {
  const big = Buffer.alloc(40 * 1024 * 1024, 0x20); const J = Buffer.from(JSON.stringify(small)); const man = Buffer.from(JSON.stringify({ format: 'sfa-fee-dossier.v1', entries: { 'fee-timeline.json': { sha256: sha(J) }, 'fee-timeline.md': { sha256: sha(big) } } }));
  const t0 = Date.now(); const bytes = zip([{ name: 'MANIFEST.json', data: man }, { name: 'fee-timeline.json', data: J }, { name: 'fee-timeline.md', data: big, method: 8, usize: 50, crc: crc32(big) }]);
  assert.ok(bytes.length < 200000, 'compressed bomb is small: ' + bytes.length); await rejects(bytes); assert.ok(Date.now() - t0 < 5000, 'took ' + (Date.now() - t0) + ' ms');
});
test('V4 size boundary: a file above 16 MB + 64 KiB is refused unread; an entry above 16 MB is refused', async () => {
  await rejects(new Uint8Array(DOSSIER_LIMITS.bytes + 65536 + 1), /DOSSIER_TOO_BIG/);
  const J = Buffer.alloc(DOSSIER_LIMITS.bytes + 1, 0x20); await rejects(zip(dossier(JSON.stringify(small) + ' '.repeat(DOSSIER_LIMITS.bytes), '# md\n')), /DOSSIER_TOO_BIG/);
});
defect('V5 (medium) the reader enforces only BYTES: a valid-hash dossier with 25,000 series points (over the 20,000-point bound, far under 16 MB) is accepted, so the reader-side point/change bounds are not applied', async () => {
  const pts = Array.from({ length: 25000 }, () => 1); const j = { ...small, series: [{ sku: 'S', points: pts }] }; let r; try { r = await verifyDossierZip(zip(dossier(j, '# md\n'))); } catch (e) { assert.match(e.code, /DOSSIER_TOO_BIG/); return; }
  assert.fail('accepted a dossier with 25000 points (limit ' + DOSSIER_LIMITS.points + ')');
});
defect('V6 (medium) the reader checks only the SHA-256 of json and md against a MANIFEST written by the same producer: the manifest sha for bytes is not checked and a dossier whose Markdown and JSON describe different numbers verifies', async () => {
  const j = { ...small, boundaryChanges: [{ sku: 'S', estimate: { minor: 800 } }] }; const md = '# Fee-level timeline\n\nNo level change between periods is visible in this selection.\n';
  const e = dossier(j, md); const man = JSON.parse(e[0].data.toString()); man.entries['fee-timeline.json'].bytes = 1; man.entries['fee-timeline.md'].bytes = 1; e[0] = { name: 'MANIFEST.json', data: Buffer.from(JSON.stringify(man)) };
  let ok = true; try { await verifyDossierZip(zip(e)); } catch { ok = false; } assert.equal(ok, false, 'manifest byte counts (1) and md/json disagreement were not noticed');
});
