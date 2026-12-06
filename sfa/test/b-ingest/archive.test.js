import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readZip, expandArchives, looksLikeZip, unsafePath, crc32, decodeBytes, parseSettlement } from '../../src/ingest/index.js';
import { logFromSettlementText } from '../../src/process/index.js';
import { generate } from '../../gen/generate.js';

// Test-only zip writer. o: { method 0|8, flags, lieUsize, lieCsize, lieCrc, localName, version } per entry; z: { comment, disk, count }.
function zip(entries, z = {}) {
  const parts = []; const cd = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const data = Buffer.from(e.data ?? '');
    const method = e.method ?? 8; const comp = e.rawComp ?? (method === 8 ? zlib.deflateRawSync(data) : data);
    const crc = e.lieCrc ?? zlib.crc32(data); const usize = e.lieUsize ?? data.length; const csize = e.lieCsize ?? comp.length; const flags = e.flags ?? 0;
    const lname = Buffer.from(e.localName ?? e.name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034B50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(csize, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(lname.length, 26);
    parts.push(lh, lname, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014B50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(csize, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    cd.push(ch, name); off += 30 + lname.length + comp.length;
  }
  const cdb = Buffer.concat(cd); const comment = Buffer.from(z.comment ?? '');
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054B50, 0); eo.writeUInt16LE(z.disk ?? 0, 4); eo.writeUInt16LE(z.cdDisk ?? 0, 6); eo.writeUInt16LE(z.thisCount ?? entries.length, 8); eo.writeUInt16LE(z.count ?? entries.length, 10); eo.writeUInt32LE(cdb.length, 12); eo.writeUInt32LE(off, 16); eo.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...parts, cdb, eo, comment]));
}
const TXT = 'settlement-id\tamount\nS1\t1.00\n';
const refused = async (bytes, code, opts) => { const r = await readZip(bytes, opts); assert.equal(r.ok, false, 'should be refused'); assert.equal(r.error, code, r.message); return r; };

