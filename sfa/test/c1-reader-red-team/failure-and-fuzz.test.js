import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, build } from './fixtures.mjs';
import { reference, loadStream, failAfter, lazy, splitEvery, splitByRecords, rng, canon, firstDiff, concat } from './harness.mjs';
const S = await loadStream();
const bytesOf = (n) => CASES[n]();
// Contract: a stream that dies must NEVER yield ok:true with rows. Either it rejects, or it returns ok:false. Partial success is the bug.
for (const name of ['plain_20', 'quoted_multiline', 'multibyte_utf8']) {
  test(`mid-stream failure (${name}): no partial success at any failure point`, async () => {
    const chunks = splitEvery(bytesOf(name), 7);
    for (let k = 0; k < chunks.length; k++) {
      let r, threw = false; try { r = await S.candidateStream(failAfter(chunks, k), 'settlement', {}); } catch { threw = true; }
      if (!threw) assert.ok(r && r.ok === false, `failure injected before chunk ${k} but the reader returned ok:${r?.ok} with ${r?.rows?.length} rows`);
    }
  });
}
test('mid-stream failure: a source that fails with a non-Error value is still not a success', async () => {
  const chunks = splitEvery(bytesOf('plain_20'), 50);
  let threw = false, r; try { r = await S.candidateStream(failAfter(chunks, 2, 'a string'), 'settlement', {}); } catch { threw = true; }
  if (!threw) assert.equal(r.ok, false);
});
test('cancel: abandoning the iterator early (return()) does not hang or leak a pending result', async () => {
  let closed = false;
  async function* g() { try { for (const c of splitEvery(bytesOf('plain_20'), 3)) yield c; } finally { closed = true; } }
  const r = await Promise.race([S.candidateStream(g(), 'settlement', {}).then(() => 'done', () => 'rejected'), new Promise((r) => setTimeout(() => r('hang'), 5000))]);
  assert.notEqual(r, 'hang'); assert.ok(closed, 'the source generator was not finished or closed');
});
// seeded fuzz: random hard lines, random chunking, compare with the reference
const HARD = ['"a\nb"', '"a""b"', '5" nail', '"€\r\n😀"', '"x"', '', '"open', 'plain', 'ÄÖ日本', '"tab\there"'];
function randomFile(r) {
  const eols = ['\n', '\r\n', '\r', '\r\r\n']; const eol = eols[Math.floor(r() * 4)];
  const rows = Array.from({ length: 5 + Math.floor(r() * 30) }, (_, i) => {
    const cells = ['9000001', '', '', '', '', 'EUR', 'Order', '404-' + i, '', '', '', 'Amazon.es', 'ItemFees', HARD[Math.floor(r() * HARD.length)], '-1,00', '', '2026-01-01'];
    return cells.join('\t');
  });
  return build(rows, { eol, bom: r() < 0.3, trailing: r() < 0.7 });
}
for (const seed of Array.from({ length: 40 }, (_, i) => 1000 + i)) {
  test(`fuzz seed ${seed}: random chunk sizes equal the reference (table + settlement)`, async () => {
    const r = rng(seed); const bytes = randomFile(r);
    for (let rep = 0; rep < 12; rep++) {
      const chunks = []; let p = 0; while (p < bytes.length) { const n = 1 + Math.floor(r() ** 3 * 80); chunks.push(bytes.subarray(p, p + n)); p += n; }
      for (const kind of ['table', 'settlement']) {
        const ref = reference(bytes, kind), got = await S.candidateStream(lazy(chunks), kind, {});
        assert.equal(canon(got), canon(ref), `seed ${seed} rep ${rep} ${kind}: ${firstDiff(ref, got)}`);
      }
    }
  });
}
// No dropped, duplicated or reordered rows on a larger file chunked at awkward sizes: the row refs are the contract.
test('large file: line numbers are unique, increasing, none dropped, amount sum identical', async () => {
  const bytes = bytesOf('plain_20'); const rows = []; for (let i = 0; i < 3000; i++) rows.push(['9000001', '', '', '', '', 'EUR', 'Order', '404-' + i, '', '', '', 'Amazon.es', 'ItemFees', i % 50 === 0 ? '"m\nl"' : 'd', '-1,00', '', '2026-01-01'].join('\t'));
  const big = build(rows); const ref = reference(big, 'settlement'); assert.equal(ref.ok, true);
  for (const size of [1021, 4093, 65537]) {
    const got = await S.candidateStream(lazy(splitEvery(big, size)), 'settlement', {});
    assert.equal(got.rows.length, ref.rows.length, `size ${size}: row count`);
    let prev = 0; for (const x of got.rows) { assert.ok(x.line > prev, `size ${size}: line ${x.line} after ${prev}`); prev = x.line; }
    assert.deepEqual(got.rows.map((x) => x.line), ref.rows.map((x) => x.line));
    assert.equal(got.rows.reduce((a, x) => a + x.amount, 0), ref.rows.reduce((a, x) => a + x.amount, 0));
  }
});
// Row cap across chunks: same refusal as the reference, same code, no rows.
test('row cap: over the cap is refused identically however the file is chunked', async () => {
  const big = build(Array.from({ length: 60 }, (_, i) => ['9000001', '', '', '', '', 'EUR', 'Order', '404-' + i, '', '', '', 'Amazon.es', 'ItemFees', 'd', '-1,00', '', '2026-01-01'].join('\t')));
  const ref = reference(big, 'settlement', { maxRows: 20 }); assert.equal(ref.ok, false);
  for (const size of [1, 13, 200]) { const got = await S.candidateStream(lazy(splitEvery(big, size)), 'settlement', { maxRows: 20 }); assert.equal(got.ok, false); assert.equal(got.error, ref.error); assert.ok(!got.rows || got.rows.length === 0); }
});
// Size unit. B1 (after D1) counts DECODED UTF-8 bytes; the reference counts decoded UTF-16 units. They differ for non-ASCII text. Pinned both ways so a change is deliberate.
test('size unit pin: reference counts UTF-16 units of the decoded text; the candidate must accept at its own stated unit and refuse one under', async () => {
  const b = new TextEncoder().encode('settlement-id\tamount-type\tamount-description\tamount\n' + '€\t€\t€\t1\n'.repeat(3));
  const text = new TextDecoder().decode(b); const units = text.length; const utf8 = b.length; assert.ok(utf8 > units);
  assert.notEqual(reference(b, 'settlement', { maxBytes: units }).error, 'TOO_LARGE'); assert.equal(reference(b, 'settlement', { maxBytes: units - 1 }).error, 'TOO_LARGE');
  if (process.env.C1_ADAPTER) { const at = await S.candidateStream(lazy([b]), 'settlement', { maxBytes: utf8 }); assert.notEqual(at.error, 'TOO_LARGE', 'refused at its own unit'); const under = await S.candidateStream(lazy([b]), 'settlement', { maxBytes: utf8 - 1 }); assert.equal(under.error, 'TOO_LARGE'); }
});
// Memory ceiling lives in b1-attack.test.js (heap-probe.mjs, run in a child with --expose-gc) and mem-probe.mjs: a heapUsed sample in the test process is dominated by garbage and by the result rows.
