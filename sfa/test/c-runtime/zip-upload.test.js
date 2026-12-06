import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { runJob } from '../../src/runtime/worker-core.js';
import * as api from '../../src/index.js';
import { runAudit } from '../../src/index.js';
import { preflight } from '../../src/runtime/budget.js';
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

const collect = async (input, opts) => { const m = []; await runJob(1, input, (x) => m.push(x), opts); return m; };

test('a zip is budgeted at its unpacked size: it passes on compressed size and must fail on unpacked', async () => {
  const z = zip([{ name: 'r.txt', data: Buffer.alloc(62e6, 65) }]);
  assert.ok(z.length < 1e6, 'the zip itself is tiny');
  assert.equal(preflight([{ name: 'r.zip', bytes: z }]).ok, true, 'on compressed size it would pass');
  let decoded = 0; const deps = { ...api, decodeBytes: (...a) => { decoded++; return api.decodeBytes(...a); } };
  const m = await collect({ settlements: [{ name: 'r.zip', bytes: z }] }, { deps });
  const last = m.at(-1); assert.equal(last.type, 'error'); assert.equal(last.code, 'TOO_LARGE'); assert.equal(decoded, 0); assert.ok(!m.some((x) => x.type === 'result'));
});
test('the refusal is the existing refusal, same code and same words as the same size uploaded directly', async () => {
  const z = zip([{ name: 'r.txt', data: Buffer.alloc(62e6, 65) }]);
  const viaZip = (await collect({ settlements: [{ name: 'r.zip', bytes: z }] })).at(-1);
  const direct = (await collect({ settlements: [{ name: 'r.zip', bytes: Buffer.alloc(62e6, 65) }] })).at(-1);
  assert.equal(viaZip.code, direct.code); assert.equal(viaZip.message, direct.message);
  assert.match(viaZip.message, /Nothing was checked/);
});
test('zips spread over several uploads add up: two that fit alone are refused together, in the total-size words', async () => {
  const one = () => zip([{ name: 'r.txt', data: Buffer.alloc(31e6, 65) }]);
  const m = (await collect({ settlements: [{ name: 'a.zip', bytes: one() }, { name: 'b.zip', bytes: one() }] })).at(-1);
  assert.equal(m.code, 'TOO_LARGE'); assert.match(m.message, /add up to 62 MB/);
});
test('a normal zip of a normal settlement reaches the reader and gives the same report as the plain file', async () => {
  const g = generate({ seed: 3 }); const file = g.files[0];
  const plain = (await collect({ settlements: [{ name: 's.txt', bytes: Buffer.from(file) }] })).at(-1);
  const zipped = (await collect({ settlements: [{ name: 's.zip', bytes: zip([{ name: 's.txt', data: file }]) }] })).at(-1);
  assert.equal(plain.type, 'result'); assert.equal(zipped.type, 'result');
  assert.deepEqual(zipped.report, plain.report);
  assert.deepEqual(plain.report, runAudit({ settlements: [file] }));
});
test('a damaged zip gets the reader\'s own plain refusal and nothing runs', async () => {
  const z = zip([{ name: 's.txt', data: 'abc\n' }]); z[z.length - 1] ^= 0xFF; const bad = z.slice(0, z.length - 30);
  const m = (await collect({ settlements: [{ name: 's.zip', bytes: bad }] })).at(-1); assert.equal(m.type, 'error'); assert.equal(m.code, 'ARCHIVE_DAMAGED');
});
