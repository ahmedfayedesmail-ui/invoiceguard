// B1: the chunked reader equals readTable record for record. Seeded, hostile alphabet, every split offset plus random multi-way splits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTable } from '../../src/ingest/reader.js';
import { createRecordStream } from '../../src/ingest/stream-reader.js';

const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const ALPHA = ['a', 'b', '1', ' ', '\t', '\t', '"', '"', '""', '\n', '\r', '\r\n', '\r\r\n', 'x"y', '"\t"'];
const gen = (r, len) => { let s = ''; for (let i = 0; i < len; i++) s += ALPHA[Math.floor(r() * ALPHA.length)]; return s; };
const strip = (recs) => recs.map((x) => JSON.stringify(x));
function viaStream(parts, opts) { const rs = createRecordStream(opts); const out = []; for (const p of parts) for (const x of rs.push(p)) out.push(x); for (const x of rs.finish()) out.push(x); return { records: out, counts: rs.counts }; }

test('B1 reader: equals readTable for every single split offset (600 seeded texts)', () => {
  const r = rng(20261202); let checked = 0;
  for (let t = 0; t < 600; t++) {
    const text = gen(r, 1 + Math.floor(r() * 40)); const ref = readTable(text);
    for (let k = 0; k <= text.length; k++) {
      const got = viaStream([text.slice(0, k), text.slice(k)]);
      assert.deepEqual(strip(got.records), strip(ref.records), `text ${JSON.stringify(text)} split ${k}`);
      assert.deepEqual(got.counts, ref.counts, `counts ${JSON.stringify(text)} split ${k}`); checked++;
    }
  }
  assert.ok(checked > 10000);
});

test('B1 reader: equals readTable for random many-way splits, tiny maxQuoted, long texts (400 seeded)', () => {
  const r = rng(777);
  for (let t = 0; t < 400; t++) {
    const text = gen(r, 50 + Math.floor(r() * 400)); const opts = r() < 0.5 ? { maxQuoted: 3 + Math.floor(r() * 12) } : {};
    const ref = readTable(text, opts); const parts = []; let p = 0;
    while (p < text.length) { const l = 1 + Math.floor(r() * 30); parts.push(text.slice(p, p + l)); p += l; }
    const got = viaStream(parts, opts);
    assert.deepEqual(strip(got.records), strip(ref.records), JSON.stringify(text)); assert.deepEqual(got.counts, ref.counts);
  }
});

test('B1 reader: one character at a time equals readTable', () => {
  const r = rng(5); for (let t = 0; t < 200; t++) { const text = gen(r, 60); const ref = readTable(text); const got = viaStream([...text]); assert.deepEqual(strip(got.records), strip(ref.records)); assert.deepEqual(got.counts, ref.counts); }
});

test('B1 reader: quoted multiline record and CR LF / CR CR LF straddling a boundary', () => {
  const text = 'h1\th2\n"a\r\nb"\tc\r\r\nlast\tx\r\n';
  const ref = readTable(text); for (let k = 0; k <= text.length; k++) assert.deepEqual(strip(viaStream([text.slice(0, k), text.slice(k)]).records), strip(ref.records));
  assert.equal(ref.records[1].multiline, true);
});

test('B1 reader: a record bigger than the carry limit is refused loudly, never read partly', () => {
  const rs = createRecordStream(); assert.throws(() => { for (let i = 0; i < 20; i++) rs.push('x'.repeat(1_000_000)); }, (e) => e.code === 'RECORD_TOO_LARGE');
});
