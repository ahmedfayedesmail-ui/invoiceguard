// D1: the per-file size limit counts DECODED UTF-8 bytes (the unit load.js uses for the aggregate cap), never file bytes. Pinned here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlementStream, parseSettlement, decodeBytes, chunksFromBytes } from '../../src/index.js';
import { utf8Bytes } from '../../src/ingest/stream-settlement.js';
import { synth } from '../../tools/bench/synth.js';
const enc = (s) => new TextEncoder().encode(s);
test('B1 D1: limit boundary is utf8Bytes of the decoded text (non-ASCII file: bytes != characters)', async () => {
  const t = synth(150, 'mixed', 2).replace('SYN1-', 'SÿN1-ü€'); const u = utf8Bytes(t); assert.ok(u > t.length, 'setup: needs non-ASCII');
  const ok = await parseSettlementStream(chunksFromBytes(enc(t), 7000), { maxBytes: u }); assert.equal(ok.ok, true);
  const no = await parseSettlementStream(chunksFromBytes(enc(t), 7000), { maxBytes: u - 1 }); assert.equal(no.error, 'TOO_LARGE');
});
test('B1 D1: TOO_LARGE gives the same code and wording as the reference for an ASCII file, at several chunk sizes', async () => {
  const t = synth(300, 'mixed', 4); const b = enc(t); const A = parseSettlement(decodeBytes(b).text, { maxBytes: 5000 });
  for (const sz of [1000, 70000]) { const B = await parseSettlementStream(chunksFromBytes(b, sz), { maxBytes: 5000 }); assert.equal(B.error, A.error); assert.equal(B.message, A.message); }
});
test('B1 D1: refusal order: too large before null-character, null-character before XML', async () => {
  const x = enc('<a>\u0000</a>\n' + 'x'.repeat(200)); const A = parseSettlement(decodeBytes(x).text, { maxBytes: 100 }); const B = await parseSettlementStream(chunksFromBytes(x, 50), { maxBytes: 100 });
  assert.equal(B.error, A.error); assert.equal(B.message, A.message);
  const y = enc('<a>\u0000</a>\n'); const A2 = parseSettlement(decodeBytes(y).text), B2 = await parseSettlementStream(chunksFromBytes(y, 50));
  assert.equal(B2.error, A2.error); assert.equal(B2.message, A2.message);
});

import { heapBudgetBytes, estimateHeapBytes, heapLimitBytes, runAuditStream, STREAM_LIMITS } from '../../src/index.js';
test('B1 memory: over the memory budget the file is refused cleanly before rows are built, never a crash or a report', async () => {
  const b = enc(synth(3000, 'mixed', 6)); const one = await parseSettlementStream(chunksFromBytes(b, 9000)); const need = estimateHeapBytes(one.rows.length + 1, b.length);
  const r = await parseSettlementStream(chunksFromBytes(b, 9000), { heapBudget: Math.floor(need / 2) }); assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS'); assert.equal(r.memoryLimit, true); assert.equal(r.rows, undefined); assert.match(r.message, /A full check needs about \d+ MB of memory/);
  const run = await runAuditStream({ settlementSources: [{ source: chunksFromBytes(b, 9000) }] }, {}, {}, { heapBudget: Math.floor(need / 2) });
  assert.equal(run.ok, false); assert.deepEqual(run.findings, []); assert.ok(JSON.stringify(run).includes('A full check needs about'));
  const fits = await parseSettlementStream(chunksFromBytes(b, 9000), { heapBudget: need * 2 }); assert.equal(fits.ok, true);
});
test('B1 memory: WIDER rows of the same count need more memory (the estimate is not a row count)', () => {
  assert.ok(estimateHeapBytes(500000, 500000 * 179) > estimateHeapBytes(500000, 500000 * 141) * 1.1);
  assert.equal(estimateHeapBytes(0, 0), 0);
});
test('B1 memory: the budget is for all files together; unknown heap gets the fixed fallback', async () => {
  const b = enc(synth(1800, 'mixed', 7)); const need = estimateHeapBytes(1800, b.length);
  const run = await runAuditStream({ settlementSources: [{ name: 'a', source: chunksFromBytes(b, 9000) }, { name: 'b', source: chunksFromBytes(enc(synth(1800, 'mixed', 8)), 9000) }] }, {}, {}, { heapBudget: Math.floor(need * 1.4) });
  assert.ok(JSON.stringify(run).includes('A full check needs about'), 'second file must be refused loudly'); assert.equal(heapBudgetBytes(null), STREAM_LIMITS.unknownHeapBytes);
  assert.ok(heapLimitBytes() === null || heapLimitBytes() > 0);
});
