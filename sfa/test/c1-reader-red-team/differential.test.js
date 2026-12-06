import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, BYTES_1252 } from './fixtures.mjs';
import { reference, loadAdapter, splitEvery, splitAt, splitByRecords, concat, firstDiff, canon } from './harness.mjs';
const adapter = await loadAdapter();
const all = { ...Object.fromEntries(Object.entries(CASES).map(([k, f]) => [k, f()])), latin1_fallback: BYTES_1252() };
async function same(bytes, chunks, kind, label) {
  assert.deepEqual(concat(chunks), bytes, 'harness bug: chunks do not reassemble');
  const ref = reference(bytes, kind); const got = await adapter.candidate(chunks, kind, {});
  assert.equal(canon(got), canon(ref), label + ' differs at ' + firstDiff(ref, got));
}
for (const kind of ['table', 'settlement']) {
  for (const [name, bytes] of Object.entries(all)) {
    test(`[${kind}] ${name}: every single cut point (2 chunks)`, async () => {
      for (let c = 1; c < bytes.length; c++) await same(bytes, splitAt(bytes, [c]), kind, `${name} cut@${c}`);
    });
    test(`[${kind}] ${name}: 1-byte chunks, 2/3/7/64-byte chunks, 1/2/3 records per chunk`, async () => {
      for (const s of [1, 2, 3, 7, 64]) await same(bytes, splitEvery(bytes, s), kind, `${name} every${s}`);
      for (const k of [1, 2, 3]) await same(bytes, splitByRecords(bytes, k), kind, `${name} rec${k}`);
    });
    test(`[${kind}] ${name}: empty chunks interleaved`, async () => {
      const ch = splitEvery(bytes, 5).flatMap((c) => [new Uint8Array(0), c]); await same(bytes, ch, kind, `${name} empties`);
    });
  }
}
