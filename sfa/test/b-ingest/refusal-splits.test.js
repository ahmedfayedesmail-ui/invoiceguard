// One refusal, one cause, one sentence. A file refused for a row cap, a file the memory model says is too big to check in one go, and a file that
// actually ran out of memory while it was being read are three different defects with three different fixes, so each names itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { reopen } from '../c1-reader-red-team/adapter-b1.mjs';

const HEAD = 'settlement-id\tamount-type\tamount-description\tamount\ttransaction-type\torder-id\n';
const ROW = 'S1\tItemFees\tCommission\t-1.00\tOrder\t404-1\n';
const file = (n) => HEAD + ROW.repeat(n);
const bytes = (s) => new TextEncoder().encode(s);

test('row cap: too many data lines is TOO_MANY_ROWS, and it says so', () => {
  const r = parseSettlement(file(50), { maxRows: 10 });
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS');
  assert.match(r.message, /more than 10 data lines/);
});

test('predicted memory: a file the model says needs more memory than there is is MEMORY_ESTIMATE_TOO_HIGH, not a row cap', () => {
  const text = file(200);
  const r = parseSettlement(text, { memoryBytes: 100_000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MEMORY_ESTIMATE_TOO_HIGH');
  assert.match(r.message, /MB of memory/, 'the message states the estimate');
  assert.match(r.message, /MB is available here/, 'the message states the budget');
  assert.doesNotMatch(r.message, /data lines/, 'a memory refusal must not talk about a row count');
  // The same file inside a big enough budget is read: the refusal is about memory, not about the file.
  assert.equal(parseSettlement(text, { memoryBytes: 1e9 }).ok, true);
});

test('actual memory: running out mid-read is MEMORY_EXHAUSTED, not a row cap', async () => {
  const big = file(20000);
  const r = await parseSettlementStream(reopen([bytes(big)]), { memoryBytes: 1000, heapUsedFn: () => 5000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MEMORY_EXHAUSTED');
  assert.equal(r.runtimeGuard, true);
  assert.equal(r.afterLines, 20000);
  assert.match(r.message, /memory/);
  assert.doesNotMatch(r.message, /more than \d+ data lines/, 'the row cap is a different refusal');
  // Same file, same reader, a real row cap: a different code.
  const cap = await parseSettlementStream(reopen([bytes(big)]), { maxRows: 10 });
  assert.equal(cap.ok, false); assert.equal(cap.error, 'TOO_MANY_ROWS');
});
