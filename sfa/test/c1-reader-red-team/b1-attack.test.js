// Attacks on B1's chunked reader. A failing test here is a finding against B1's code, not against the harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, SETTLEMENT_COLUMNS as H } from '../../src/ingest/settlement.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { reopen } from './adapter-b1.mjs';

// F1: B1 collapses "duplicate" lines by a 53-bit non-cryptographic hash of the raw record (stream-settlement.js hash53). The two blobs below are two
// DIFFERENT 85-character SKUs whose lines have the same hash53 (found with a multi-collision search, a few hundred ms on one CPU). Both rows are -4,00.
// The summary total is -4,00, so one row has to be dropped for the settlement to reconcile. The reference sees two different rows and says mismatch (held).
// B1 sees a duplicate, drops a row that is not one, and reports ok_after_duplicate_collapse.
const X = 'QC8zXkPJy7xgx19OVNVwH9pOkjXzNVn2jSH3Pv8Utgz1ee7pxc67gjnKDsNPiCSVH7GUKTpbx5qBjhBCeymsV';
const Y = 'Qg9ZakPJy7xgx19OVNVwH9pOk87xOpkSEPhEIyudtgz1e34Vi967gjnW3Jd6iCSVHEcHwsI2emQBjhBCeymsV';
const hash53 = (s) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff); };
const mk = (o) => H.map((c) => o[c] ?? '').join('\t');
const line = (sku) => mk({ 'settlement-id': '9000002', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '404-1', 'marketplace-name': 'Amazon.es', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-4,00', 'posted-date': '2026-01-05', sku: 'P' + sku, 'quantity-purchased': '1' });
const file = () => new TextEncoder().encode([H.join('\t'), mk({ 'settlement-id': '9000002', 'settlement-start-date': '2026-01-01 00:00:00 UTC', 'settlement-end-date': '2026-02-01 00:00:00 UTC', 'deposit-date': '2026-02-03 00:00:00 UTC', 'total-amount': '-4,00', currency: 'EUR' }), line(X), line(Y)].join('\n') + '\n');
test('F1 precondition: the two lines differ but hash53 is equal', () => { assert.notEqual(line(X), line(Y)); assert.equal(hash53(line(X)), hash53(line(Y))); });
test('F1: two different rows with colliding hash53 are NOT collapsed as duplicates (reference: mismatch, both rows kept)', async () => {
  const b = file(); const d = decodeBytes(b); const ref = parseSettlement(d.text, { decode: d });
  assert.equal(ref.ok, true); assert.equal(ref.rows.length, 2); assert.equal(ref.reconcile[0].status, 'mismatch');
  const got = await parseSettlementStream(reopen([b]), {});
  assert.equal(got.ok, true);
  assert.equal(got.rows.length, ref.rows.length, 'B1 dropped a row that is not a duplicate');
  assert.equal(got.reconcile[0].status, ref.reconcile[0].status);
});

// ---- source misbehaviour across the passes (B1 reads each source up to 3 times) ----
import { CASES } from './fixtures.mjs';
import { splitEvery } from './harness.mjs';
const good = () => CASES.quoted_multiline();
const chunksOf = (b, n = 9) => splitEvery(b, n);
const srcFailOnRead = (chunks, failRead, failAt) => { let reads = 0; return { kind: 'bytes', byteLength: chunks.reduce((n, c) => n + c.length, 0), chunks: function* () { const r = ++reads; for (let i = 0; i < chunks.length; i++) { if (r === failRead && i === failAt) throw new Error('disk gone'); yield chunks[i]; } } }; };
for (const failRead of [1, 2, 3]) for (const at of [0, 3, 10]) {
  test(`source fails on read #${failRead} at chunk ${at}: refusal, no rows, no partial ok`, async () => {
    const r = await parseSettlementStream(srcFailOnRead(chunksOf(good()), failRead, at), {});
    if (r.ok) { const ref = parseSettlement(decodeBytes(good()).text, {}); assert.deepEqual(r.rows.length, ref.rows.length, 'ok:true with a different row count'); } else assert.ok(!r.rows || r.rows.length === 0);
  });
}
test('source content changes only on the 3rd read (head read is read 1? either way): refused or identical to one consistent version', async () => {
  const a = good(); const b = Uint8Array.from(a); const i = b.findIndex((v, k) => k > 400 && v === 0x2d); b[i] = 0x2b;
  for (const flipRead of [1, 2, 3]) {
    let reads = 0; const ca = chunksOf(a), cb = chunksOf(b);
    const src = { kind: 'bytes', byteLength: a.length, chunks: function* () { const r = ++reads; for (const c of (r === flipRead ? cb : ca)) yield c; } };
    const r = await parseSettlementStream(src, {}); if (!r.ok) continue;
    const refA = parseSettlement(decodeBytes(a).text, {}), refB = parseSettlement(decodeBytes(b).text, {});
    const sumOf = (x) => x.rows.reduce((t, y) => t + y.amount, 0);
    assert.ok(sumOf(r) === sumOf(refA) || sumOf(r) === sumOf(refB), `flip on read ${flipRead}: result mixes two versions`);
  }
});
test('declared byteLength is a lie (smaller than the data): not trusted for the size limit', async () => {
  const b = good(); const src = { kind: 'bytes', byteLength: 10, chunks: function* () { yield b; } };
  const r = await parseSettlementStream(src, { maxBytes: 100 });
  assert.equal(r.ok, false, 'a ' + b.length + ' byte source passed a 100 byte limit by declaring 10 bytes');
});
test('declared byteLength larger than the data: no crash, same rows as the reference or a refusal', async () => {
  const b = good(); const src = { kind: 'bytes', byteLength: b.length + 1000, chunks: function* () { yield b; } };
  const r = await parseSettlementStream(src, {}); if (r.ok) assert.equal(r.rows.length, parseSettlement(decodeBytes(b).text, {}).rows.length);
});
test('a hook that throws (onProgress, isCancelled) does not turn into a partial success', async () => {
  const b = good();
  const r1 = await parseSettlementStream(srcFailOnRead(chunksOf(b), 0, 0), { onProgress() { throw new Error('ui died'); } });
  if (r1.ok) assert.equal(r1.rows.length, parseSettlement(decodeBytes(b).text, {}).rows.length);
  const r2 = await parseSettlementStream(srcFailOnRead(chunksOf(b), 0, 0), { isCancelled() { throw new Error('boom'); } });
  assert.equal(r2.ok, false);
});
test('cancel mid-pass returns CANCELLED with no rows', async () => {
  let n = 0; const r = await parseSettlementStream(srcFailOnRead(chunksOf(good(), 5), 0, 0), { isCancelled: () => ++n > 3 });
  assert.equal(r.ok, false); assert.ok(!r.rows || r.rows.length === 0);
});
test('one-shot async generator source is refused loudly (NOT_RE_READABLE), never half-read', async () => {
  async function* g() { yield good(); }
  const r = await parseSettlementStream(g(), {}); assert.equal(r.ok, false);
});
test('chunks() returning a one-shot iterator that is exhausted on re-read: refusal, not an empty-file ok', async () => {
  const c = chunksOf(good()); const it = c[Symbol.iterator]();
  const src = { kind: 'bytes', byteLength: good().length, chunks: () => ({ [Symbol.iterator]: () => it }) };
  const r = await parseSettlementStream(src, {}); assert.equal(r.ok, false, 'ok:true from a source whose second read was empty');
});
// a single record bigger than the carry cap, and a long line with no line end
test('one line of 9 million characters without a line end: refused with RECORD_TOO_LARGE, quickly', async () => {
  const head = new TextEncoder().encode(H.join('\t') + '\n'); const big = new Uint8Array(9_000_000).fill(0x61);
  const t = Date.now(); const r = await parseSettlementStream({ kind: 'bytes', byteLength: head.length + big.length, chunks: function* () { yield head; for (let i = 0; i < big.length; i += 1 << 20) yield big.subarray(i, i + (1 << 20)); } }, {});
  assert.equal(r.ok, false); assert.ok(Date.now() - t < 20000, 'took ' + (Date.now() - t) + ' ms');
});
// explicit encoding and text kind, differential
test('explicit encoding label windows-1252 across 1-byte chunks equals the reference', async () => {
  const b = CASES.multibyte_utf8(); const d = decodeBytes(b, { encoding: 'windows-1252' }); const ref = parseSettlement(d.text, { decode: d });
  const r = await parseSettlementStream({ kind: 'bytes', byteLength: b.length, chunks: function* () { for (const c of splitEvery(b, 1)) yield c; } }, { encoding: 'windows-1252' });
  const { streaming, ...got } = r; assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(ref)));
});
test('text-kind source with a BOM only in the first chunk equals the string path', async () => {
  const t = '\uFEFF' + new TextDecoder().decode(good()); const ref = parseSettlement(t, {});
  const r = await parseSettlementStream({ kind: 'text', byteLength: t.length, chunks: function* () { for (let i = 0; i < t.length; i += 7) yield t.slice(i, i + 7); } }, {});
  const { streaming, ...got } = r; assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(ref)));
});
test('text-kind source splitting a surrogate pair between chunks equals the string path', async () => {
  const t = new TextDecoder().decode(CASES.multibyte_utf8()); const ref = parseSettlement(t, {}); const k = t.indexOf('\u{1F600}') + 1;
  const r = await parseSettlementStream({ kind: 'text', byteLength: t.length, chunks: function* () { yield t.slice(0, k); yield t.slice(k); } }, {});
  const { streaming, ...got } = r; assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(ref)));
});

