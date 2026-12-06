// Independent review of Pick A (core). Red tests written before reading the builder's tests in depth. SYNTHETIC files only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validPacket, validDossier, rebuild, enc, zipStore, readZip } from './fixtures.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const dec = (b) => new TextDecoder().decode(b);
const BIDI = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/;
// a packet or dossier where the manifest was re-hashed to agree with the edit
const dropFromPacket = (zip, name) => rebuild(zip, (es) => { es.splice(es.findIndex((e) => e.name === name), 1); const m = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); m.bytes = enc(dec(m.bytes).split('\n').filter((l) => !l.endsWith('  ' + name)).join('\n')); return es; });
const addToPacket = (zip, name, body) => rebuild(zip, (es) => { const b = enc(body); es.push({ name, bytes: b }); const m = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); m.bytes = enc(dec(m.bytes).replace(/\n*$/, '') + `\n${sha(b)}  ${String(b.length).padStart(8)}  ${name}\n`); return es; });
const dossierWith = (zip, jsonText) => rebuild(zip, (es) => { const j = es.find((e) => e.name === 'fee-timeline.json'); j.bytes = enc(jsonText); const m = es.find((e) => e.name === 'MANIFEST.json'); const mj = JSON.parse(dec(m.bytes)); mj.entries['fee-timeline.json'] = { sha256: sha(j.bytes), bytes: j.bytes.length }; m.bytes = enc(JSON.stringify(mj, null, 1) + '\n'); return es; });

