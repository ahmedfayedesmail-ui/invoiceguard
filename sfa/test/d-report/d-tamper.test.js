// Workstream D: bundle tamper check. The verifier below is written here, independent of src/report/zip.js
// and sha256.js (node:crypto and node:zlib do the hashing). The expected file list comes from the report
// (bundleNames), NOT from MANIFEST.txt, so a rewritten manifest cannot vouch for its own file list.
// Limit, stated plainly: SHA-256 in the manifest catches accidents and a partial edit. Someone who rewrites a
// file AND the manifest line for it passes the hash check; only the file list and the names are checked
// against something the archive does not control.
import test from 'node:test';
import { neutralFileName } from '../../src/report/sources.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, bundleNames, readZip, zipStore } from '../../src/report/index.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const td = new TextDecoder(); const te = new TextEncoder();

/** Independent store-only zip reader. Returns entries from the central directory, checked against local headers. */
function readIndependent(bytes) {
  const b = Buffer.from(bytes); const problems = []; const out = [];
  let eocd = -1; for (let i = b.length - 22; i >= 0; i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return { entries: [], problems: ['no end-of-central-directory record'] };
  const n = b.readUInt16LE(eocd + 10); let p = b.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    if (b.readUInt32LE(p) !== 0x02014b50) { problems.push(`bad central entry ${k}`); break; }
    const method = b.readUInt16LE(p + 10); const crc = b.readUInt32LE(p + 16); const csize = b.readUInt32LE(p + 20);
    const nl = b.readUInt16LE(p + 28); const el = b.readUInt16LE(p + 30); const cl = b.readUInt16LE(p + 32); const lho = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl);
    if (b.readUInt32LE(lho) !== 0x04034b50) { problems.push(`${name}: bad local header`); p += 46 + nl + el + cl; continue; }
    const lname = b.toString('utf8', lho + 30, lho + 30 + b.readUInt16LE(lho + 26));
    if (lname !== name) problems.push(`${name}: central directory name differs from local header name ${lname}`);
    if (method !== 0) problems.push(`${name}: not stored`);
    const start = lho + 30 + b.readUInt16LE(lho + 26) + b.readUInt16LE(lho + 28);
    const data = b.subarray(start, start + csize);
    if (crc32(data) !== crc) problems.push(`${name}: CRC-32 does not match the data`);
    out.push({ name, data, start }); p += 46 + nl + el + cl;
  }
  return { entries: out, problems };
}

/** Everything wrong with an archive, given the file list the report says it must hold. */
function verify(zipBytes, expectedNames) {
  const { entries, problems } = readIndependent(zipBytes);
  const names = entries.map((e) => e.name);
  const want = [...new Set([...expectedNames, 'MANIFEST.txt'])];
  for (const w of want) if (!names.includes(w)) problems.push(`missing file ${w}`);
  for (const nm of names) if (!want.includes(nm)) problems.push(`unexpected file ${nm}`);
  if (new Set(names).size !== names.length) problems.push('duplicate file names');
  const man = entries.find((e) => e.name === 'MANIFEST.txt');
  if (!man) return problems;
  const listed = new Map();
  for (const m of td.decode(man.data).matchAll(/^ {2}([0-9a-f]{64})\s+\d+\s+(\S+)$/gm)) if (!/ lines? /.test(m[0])) listed.set(m[2], m[1]);
  for (const e of entries) {
    if (e.name === 'MANIFEST.txt') continue;
    if (!listed.has(e.name)) { problems.push(`${e.name} is not in MANIFEST.txt`); continue; }
    if (listed.get(e.name) !== sha(e.data)) problems.push(`${e.name}: SHA-256 differs from MANIFEST.txt`);
  }
  for (const nm of want) if (nm !== 'MANIFEST.txt' && !listed.has(nm)) problems.push(`MANIFEST.txt does not list ${nm}`);
  return problems;
}

const make = async () => {
  const { report, sources, book } = fixture();
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  return { zip: b.zip, names: bundleNames(report, { book }), entries: readZip(b.zip).map((e) => ({ name: e.name, bytes: new Uint8Array(e.bytes) })) };
};
const rezip = (entries) => zipStore(entries, { date: new Date(GEN_AT) });
/** A consistent rewrite: change the entry list and fix the manifest so it agrees with whatever is inside. */
const withManifest = (entries) => {
  const body = entries.filter((e) => e.name !== 'MANIFEST.txt');
  const old = td.decode(entries.find((e) => e.name === 'MANIFEST.txt').bytes).split('\n').filter((l) => !/^ {2}[0-9a-f]{64}\s+\d+\s+\S+$/.test(l) || / lines? /.test(l));
  const at = old.findIndex((l) => l.startsWith('FILES IN THIS BUNDLE')) + 1;
  const lines = body.map((e) => `  ${sha(e.bytes)} ${String(e.bytes.length).padStart(9)}  ${e.name}`);
  old.splice(at, 0, ...lines);
  return rezip([...body, { name: 'MANIFEST.txt', bytes: te.encode(old.join('\n')) }]);
};