// row-cap boundary: B1 and the reference must agree for every cap and every row count around it, with blank and trailing-blank lines
test('row cap boundary: same verdict as the reference at cap-1, cap, cap+1 with blank lines and chunking', async () => {
  const mkRows = (n, blanks) => { const rows = []; for (let i = 0; i < n; i++) { rows.push(line('R' + i)); if (blanks && i % 2 === 0) rows.push(''); } return rows; };
  const sm = mk({ 'settlement-id': '9000002', 'total-amount': '0,00', currency: 'EUR' });
  for (const cap of [3, 4, 5, 8]) for (const n of [cap - 3, cap - 2, cap - 1, cap, cap + 1, cap + 2]) for (const blanks of [false, true]) for (const trail of ['', '\n\n', '\r\n']) {
    if (n < 0) continue; const b = new TextEncoder().encode([H.join('\t'), sm, ...mkRows(n, blanks)].join('\n') + '\n' + trail);
    const ref = parseSettlement(decodeBytes(b).text, { maxRows: cap });
    for (const size of [1, 17, 1e6]) {
      const got = await parseSettlementStream(reopen(splitEvery(b, size)), { maxRows: cap });
      assert.equal(got.ok, ref.ok, `cap ${cap} n ${n} blanks ${blanks} trail ${JSON.stringify(trail)} size ${size}: ok ${got.ok} vs ${ref.ok} (${got.error} vs ${ref.error})`);
      assert.equal(got.error, ref.error); if (ref.ok) assert.equal(got.rows.length, ref.rows.length);
    }
  }
});

