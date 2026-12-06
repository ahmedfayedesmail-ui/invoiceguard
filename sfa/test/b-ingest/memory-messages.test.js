// The memory refusals name the budget they ran into, because the fixes differ: a shared run budget is fixed by adding fewer files,
// a file that is too big on its own is fixed by a shorter date range. Telling someone to split by month when the run was the problem
// sends them round a loop they cannot get out of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAuditStream, chunksFromBytes } from '../../src/index.js';

const HEAD = 'settlement-id\tamount-type\tamount-description\tamount\ttransaction-type\torder-id\n';
const ROW = 'S1\tItemFees\tCommission\t-1.00\tOrder\t404-1\n';
const src = () => chunksFromBytes(new TextEncoder().encode(HEAD + ROW.repeat(200)), 50000);

test('the run-level memory refusal names the shared budget and offers the fix that can work', async () => {
  const r = await runAuditStream({ settlementSources: [{ source: src() }] }, {}, {}, { heapBudget: Infinity, memoryBytes: 1000, heapUsedFn: () => 400 });
  assert.equal(r.ok, false); assert.equal(r.error, 'OUT_OF_MEMORY_RISK');
  assert.match(r.message, /memory this run can use was already in use/);
  assert.match(r.message, /shared by every file in the run/);
  assert.match(r.message, /audit this file on its own, or add fewer files at once/);
  assert.doesNotMatch(r.message, /^The memory this computer has ran short/, 'the old sentence guessed the cause and gave advice that could not work');
});
