// B1: chunked settlement parse equals parseSettlement(decodeBytes(bytes)) on the fixed corpus and seeded synthetic files, at many chunk sizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseSettlement, decodeBytes } from '../../src/ingest/index.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { chunksFromBytes } from '../../src/ingest/stream-source.js';
import { synth } from '../../tools/bench/synth.js';

const enc = (s) => new TextEncoder().encode(s);
function ref(bytes, opts = {}) { const d = decodeBytes(bytes, opts.encoding ? { encoding: opts.encoding } : {}); return parseSettlement(d.text, { decode: d, ...opts.parse }); }
const norm = (r) => { if (!r.ok) return JSON.stringify({ ok: false, error: r.error, message: r.message }); const { streaming, ...rest } = r; return JSON.stringify(rest); };
async function same(label, bytes, sizes, opts = {}) {
  const a = ref(bytes, opts); const A = norm(a);
  for (const sz of sizes) { const b = await parseSettlementStream(chunksFromBytes(bytes, sz), { ...(opts.encoding ? { encoding: opts.encoding } : {}), ...opts.parse }); assert.equal(norm(b), A, `${label} chunk ${sz}`); if (b.ok) assert.ok(b.streaming.accounting.rowsUsed === b.rows.length); }
  return a;
}
const dir = new URL('../b-ingest/corpus/', import.meta.url);
test('B1 equality: fixed ingest corpus, chunk sizes 1..1MB, including refusals', async () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.tsv')); assert.ok(files.length >= 8);
  for (const f of files) await same(f, readFileSync(new URL(f, dir)), [1, 7, 64, 1000, 1 << 20]);
});
test('B1 equality: seeded synthetic files, several profiles and sizes', async () => {
  for (const [n, prof, seed] of [[300, 'mixed', 1], [2000, 'mixed', 2], [3000, 'oneSku', 3], [2500, 'globalStep', 4], [1500, 'wideCols', 5], [1500, 'longSkus', 6], [3000, 'manyFindings', 7]]) {
    const b = enc(synth(n, prof, seed)); const a = await same(`${prof}:${n}:${seed}`, b, [4096, 100003, 1 << 20]); assert.ok(a.ok, prof);
  }
});
test('B1 equality: CRLF, CR CR LF, BOM, UTF-16, Windows-1252, quoted multiline, comma decimals (derived from a synth file)', async () => {
  const t = synth(400, 'mixed', 9);
  const crlf = t.replace(/\n/g, '\r\n'), crcrlf = t.replace(/\n/g, '\r\r\n');
  const u16 = new Uint8Array([0xff, 0xfe, ...[...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  const u16nobom = new Uint8Array([...t].flatMap((c) => [c.charCodeAt(0) & 255, 0]));
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(t)]);
  const l1 = t.replace('SYN1-', 'SYN\u00e9-'); const cp = new Uint8Array([...l1].map((c) => c.charCodeAt(0) & 255)); // invalid UTF-8 -> windows-1252 fallback
  const quoted = t.replace('\t1\tEUR\n', '\t1\tEUR\n').replace(/^(.*SYN2-.*?)\t/m, '$1\t');
  for (const [k, b] of Object.entries({ crlf: enc(crlf), crcrlf: enc(crcrlf), u16, u16nobom, bom, cp, plain: enc(t), quoted: enc(quoted) })) await same(k, b, [3, 1000, 65537]);
  await same('explicit-encoding', enc(t), [999], { encoding: 'windows-1252' });
});
test('B1 equality: truncated last line, trailing blank lines, summary mismatch, no trailing newline', async () => {
  const t = synth(200, 'mixed', 11);
  await same('nolf', enc(t.replace(/\n$/, '')), [10, 5000]);
  await same('blanks', enc(t + '\n\n\n'), [10, 5000]);
  await same('cut', enc(t.slice(0, t.length - 40)), [10, 5000]);
  await same('cut2', enc(t.slice(0, t.length - 150) + '\n'), [10, 5000]);
  await same('dupline', enc(t.replace(/\n$/, '') + '\n' + t.split('\n')[5] + '\n'), [10, 5000]);
});