// F3b (heavy, set C1_HEAVY=1, about 45 s): B1's budget refuses a file when rows x 330 + decoded bytes x 9 is over the heap limit. The probe rows (unique order id and SKU with a
// 30 char tail, 179 bytes per row, so 330 + 9 x 179 = 1941 bytes modelled per row) are modelled at 90% of the budget. A run the model accepts must end in a result or a refusal, never a process abort.
// Measured on 1 CPU / 2 GB, default heap 1070 MB, runAuditStream: 450,000 rows (model 82%) ok in 41 s; 500,000 (91%) SIGABRT; 540,000 (98%) SIGABRT; 600,000 refused cleanly.
import { spawnSync } from 'node:child_process';
import v8 from 'node:v8';
test('F3b: runAuditStream at 90% of the modelled memory budget with wide unique rows ends in a result, not a process abort', { skip: process.env.C1_HEAVY ? false : 'heavy: set C1_HEAVY=1' }, () => {
  const rows = Math.floor(0.90 * v8.getHeapStatistics().heap_size_limit / 1941);
  const r = spawnSync('node', [new URL('./mem-probe.mjs', import.meta.url).pathname, String(rows), 'unique', 'audit'], { encoding: 'utf8', timeout: 110000 });
  assert.equal(r.status, 0, rows + ' rows (accepted by the model): child exited ' + r.status + ' signal ' + r.signal + ' (' + (r.stderr || '').split('\n').find((l) => /heap|memory/i.test(l)) + ')');
});
// F7: peak heap growth of the parse at 300k simple rows. Retained rows are the same before and after the F1 fix (about 83 MB); the PEAK doubled (95 MB at 06ed491, 190 to 226 MB now).
// The transient is what decides whether a run near the budget survives.
test('F7: peak heap growth while parsing 300k rows stays under 150 MB (06ed491 measured 94 to 96)', () => {
  const r = spawnSync('node', ['--expose-gc', new URL('./heap-probe.mjs', import.meta.url).pathname], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr); const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(o.ok, true); assert.ok(o.retainedAfterGcMB < 120, 'retained ' + o.retainedAfterGcMB); assert.ok(o.peakGrowthMB < 150, 'peak growth ' + o.peakGrowthMB + ' MB, retained ' + o.retainedAfterGcMB + ' MB');
});

// F3c shapes (heavy): each must end with exit 0 (a result or a clean refusal), never an abort (134) or a kill.
const SHAPES = [
  { name: 'wide unique 540k default heap', args: ['540000', 'unique', 'audit'], heap: null },
  { name: 'wide unique 999,990 heap 1700', args: ['999990', 'unique', 'audit'], heap: 1700 },
  { name: '4 files x 100k unique default heap', args: ['100000', 'unique', 'audit', '4'], heap: null },
  { name: '300k rows with 400-char SKUs default heap', args: ['300000', 'wide400', 'audit'], heap: null },
  { name: '600k rows, 3000 SKUs with fee steps default heap', args: ['600000', 'steps', 'audit'], heap: null },
];
for (const sh of SHAPES) test('F3c shape: ' + sh.name + ' exits 0', { skip: process.env.C1_HEAVY ? false : 'heavy: set C1_HEAVY=1' }, () => {
  const r = spawnSync('node', [...(sh.heap ? ['--max-old-space-size=' + sh.heap] : []), new URL('./mem-probe.mjs', import.meta.url).pathname, ...sh.args], { encoding: 'utf8', timeout: 110000 });
  assert.equal(r.status, 0, sh.name + ': exit ' + r.status + ' signal ' + r.signal);
});