test('zip helper itself is a valid zip: Node can see the bytes start like one, and crc32 agrees with zlib', () => {
  assert.equal(looksLikeZip(zip([{ name: 'a.txt', data: TXT }])), true); assert.equal(looksLikeZip(new Uint8Array([1, 2, 3, 4])), false);
  const b = Buffer.from('hello world'); assert.equal(crc32(b), zlib.crc32(b));
});
test('stored and deflated entries come back byte for byte', async () => {
  const r = await readZip(zip([{ name: 'a.txt', data: TXT, method: 0 }, { name: 'dir/b.tsv', data: TXT.repeat(50) }]));
  assert.equal(r.ok, true); assert.deepEqual(r.entries.map((x) => x.name), ['a.txt', 'dir/b.tsv']);
  assert.equal(Buffer.from(r.entries[0].bytes).toString(), TXT); assert.equal(Buffer.from(r.entries[1].bytes).toString(), TXT.repeat(50));
});
test('entries that are not reports are listed with a plain reason and never opened', async () => {
  const r = await readZip(zip([{ name: 'r.txt', data: TXT }, { name: '__MACOSX/._r.txt', data: 'x' }, { name: 'logo.pdf', data: '%PDF' }, { name: 'inner.zip', data: 'PK' }, { name: 'folder/', data: '', method: 0 }]));
  assert.equal(r.ok, true); assert.deepEqual(r.entries.map((x) => x.name), ['r.txt']);
  assert.deepEqual(r.skipped.map((s) => s.name).sort(), ['__MACOSX/._r.txt', 'inner.zip', 'logo.pdf']); assert.ok(r.skipped.every((s) => s.why.length > 10));
});
test('non-zip files pass through untouched; a zip is replaced by its reports, named after the zip', async () => {
  const plain = { name: 'plain.txt', bytes: new Uint8Array(Buffer.from(TXT)) };
  const r = await expandArchives([plain, { name: 'all.zip', bytes: zip([{ name: 'm1.txt', data: TXT }, { name: 'm2.txt', data: TXT }]) }]);
  assert.equal(r.ok, true); assert.equal(r.files[0], plain); assert.deepEqual(r.files.slice(1).map((f) => f.name), ['all.zip / m1.txt', 'all.zip / m2.txt']);
  assert.ok(r.notes.some((n) => /2 report files were taken out of the zip/.test(n)));
});
test('INTEGRATION: a zipped generator settlement gives exactly the rows of the unzipped file, and the same process view', async () => {
  const g = generate({ seed: 3, days: 28 }); const text = g.files[0];
  const r = await expandArchives([{ name: 'month.zip', bytes: zip([{ name: 'settlement.txt', data: text }]) }]);
  assert.equal(r.ok, true); const inner = decodeBytes(r.files[0].bytes).text; assert.equal(inner, text);
  assert.deepEqual(parseSettlement(inner).rows, parseSettlement(text).rows);
  const a = logFromSettlementText(inner, { origin: 'synthetic' }), b = logFromSettlementText(text, { origin: 'synthetic' });
  assert.deepEqual(a.log.events, b.log.events); assert.ok(a.log.events.length > 100);
});
// ---- zip bombs
test('BOMB 1: an entry that CLAIMS a huge size is refused before anything is inflated', async () => {
  const r = await refused(zip([{ name: 'a.txt', data: 'x', lieUsize: 4_000_000_000 }]), 'ARCHIVE_ENTRY_TOO_LARGE'); // one file over the per-file cap, not the archive's total
  assert.match(r.message, /^A file inside this zip would unpack to 4000 MB\. The limit is 60 MB per file\. Nothing was opened\./);
  // A one-month report has nothing to split by date, so the sentence names the case and the marketplace split (C1 D2).
  assert.match(r.message, /A single report over that limit cannot be read here, and a one-month report has no smaller date range to split into: split it by marketplace/);
});
test('BOMB 2: an entry that LIES about a small size but really unpacks to 60 MB is stopped at the claimed size (small allocation, not a 60 MB one)', async () => {
  const big = Buffer.alloc(60_000_000); const comp = zlib.deflateRawSync(big);
  assert.ok(comp.length < 100_000, 'the bomb is small on disk: ' + comp.length);
  const before = process.memoryUsage().arrayBuffers;
  await refused(zip([{ name: 'a.txt', data: 'x', rawComp: comp, lieUsize: 100, lieCrc: 0 }]), 'ARCHIVE_ENTRY_SIZE_LIE'); // unpacks past its own declared size: a damaged or hostile file, not a size policy
  assert.ok(process.memoryUsage().arrayBuffers - before < 20_000_000, 'did not hold the 60 MB');
});
test('BOMB 3: honest size above the per-file cap is refused (cap lowered to keep the test small)', async () => {
  await refused(zip([{ name: 'a.txt', data: Buffer.alloc(3_000_000) }]), 'ARCHIVE_ENTRY_TOO_LARGE', { maxEntryBytes: 1_000_000 });
});
test('BOMB 4: several honest entries that together pass the total cap are refused', async () => {
  const d = Buffer.alloc(400_000, 65);
  await refused(zip([{ name: 'a.txt', data: d }, { name: 'b.txt', data: d }, { name: 'c.txt', data: d }]), 'ARCHIVE_TOO_LARGE_UNPACKED', { maxTotalBytes: 1_000_000 });
});
test('BOMB 5: the total cap also holds across two zips handed over together', async () => {
  const d = Buffer.alloc(600_000, 65); const f = (n) => ({ name: n, bytes: zip([{ name: 'a.txt', data: d }]) });
  const r = await expandArchives([f('1.zip'), f('2.zip')], { maxTotalBytes: 1_000_000 }); assert.equal(r.ok, false); assert.equal(r.error, 'ARCHIVE_TOO_LARGE_UNPACKED'); assert.equal(r.name, '2.zip');
});
test('BOMB 6: too many items, and too many report files, are refused', async () => {
  const many = (k) => zip(Array.from({ length: k }, (_, i) => ({ name: `f${i}.txt`, data: 'x', method: 0 })));
  // The two caps are separate defects with separate fixes: too many items in the zip, versus too many report files inside it.
  await refused(many(30), 'ARCHIVE_TOO_MANY_FILES'); await refused(many(5), 'ARCHIVE_TOO_MANY', { maxEntries: 4 }); await refused(many(5), 'ARCHIVE_TOO_MANY_FILES', { maxFiles: 3 }); assert.equal((await readZip(many(20))).ok, true);
});
test('BOMB 7: an archive file over the size limit is refused before it is parsed', async () => {
  const r = await refused(new Uint8Array(2000), 'ARCHIVE_TOO_LARGE', { maxArchiveBytes: 1000 });
  // The size of a zip says nothing about one report being too long: a year of monthly files is a normal thing to upload, so the remedy is
  // to add them in smaller groups, not to split a report by date.
  assert.match(r.message, /Add the report files inside it in smaller groups/);
  assert.doesNotMatch(r.message, /split the report into smaller date ranges/);
});
// ---- path traversal
test('TRAVERSAL: names that leave the folder refuse the WHOLE archive, even next to a good report', async () => {
  for (const bad of ['../evil.txt', '/etc/evil.txt', 'a/../../evil.txt', 'C:/evil.txt', 'a\\..\\evil.txt', 'ok\u0000.txt', 'x/..']) {
    const r = await refused(zip([{ name: 'good.txt', data: TXT }, { name: bad, data: 'x' }]), 'ARCHIVE_UNSAFE_PATH'); assert.match(r.message, /^This zip file contains an item whose name tries to reach outside its own folder\. Nothing was opened\./);
  }
});
test('TRAVERSAL: the path rule itself, both ways', () => {
  for (const s of ['../a', '/a', 'a/../b', 'C:a', 'a\\b', 'a\u0000b', '..']) assert.equal(unsafePath(s), true, s);
  for (const s of ['a.txt', 'dir/a.txt', 'a..b/c.txt', 'my..file.txt']) assert.equal(unsafePath(s), false, s);
});
test('TRAVERSAL: an unsafe name is refused even when the entry would be skipped as a non-report', async () => { await refused(zip([{ name: '../x.pdf', data: 'x' }]), 'ARCHIVE_UNSAFE_PATH'); });
// ---- other hostile shapes
test('a local header whose name differs from the directory entry is refused', async () => { await refused(zip([{ name: 'a.txt', data: TXT, localName: 'b.txt' }]), 'ARCHIVE_DAMAGED'); });
test('a checksum that does not match is refused; so is a size that does not match', async () => {
  await refused(zip([{ name: 'a.txt', data: TXT, lieCrc: 123 }]), 'ARCHIVE_DAMAGED'); await refused(zip([{ name: 'a.txt', data: TXT, lieUsize: TXT.length + 5 }]), 'ARCHIVE_DAMAGED');
});
test('encrypted, unsupported compression, extra-large format, split archive and duplicate names are each refused with their own code', async () => {
  await refused(zip([{ name: 'a.txt', data: TXT, flags: 1 }]), 'ARCHIVE_ENCRYPTED');
  await refused(zip([{ name: 'a.txt', data: TXT, method: 12, rawComp: Buffer.from('zzz') }]), 'ARCHIVE_UNSUPPORTED');
  const xl = await refused(zip([{ name: 'a.txt', data: TXT }], { count: 0xFFFF, thisCount: 0xFFFF }), 'ARCHIVE_UNSUPPORTED'); assert.match(xl.message, /extra-large zip format/);
  await refused(zip([{ name: 'a.txt', data: TXT }], { disk: 1 }), 'ARCHIVE_UNSUPPORTED');
  await refused(zip([{ name: 'a.txt', data: TXT }, { name: 'a.txt', data: TXT }]), 'ARCHIVE_DUPLICATE_NAME');
});
test('garbage, a truncated archive and a deflate stream that is not valid are refused, never thrown', async () => {
  const good = zip([{ name: 'a.txt', data: TXT.repeat(20) }]);
  await refused(good.subarray(0, good.length - 10), 'ARCHIVE_DAMAGED'); await refused(new Uint8Array(Buffer.from('PK\u0003\u0004 not really a zip file at all.....')), 'ARCHIVE_DAMAGED');
  await refused(zip([{ name: 'a.txt', data: TXT, rawComp: Buffer.from('this is not deflate data!!!') }]), 'ARCHIVE_DAMAGED');
  await refused(new Uint8Array(0), 'ARCHIVE_DAMAGED');
});
test('a zip with no readable report in it is refused with a plain sentence', async () => {
  const r = await expandArchives([{ name: 'x.zip', bytes: zip([{ name: 'a.pdf', data: '%PDF' }]) }]); assert.equal(r.ok, false); assert.equal(r.error, 'ARCHIVE_NO_REPORT'); assert.match(r.message, /no report file we can read/);
});
test('a fake end-of-archive marker hidden in the comment does not fool the reader', async () => {
  const fake = Buffer.alloc(22); fake.writeUInt32LE(0x06054B50, 0); fake.writeUInt16LE(7, 8); fake.writeUInt16LE(7, 10); fake.writeUInt32LE(0xFFFFFFF0, 16);
  const r = await readZip(zip([{ name: 'a.txt', data: TXT }], { comment: fake.toString('latin1') }));
  assert.equal(r.ok, true); assert.equal(r.entries.length, 1);
});
test('every refusal is plain words: no internal term, and always says nothing was opened', async () => {
  const cases = [zip([{ name: 'a.txt', data: 'x', lieUsize: 4e9 }]), zip([{ name: '../a.txt', data: 'x' }]), zip([{ name: 'a.txt', data: TXT, flags: 1 }]), zip([{ name: 'a.txt', data: TXT, lieCrc: 1 }]), new Uint8Array(30), zip([{ name: 'a.txt', data: TXT }], { count: 0xFFFF }), zip([{ name: 'a.txt', data: TXT }, { name: 'a.txt', data: TXT }])];
  for (const c of cases) { const r = await readZip(c); assert.equal(r.ok, false); assert.match(r.message, /Nothing was opened\./); for (const bad of ['undefined', 'NaN', 'crc', 'header', 'zip64', 'stream', 'buffer', 'evidence', 'snapshot', 'ARCHIVE_']) assert.ok(!r.message.toLowerCase().includes(bad.toLowerCase()), bad + ' in: ' + r.message); }
});
// ---- measured cost (stated sizes; asserts only a loose ceiling so a slow machine does not fail, the numbers are printed)
test('MEASURE: unpack time and memory on stated sizes (loose ceiling, numbers printed)', async () => {
  const g = generate({ seed: 11, days: 56 }); const text = g.files.join('\n'); const rep = Math.ceil(20e6 / text.length); const big = Buffer.from(text.repeat(rep));
  const z = zip([{ name: 'big.txt', data: big }]); const t0 = performance.now(); const r = await readZip(z); const ms = performance.now() - t0;
  console.log(`# MEASURE zip ${(z.length / 1e6).toFixed(2)} MB -> ${(big.length / 1e6).toFixed(1)} MB unpacked in ${ms.toFixed(0)} ms (${(big.length / 1e6 / (ms / 1000)).toFixed(0)} MB/s), node ${process.version}`);
  assert.equal(r.ok, true); assert.equal(r.entries[0].bytes.length, big.length); assert.ok(ms < 20000);
});
