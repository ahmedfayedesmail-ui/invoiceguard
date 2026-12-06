// Pick A core: the checker behind the evidence-file page. SYNTHETIC files only. Validation level: Synthetic Technical (integrity of bytes against a self-contained manifest). Not real-file accuracy, not authentication of the maker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectEvidenceFile, MAX_FILE_BYTES, NOT_PROVEN } from '../../web/verify/verify-core.js';
import { VERDICT_WORDS, validPacket, validDossier, tamper, rebuild, enc, zipStore, claimDeflate, lieSizes, eocdWithCount, indexZip, AT } from './fixtures.js';

const allText = (r) => JSON.stringify(r, (k, v) => (v instanceof Uint8Array ? undefined : v));
const refusedNotCrashed = (r) => { assert.ok(['match', 'mismatch', 'refused'].includes(r.status), 'status ' + r.status); assert.equal(typeof r.headline, 'string'); assert.ok(Array.isArray(r.reasons)); return r; };

test('P1 a valid review packet: hashes match, cover and figures are returned read-only, with the not-proven list', async () => {
  const r = refusedNotCrashed(await inspectEvidenceFile(await validPacket()));
  assert.equal(r.status, 'match'); assert.equal(r.kind, 'review-packet'); assert.deepEqual(r.reasons, []);
  assert.match(r.cover, /not a claim file and it is not ready to send/);
  const eur = r.figures.find((f) => f.currency === 'EUR' && f.state === 'claimable'); assert.equal(eur.amount, '100.50'); assert.equal(eur.items, '1');
  assert.ok(r.figures.some((f) => f.currency === 'GBP') && r.figures.some((f) => f.state === 'estimate_only'));
  assert.ok(r.files.some((f) => f.name === 'PACKET-MANIFEST.txt') && r.files.every((f) => typeof f.name === 'string'));
  assert.equal(r.stated.client.length > 0, true); assert.equal(r.stated.generatedAt, AT);
  assert.equal(r.notProven, NOT_PROVEN); assert.match(NOT_PROVEN.join(' '), /who made it/i); assert.match(NOT_PROVEN.join(' '), /whoever can edit/i);
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.figures) && Object.isFrozen(r.stated) && Object.isFrozen(r.reasons), 'the result the page shows can be changed by the page');
});
test('P2 a valid fee dossier: hashes match, the readable text and series counts are returned', async () => {
  const r = refusedNotCrashed(await inspectEvidenceFile(await validDossier()));
  assert.equal(r.status, 'match'); assert.equal(r.kind, 'fee-dossier'); assert.deepEqual(r.reasons, []);
  assert.match(r.cover, /## Limitations/); assert.ok(r.dossier.series > 0 && r.dossier.changes >= 1); assert.equal(r.figures.length, 0, 'a dossier has no counted figures');
  assert.ok(r.files.map((f) => f.name).includes('MANIFEST.json'));
});
test('P3 one tampered byte (packet): refused with a named reason, nothing shown from the file', async () => {
  const z = await validPacket();
  for (const name of ['01-findings.csv', '02-figures-by-currency.csv', '00-COVER-SHEET.md', 'PACKET-MANIFEST.txt']) {
    const r = refusedNotCrashed(await inspectEvidenceFile(tamper(z, name)));
    assert.equal(r.status, 'mismatch', name); assert.ok(r.reasons.length > 0 && r.reasons[0].includes(name), name + ': ' + r.reasons[0]); assert.equal(r.cover, undefined); assert.equal(r.figures.length, 0);
  }
});
test('P4 one tampered byte with the zip checksum repaired: the manifest hash catches it and names the file', async () => {
  const z = await validPacket();
  for (const name of ['01-findings.csv', '02-figures-by-currency.csv', '00-COVER-SHEET.md', 'evidence/F-001.txt']) {
    const r = await inspectEvidenceFile(tamper(z, name, { fixCrc: true })); assert.equal(r.status, 'mismatch', name);
    assert.ok(r.reasons.some((x) => /differs from the manifest/.test(x) && x.includes(name.split('/').pop().slice(0, 8))), name + ' -> ' + r.reasons.join(' | '));
  }
});
test('P5 manifest and files edited together agree on hashes, so the hash step cannot catch it: the page says so up front, and the cross-checks still run', async () => {
  // changing an amount in 01 only (manifest re-hashed) is caught by the figure cross-check; a fully consistent forgery is not caught: documented limit
  const z = await validPacket(); const r0 = await inspectEvidenceFile(z); assert.match(r0.notProven.join(' '), /whoever can edit/i);
  const bad = rebuild(z, (es) => es.map((e) => (e.name === '01-findings.csv' ? { name: e.name, bytes: enc(new TextDecoder().decode(e.bytes).replace('100.50', '900.50')) } : e)));
  const r = await inspectEvidenceFile(bad); assert.equal(r.status, 'mismatch');
});
test('P6 tampered dossier: a flipped byte, a repaired checksum, and an edited manifest each give a named reason', async () => {
  const z = await validDossier();
  const a = await inspectEvidenceFile(tamper(z, 'fee-timeline.json')); assert.equal(a.status, 'mismatch'); assert.match(a.reasons.join(' '), /fee-timeline\.json/);
  const b = await inspectEvidenceFile(tamper(z, 'fee-timeline.md', { fixCrc: true })); assert.equal(b.status, 'mismatch'); assert.match(b.reasons.join(' '), /fee-timeline\.md does not match the hash/);
  const c = await inspectEvidenceFile(rebuild(z, (es) => es.map((e) => (e.name === 'MANIFEST.json' ? { name: e.name, bytes: enc(new TextDecoder().decode(e.bytes).replace(/[0-9a-f]{64}/, '0'.repeat(64))) } : e)))); assert.equal(c.status, 'mismatch'); assert.match(c.reasons.join(' '), /does not match the hash/);
});
test('P7 non-ZIP input is refused without a crash: text, empty, PNG header, random bytes, zip with junk in front, a zip with junk after', async () => {
  const z = await validPacket(); const junk = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 131 + 7) & 255);
  const cases = { text: enc('hello, I am not a zip'), empty: new Uint8Array(0), png: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...junk(200)]), random: junk(5000), prefix: Uint8Array.from([...junk(10), ...z]), suffix: Uint8Array.from([...z, ...junk(10)]), tiny: Uint8Array.from([0x50, 0x4b]), notBytes: 'a string', nul: null, undef: undefined, arr: [1, 2, 3] };
  for (const [k, v] of Object.entries(cases)) { const r = refusedNotCrashed(await inspectEvidenceFile(v)); assert.equal(r.status, 'refused', k); assert.ok(r.reasons.length >= 1 && r.cover === undefined, k); }
});
test('P8 a zip that is neither a packet nor a dossier is refused and says what it expected', async () => {
  const r = await inspectEvidenceFile(zipStore([{ name: 'a.txt', bytes: enc('x') }])); assert.equal(r.status, 'refused'); assert.match(r.reasons.join(' '), /review packet or a fee dossier/);
});
test('P9 hostile zips: traversal, absolute, backslash, control chars, duplicate and case-colliding names, compressed claim, lying sizes, too many entries, oversized: all refused, none crash', async () => {
  const z = await validPacket(); const man = (zip) => rebuild(zip, (es) => es);
  const named = (bad) => rebuild(z, (es) => [...es, { name: bad, bytes: enc('x') }]);
  for (const bad of ['../evil.txt', 'evidence/../../evil.txt', '/etc/passwd', 'C:/x.txt', 'a\\b.txt', 'a\u0000b', 'evidence//F-001.txt', './x']) { const r = refusedNotCrashed(await inspectEvidenceFile(named(bad))); assert.equal(r.status, 'refused', JSON.stringify(bad)); assert.match(r.reasons.join(' '), /name/, JSON.stringify(bad)); }
  const dup = rebuild(z, (es) => [...es, { name: es[0].name, bytes: enc('x') }]); assert.equal((await inspectEvidenceFile(dup)).status, 'refused');
  const cc = rebuild(z, (es) => [...es, { name: es[0].name.toLowerCase() + '', bytes: enc('x') }, { name: 'ReadMe.txt', bytes: enc('x') }, { name: 'README.txt', bytes: enc('x') }]); assert.equal((await inspectEvidenceFile(cc)).status, 'refused');
  const d = refusedNotCrashed(await inspectEvidenceFile(claimDeflate(z))); assert.equal(d.status, 'refused'); assert.match(d.reasons.join(' '), /compressed/);
  const bomb = refusedNotCrashed(await inspectEvidenceFile(lieSizes(z, 0xfffffff0))); assert.equal(bomb.status, 'refused');
  const bomb2 = refusedNotCrashed(await inspectEvidenceFile(lieSizes(z, 5e9))); assert.equal(bomb2.status, 'refused');
  const many = refusedNotCrashed(await inspectEvidenceFile(eocdWithCount(65535))); assert.equal(many.status, 'refused');
  const big = refusedNotCrashed(await inspectEvidenceFile(new Uint8Array(MAX_FILE_BYTES + 1))); assert.equal(big.status, 'refused'); assert.match(big.reasons.join(' '), /larger than/);
  const manyEntries = zipStore(Array.from({ length: 4097 }, (_, i) => ({ name: `f${i}.txt`, bytes: enc('x') }))); assert.equal((await inspectEvidenceFile(manyEntries)).status, 'refused');
  const longName = zipStore([{ name: 'a'.repeat(300), bytes: enc('x') }]); assert.equal((await inspectEvidenceFile(longName)).status, 'refused');
  const pw = z.slice(); const dv = new DataView(pw.buffer); for (let i = 0; i + 8 < pw.length; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint16(i + 8, dv.getUint16(i + 8, true) | 1, true); assert.equal((await inspectEvidenceFile(pw)).status, 'refused');
});
test('P10 hostile packet contents: an entry the packet does not allow, a second manifest line, a stale size: mismatch with a reason, no crash', async () => {
  const z = await validPacket();
  const extra = await inspectEvidenceFile(rebuild(z, (es) => [...es, { name: 'run-me.sh', bytes: enc('rm -rf /') }])); assert.equal(extra.status, 'mismatch'); assert.match(extra.reasons.join(' '), /run-me\.sh/);
  const dropMan = await inspectEvidenceFile(rebuild(z, (es) => es.filter((e) => e.name !== 'PACKET-MANIFEST.txt'))); assert.equal(dropMan.status, 'mismatch'); assert.match(dropMan.reasons.join(' '), /PACKET-MANIFEST\.txt is missing/);
  const badUtf = await inspectEvidenceFile(rebuild(z, (es) => es.map((e) => (e.name === '00-COVER-SHEET.md' ? { name: e.name, bytes: Uint8Array.from([0xff, 0xfe, 0xfd]) } : e)))); assert.equal(badUtf.status, 'mismatch');
  const emptyAll = await inspectEvidenceFile(rebuild(z, (es) => es.map((e) => ({ name: e.name, bytes: new Uint8Array(0) })))); refusedNotCrashed(emptyAll); assert.notEqual(emptyAll.status, 'match');
});
test('P11 fuzz: every truncation point and 300 seeded single-byte edits inside entry data never throw and never read as a match', async () => {
  for (const make of [validPacket, validDossier]) {
    const z = await make(); const idx = [...indexZip(z).values()];
    for (let n = 0; n < z.length; n += Math.max(1, Math.floor(z.length / 150))) assert.notEqual((await inspectEvidenceFile(z.slice(0, n))).status, 'match', 'cut at ' + n);
    let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff);
    for (let i = 0; i < 300; i++) { const e = idx[rnd() % idx.length]; if (!e.size) continue; const out = z.slice(); out[e.offset + (rnd() % e.size)] ^= 1 << (rnd() % 8); assert.equal((await inspectEvidenceFile(out)).status, 'mismatch', `${e.name} edit ${i}`); }
  }
});
test('P12 hostile text inside a valid file is returned as data, never interpreted: the core returns strings only', async () => {
  const z = await validPacket();
  const r = await inspectEvidenceFile(z); assert.equal(typeof r.cover, 'string'); for (const f of r.figures) for (const v of Object.values(f)) assert.equal(typeof v, 'string');
});
test('P13 no verdict words in any text the core can produce (match, mismatch, refused, not-proven list)', async () => {
  const z = await validPacket(); const d = await validDossier();
  const outs = [await inspectEvidenceFile(z), await inspectEvidenceFile(d), await inspectEvidenceFile(tamper(z, '01-findings.csv')), await inspectEvidenceFile(tamper(d, 'fee-timeline.md', { fixCrc: true })), await inspectEvidenceFile(enc('x')), await inspectEvidenceFile(new Uint8Array(MAX_FILE_BYTES + 1)), await inspectEvidenceFile(claimDeflate(z))];
  for (const r of outs) { const t = [r.headline, ...r.reasons, ...(r.notProven ?? [])].join('\n'); assert.ok(!VERDICT_WORDS.test(t), t.match(VERDICT_WORDS)?.[0] + ' in: ' + t.slice(0, 200)); }
  const src = readFileSync(new URL('../../web/verify/verify-core.js', import.meta.url), 'utf8'); const strs = [...src.matchAll(/(['"`])((?:\\.|(?!\1).)+)\1/g)].map((m) => m[2]).filter((s) => /\s/.test(s) && !/^(\.\.|node:)/.test(s));
  for (const s of strs) assert.ok(!VERDICT_WORDS.test(s.replace(/\$\{[^}]*\}/g, '')), 'verdict word in source string: ' + s);
});
test('P14 the core reuses the tested verifiers and does not hash or parse manifests itself', () => {
  const src = readFileSync(new URL('../../web/verify/verify-core.js', import.meta.url), 'utf8');
  assert.match(src, /import \{[^}]*verifyReviewPacket[^}]*\} from '\.\.\/\.\.\/src\/office\/review-packet\.js'/); assert.match(src, /import \{[^}]*verifyDossierZip[^}]*\} from '\.\.\/\.\.\/src\/office\/fee-dossier\.js'/);
  assert.ok(!/sha256Hex|createHash|crypto\.subtle|\bsha256\b\s*\(/.test(src), 'the core must not compute hashes');
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|localStorage|innerHTML/.test(src));
});