test('R1 text the page shows from the file has no bidi or control characters (a file cannot reorder or hide words next to the status)', async () => {
  const hostile = 'safe \u202eTCEJER\u202c \u2066x\u2069 \u200f \u0007 end';
  const P = rebuild(await validPacket(), (es) => { const c = es.find((e) => e.name === '00-COVER-SHEET.md'); c.bytes = enc(dec(c.bytes) + '\n' + hostile + '\n'); const m = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); m.bytes = enc(dec(m.bytes).split('\n').map((l) => (/  00-COVER-SHEET\.md$/.test(l) ? `${sha(c.bytes)}  ${String(c.bytes.length).padStart(8)}  00-COVER-SHEET.md` : l)).join('\n')); return es; });
  const r = await inspectEvidenceFile(P); assert.equal(r.status, 'match'); assert.ok(!BIDI.test(r.cover.replace(/[\n\t]/g, '')), 'packet cover keeps a bidi/control character');
  const D = await validDossier(); const es = readZip(D).map((e) => ({ name: e.name, bytes: e.bytes })); const md = es.find((e) => e.name === 'fee-timeline.md'); md.bytes = enc(dec(md.bytes) + hostile);
  const m = es.find((e) => e.name === 'MANIFEST.json'); const mj = JSON.parse(dec(m.bytes)); mj.entries['fee-timeline.md'] = { sha256: sha(md.bytes), bytes: md.bytes.length }; m.bytes = enc(JSON.stringify(mj, null, 1) + '\n');
  const d = await inspectEvidenceFile(zipStore(es)); assert.equal(d.status, 'match'); assert.ok(!BIDI.test(d.cover.replace(/[\n\t]/g, '')), 'dossier text keeps a bidi/control character');
});
test('R2 a packet missing a finding\'s evidence file (manifest line removed too) is not a match: 01-findings.csv names the file', async () => {
  const r = await inspectEvidenceFile(dropFromPacket(await validPacket(), 'evidence/F-001.txt'));
  assert.equal(r.status, 'mismatch'); assert.match(r.reasons.join(' '), /evidence\/F-001\.txt/);
});
test('R3 an evidence file that no finding names (listed in the manifest) is not a match', async () => {
  const r = await inspectEvidenceFile(addToPacket(await validPacket(), 'evidence/F-999.txt', 'x\n'));
  assert.equal(r.status, 'mismatch'); assert.match(r.reasons.join(' '), /evidence\/F-999\.txt/);
});
test('R4 a claim-checklist file that no finding names is not a match; the valid packet still matches', async () => {
  const P = await validPacket(); assert.equal((await inspectEvidenceFile(P)).status, 'match');
  const r = await inspectEvidenceFile(addToPacket(P, 'claim-checklist/F-001.txt', 'x\n')); assert.equal(r.status, 'mismatch'); assert.match(r.reasons.join(' '), /claim-checklist\/F-001\.txt/);
});
test('R5 a dossier whose timeline file is not a timeline (hashes agree) is not shown as a match with "Series 0"', async () => {
  const D = await validDossier();
  for (const j of ['{"series":"x","boundaryChanges":[]}', '{}', '[]', '{"series":[],"boundaryChanges":"y"}', 'null']) { const r = await inspectEvidenceFile(dossierWith(D, j)); assert.notEqual(r.status, 'match', j); assert.ok(['mismatch', 'refused'].includes(r.status)); }
});
test('R6 hostile names: bidi, NFD/NFC pair, trailing dot, fullwidth, very long, backslash never throw and never match', async () => {
  const P = await validPacket();
  for (const n of ['a\u202etxt.exe', 'evidence/F-001\u200b.txt', 'e\u0301.txt', 'x'.repeat(300), 'evidence/F-001.txt.', 'EVIDENCE/F-001.TXT', 'evidence\\F-001.txt']) {
    const r = await inspectEvidenceFile(rebuild(P, (es) => [...es, { name: n, bytes: enc('x') }])); assert.notEqual(r.status, 'match', n); assert.ok(r.files.every((f) => !BIDI.test(f.name)), 'file name list keeps a control character');
  }
});
test('R7 near-limit valid packet (24.9 MB, one big evidence entry) matches in under 3 s and a few hundred MB', async () => {
  const base = await validPacket(); const big = new Uint8Array(24.9e6).fill(65);
  const z = rebuild(base, (es) => { const e = es.find((x) => x.name === 'evidence/F-004.txt'); e.bytes = big; const m = es.find((x) => x.name === 'PACKET-MANIFEST.txt'); m.bytes = enc(dec(m.bytes).split('\n').map((l) => (/  evidence\/F-004\.txt$/.test(l) ? `${sha(big)}  ${String(big.length).padStart(8)}  evidence/F-004.txt` : l)).join('\n')); return es; });
  const t = Date.now(), m0 = process.memoryUsage().rss; const r = await inspectEvidenceFile(z); const dt = Date.now() - t, dm = (process.memoryUsage().rss - m0) / 1e6;
  assert.equal(r.status, 'match'); assert.ok(z.length > 24.9e6 && z.length <= 26e6); assert.ok(dt < 3000, dt + ' ms'); assert.ok(dm < 400, dm + ' MB');
});
test('R8 mutation survivors: size limit literal, empty file reason, reason cap, name cut, dossier point count, long text cut-off', async () => {
  const P = await validPacket(), D = await validDossier();
  assert.equal((await inspectEvidenceFile(new Uint8Array(26e6 + 1))).status, 'refused'); assert.match((await inspectEvidenceFile(new Uint8Array(0))).reasons.join(' '), /empty/i);
  const many = rebuild(P, (es) => { for (let i = 0; i < 100; i++) es.push({ name: `evidence/F-${1000 + i}.txt`, bytes: enc('x') }); return es; });
  const r = await inspectEvidenceFile(many); assert.equal(r.status, 'mismatch'); assert.equal(r.reasons.length, 26); assert.match(r.reasons[25], /^and \d+ more$/);
  const longName = 'a'.repeat(200); const rn = await inspectEvidenceFile(rebuild(P, (es) => [...es, { name: longName, bytes: enc('x') }])); assert.ok(rn.files.every((f) => f.name.length <= 120));
  const d = await inspectEvidenceFile(D); assert.ok(d.dossier.points > 0 && d.dossier.series > 0, JSON.stringify(d.dossier));
  const bigCover = rebuild(P, (es) => { const c = es.find((e) => e.name === '00-COVER-SHEET.md'); c.bytes = enc(dec(c.bytes) + '\n' + 'z'.repeat(300000)); const m = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); m.bytes = enc(dec(m.bytes).split('\n').map((l) => (/  00-COVER-SHEET\.md$/.test(l) ? `${sha(c.bytes)}  ${String(c.bytes.length).padStart(8)}  00-COVER-SHEET.md` : l)).join('\n')); return es; });
  const rc = await inspectEvidenceFile(bigCover); assert.equal(rc.status, 'match'); assert.ok(rc.cover.length < 200100 && /CUT OFF/.test(rc.cover));
});
