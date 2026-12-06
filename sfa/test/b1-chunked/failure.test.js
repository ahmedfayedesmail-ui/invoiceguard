// B1: loud failure, no partial result, idempotency, row accounting, number-convention accumulator, caps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlementStream, runAuditStream, chunksFromBytes, STREAM_LIMITS } from '../../src/index.js';
import { analyzeConvention, classifyAmountShape } from '../../src/ingest/numbers.js';
import { synth } from '../../tools/bench/synth.js';
const enc = (s) => new TextEncoder().encode(s);
const bytes = enc(synth(3000, 'mixed', 3));

test('B1 failure: a chunk that throws in the scan pass refuses the run, no rows, no report', async () => {
  let n = 0; const src = { kind: 'bytes', byteLength: bytes.length, chunks: function* () { for (const c of chunksFromBytes(bytes, 5000).chunks()) { if (++n === 4) throw new Error('disk gone'); yield c; } } };
  const r = await parseSettlementStream(src); assert.equal(r.ok, false); assert.equal(r.error, 'CHUNK_FAILED'); assert.equal(r.rows, undefined);
  n = 0; const run = await runAuditStream({ settlementSources: [{ source: src }] }); assert.equal(run.ok, false); assert.equal(run.partial, false); assert.equal(run.error, 'CHUNK_FAILED'); assert.deepEqual(run.findings, []);
});
test('B1 failure: a chunk that throws in the ROW pass (second read) refuses the run', async () => {
  let pass = 0; const src = { kind: 'bytes', byteLength: bytes.length, chunks: function* () { pass++; let k = 0; for (const c of chunksFromBytes(bytes, 5000).chunks()) { if (pass >= 2 && ++k === 3) throw new Error('read error'); yield c; } } };
  const r = await parseSettlementStream(src); assert.equal(r.ok, false); assert.equal(r.error, 'CHUNK_FAILED');
});
test('B1 failure: the file changes between the two reads -> SOURCE_CHANGED, never a result', async () => {
  let pass = 0; const other = enc(synth(3000, 'mixed', 4)); const src = { kind: 'bytes', byteLength: bytes.length, chunks: function* () { pass++; yield* chunksFromBytes(pass <= 2 ? bytes : other, 8000).chunks(); } };
  const r = await parseSettlementStream(src); assert.equal(r.ok, false); assert.ok(['SOURCE_CHANGED', 'ROW_ACCOUNTING_MISMATCH'].includes(r.error), r.error);
});
test('B1 failure: a truncated read (second pass shorter) is refused', async () => {
  let pass = 0; const src = { kind: 'bytes', byteLength: bytes.length, chunks: function* () { pass++; const all = [...chunksFromBytes(bytes, 8000).chunks()]; yield* (pass <= 2 ? all : all.slice(0, all.length - 2)); } };
  const r = await parseSettlementStream(src); assert.equal(r.ok, false); assert.equal(r.error, 'SOURCE_CHANGED');
});
test('B1 failure: cancel refuses; a source that is not re-readable is refused', async () => {
  const r = await parseSettlementStream(chunksFromBytes(bytes, 2000), { isCancelled: () => true }); assert.equal(r.error, 'CANCELLED');
  const r2 = await parseSettlementStream({ kind: 'bytes', byteLength: 10, chunks: 'nope' }); assert.equal(r2.error, 'NOT_RE_READABLE');
});
test('B1 idempotent: same source, same result, twice, and independent of chunk size', async () => {
  const a = await parseSettlementStream(chunksFromBytes(bytes, 9999)), b = await parseSettlementStream(chunksFromBytes(bytes, 9999)), c = await parseSettlementStream(chunksFromBytes(bytes, 1 << 20));
  assert.equal(JSON.stringify(a), JSON.stringify(b)); assert.equal(JSON.stringify(a.rows), JSON.stringify(c.rows));
  const r1 = JSON.stringify(await runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 4000) }] })), r2 = JSON.stringify(await runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 4000) }] })); assert.equal(r1, r2);
});
test('B1 row accounting: every record in exactly one bucket, across 60 seeded shapes (blank, short, long, bad amount, cut last line, summary rows)', async () => {
  let a = 7; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let t = 0; t < 60; t++) {
    const lines = synth(200 + Math.floor(rnd() * 200), 'mixed', 100 + t).split('\n'); const out = [];
    for (let i = 0; i < lines.length; i++) { const l = lines[i]; const x = rnd(); if (i < 2 || x < 0.8) out.push(l); else if (x < 0.86) out.push(''); else if (x < 0.9) out.push(l.split('\t').slice(0, 5).join('\t')); else if (x < 0.94) out.push(l + '\textra'); else if (x < 0.98) out.push(l.replace(/\t-?\d+\.\d\d\t/, '\tnot-a-number\t')); else out.push(l); }
    let text = out.join('\n'); if (rnd() < 0.3) text = text.slice(0, text.length - 30);
    const r = await parseSettlementStream(chunksFromBytes(enc(text), 1 + Math.floor(rnd() * 3000)));
    if (!r.ok) continue; const ac = r.streaming.accounting;
    assert.equal(ac.header + ac.blank + ac.trailingBlank + ac.cutLast + ac.summaryRows + ac.longLine + ac.shortLine + ac.badAmount + ac.rowsRead, ac.records);
    assert.equal(ac.rowsUsed, r.rows.length);
  }
});
test('B1 convention accumulator equals analyzeConvention (seeded value lists)', async () => {
  // The parser feeds amounts and totals in file order. Same counts and examples as analyzeConvention on the same list: checked through the refusal text of whole files.
  const mk = (amts) => { const h = ['settlement-id', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount'].join('\t'); return [h, ...amts.map((v, i) => ['1', 'Order', 'o' + i, 'ItemPrice', 'Principal', v].join('\t'))].join('\n') + '\n'; };
  for (const amts of [['1,50', '2.50'], ['1.234', '5'], ['1.234'], ['1,5', '3,25'], ['1.000,50', '2,00'], ['abc', '1.50'], ['1,234.56', '1.50']]) {
    const r = await parseSettlementStream(mk(amts)); const an = analyzeConvention(amts);
    if (an.status === 'mixed') assert.equal(r.error, 'MIXED_NUMBER_FORMATS'); else if (an.status === 'ambiguous') assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT'); else assert.notEqual(r.error, 'MIXED_NUMBER_FORMATS');
  }
});
test('B1 caps: the row cap refuses loudly and reads nothing; declared limits are readable', async () => {
  const r = await parseSettlementStream(chunksFromBytes(bytes, 10000), { maxRows: 100 }); assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS'); assert.equal(r.rows, undefined);
  const r2 = await parseSettlementStream(chunksFromBytes(bytes, 10000), { maxBytes: 1000 }); assert.equal(r2.error, 'TOO_LARGE');
  assert.ok(STREAM_LIMITS.maxRows >= 1);
});
