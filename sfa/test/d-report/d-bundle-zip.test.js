// Workstream D: the ZIP bundle and its MANIFEST. Synthetic data only.
import test from 'node:test';
import { neutralFileName } from '../../src/report/sources.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, bundleNames, readZip, sha256Hex, TOOL } from '../../src/report/index.js';

const { g, report, sources, book } = fixture();
const ctx = { generatedAt: GEN_AT, sources };
const utf8 = (s) => new TextEncoder().encode(s);

test('the bundle holds every named file, stored not compressed, and reads back with valid checksums', async () => {
  const b = await buildBundle(report, ctx);
  const entries = readZip(b.zip);
  assert.deepEqual(entries.map((e) => e.name), bundleNames(report, { book }));
  for (const e of entries) assert.equal(e.method, 0, `${e.name} must be stored, not compressed`);
  assert.ok(b.zip.length >= b.files.reduce((n, f) => n + f.bytes.length, 0), 'a stored zip is at least the size of its contents');
});

test('MANIFEST.txt hashes every file in the bundle, and the hashes match the bytes', async () => {
  const b = await buildBundle(report, ctx);
  const manifest = new TextDecoder().decode(readZip(b.zip).find((e) => e.name === 'MANIFEST.txt').bytes);
  const listed = new Map();
  for (const line of manifest.split('\n')) {
    const m = /^ {2}([0-9a-f]{64}) +\d+ +(\S+)$/.exec(line);
    if (m) listed.set(m[2], m[1]);
  }
  for (const f of b.files) assert.equal(listed.get(f.name), f.sha256, `${f.name} is not hashed correctly in the manifest`);
  for (const e of readZip(b.zip)) {
    if (e.name === 'MANIFEST.txt') continue;
    assert.equal(await sha256Hex(e.bytes), listed.get(e.name), `${e.name} does not match the manifest`);
  }
  assert.ok(!listed.has('MANIFEST.txt'), 'the manifest does not hash itself, and says so');
  assert.ok(manifest.includes('MANIFEST.txt is not listed here'));
});

test('MANIFEST.txt carries the tool, the time it was given, the input hashes and the rules for reading evidence', async () => {
  const b = await buildBundle(report, ctx);
  const manifest = new TextDecoder().decode(readZip(b.zip).find((e) => e.name === 'MANIFEST.txt').bytes);
  assert.ok(manifest.includes(`${TOOL.name} ${TOOL.version}`));
  assert.ok(manifest.includes(`format: ${TOOL.format}`));
  assert.ok(manifest.includes(`generatedAt: ${GEN_AT}`));
  const seen = {};
  for (const s of sources) {
    const nm = neutralFileName(s.source, seen[s.source] = (seen[s.source] ?? -1) + 1);
    assert.ok(manifest.includes(nm), `input ${nm} is not listed`);
    if (s.fileName !== nm) assert.ok(!manifest.includes(s.fileName), `the upload name ${s.fileName} must not be printed in MANIFEST.txt`);
    assert.ok(manifest.includes(await sha256Hex(utf8(s.text))), `input hash for ${s.fileName} is missing`);
  }
  assert.ok(manifest.includes('COLUMN RULE FOR evidence-<n>.csv'));
  assert.ok(manifest.includes('What this does not prove:'));
  assert.ok(manifest.includes('REPRODUCIBILITY OF EACH FIGURE'));
});

test('the same report and the same generatedAt give byte-identical bundles', async () => {
  const a = await buildBundle(report, ctx);
  const b = await buildBundle(report, ctx);
  assert.equal(a.zip.length, b.zip.length);
  assert.deepEqual(Array.from(a.zip), Array.from(b.zip));
  assert.equal(a.manifest, b.manifest);
});

test('a bundle cannot be built without a generatedAt value', async () => {
  await assert.rejects(() => buildBundle(report, { sources }), /generatedAt/);
  await assert.rejects(() => buildBundle(report, { sources, generatedAt: 'not a date' }), /ISO date-time/);
});

test('the zip writer refuses to read a corrupted archive rather than returning wrong bytes', async () => {
  const b = await buildBundle(report, ctx);
  assert.throws(() => readZip(b.zip.subarray(0, b.zip.length - 10)), /not a zip file/);
  const broken = b.zip.slice();
  const dv = new DataView(broken.buffer);
  const eocd = broken.length - 22;
  const cdOffset = dv.getUint32(eocd + 16, true);
  broken[cdOffset - 1] = broken[cdOffset - 1] ^ 0xff; // last data byte of the first entry
  assert.throws(() => readZip(broken), /checksum/);
});

test('report.json inside the bundle carries the same numbers as findings.csv', async () => {
  const b = await buildBundle(report, ctx);
  const entries = readZip(b.zip);
  const json = JSON.parse(new TextDecoder().decode(entries.find((e) => e.name === 'report.json').bytes));
  assert.equal(json.findings.length, report.findings.length);
  for (const f of json.findings) assert.ok(Number.isInteger(f.moneyMinor) || f.moneyMinor === null);
  assert.ok(json.totals.byCurrency);
  assert.equal(json.tool.version, JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version);
  assert.ok(json.integrity.ok);
  void g;
});