test('an untouched bundle verifies clean with the independent reader', async () => {
  const { zip, names } = await make();
  assert.deepEqual(verify(zip, names), []);
});

test('flipping one byte in any file is caught, with the file named', async () => {
  const { zip, names } = await make();
  const { entries } = readIndependent(zip);
  const b = Buffer.from(zip);
  for (const nm of names) {
    const bad = Buffer.from(b);
    bad[entries.find((e) => e.name === nm).start + 3] ^= 0x01;
    const p = verify(bad, names);
    assert.ok(p.some((x) => x.startsWith(nm + ':')), `a flipped byte in ${nm} went unnoticed: ${p.join(' | ') || 'no problem found'}`);
  }
});

test('a flipped byte with the CRC repaired is still caught by the SHA-256 in MANIFEST.txt', async () => {
  const { names, entries } = await make();
  for (const nm of names.slice(0, 6)) {
    const tampered = entries.map((e) => (e.name === nm ? { ...e, bytes: Uint8Array.from(e.bytes, (v, i) => (i === 5 ? v ^ 1 : v)) } : e));
    const p = verify(rezip(tampered), names); // rezip writes a fresh, valid CRC
    assert.ok(p.some((x) => x === `${nm}: SHA-256 differs from MANIFEST.txt`), `${nm}: ${p.join(' | ') || 'not caught'}`);
  }
});

test('a renamed file is a failure, whether only the central name changes or both names and the manifest do', async () => {
  const { zip, names, entries } = await make();
  const bad = Buffer.from(zip); const cd = bad.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); const at = bad.indexOf(Buffer.from('findings.csv'), cd);
  bad.write('findingz.csv', at);
  assert.ok(verify(bad, names).length > 0, 'a central-directory-only rename was not caught');
  const renamed = entries.map((e) => (e.name === 'evidence-2.csv' ? { ...e, name: 'evidence-9.csv' } : e));
  const p = verify(withManifest(renamed), names);
  assert.ok(p.includes('missing file evidence-2.csv') && p.includes('unexpected file evidence-9.csv'), p.join(' | '));
});

test('a missing or an extra file is caught even when the manifest was rewritten to agree with it', async () => {
  const { names, entries } = await make();
  const dropped = withManifest(entries.filter((e) => e.name !== 'case-text-3.txt'));
  const p1 = verify(dropped, names);
  assert.ok(p1.includes('missing file case-text-3.txt') && p1.includes('MANIFEST.txt does not list case-text-3.txt'), p1.join(' | '));
  const extra = withManifest([...entries, { name: 'notes.txt', bytes: te.encode('added') }]);
  assert.ok(verify(extra, names).includes('unexpected file notes.txt'), 'an extra file listed in a rewritten manifest was accepted');
});

test('the file list is not taken from MANIFEST.txt: a manifest that drops a line fails even if every file is intact', async () => {
  const { names, entries } = await make();
  const man = td.decode(entries.find((e) => e.name === 'MANIFEST.txt').bytes).split('\n').filter((l) => !/ case-text-1\.txt$/.test(l)).join('\n');
  const bad = rezip(entries.map((e) => (e.name === 'MANIFEST.txt' ? { ...e, bytes: te.encode(man) } : e)));
  const p = verify(bad, names);
  assert.ok(p.includes('case-text-1.txt is not in MANIFEST.txt'), p.join(' | '));
});

test('the manifest ties the bundle to the uploaded input: the listed SHA-256 is the hash of the source text', async () => {
  const { report, sources } = fixture();
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const man = td.decode(readZip(b.zip).find((e) => e.name === 'MANIFEST.txt').bytes);
  const seen = {};
  for (const s of sources) {
    const h = sha(Buffer.from(s.text, 'utf8'));
    const nm = neutralFileName(s.source, seen[s.source] = (seen[s.source] ?? -1) + 1);
    assert.ok(man.includes(`${h}`) && new RegExp(`${h}.*${nm}`).test(man), `${nm}: the manifest does not list the SHA-256 of the uploaded bytes`);
  }
  assert.match(man, /What the hashes prove:/);
  assert.match(man, /What they do not prove: who wrote this bundle/);
});
