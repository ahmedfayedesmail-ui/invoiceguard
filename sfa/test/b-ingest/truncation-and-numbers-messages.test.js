// Three sentences that named one cause among several, or no cause at all: a truncated file, mixed number formats and an ambiguous one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { describeSettlement } from '../../src/ingest/summary.js';

const H = 'settlement-id\tamount-type\tamount-description\tamount\ttransaction-type\torder-id\n';

test('mixed number formats names the two causes it cannot tell apart, and the action that does', () => {
  const r = parseSettlement(H + 'S1\tItemFees\tCommission\t1,50\tOrder\t404-1\nS1\tItemFees\tCommission\t2.50\tOrder\t404-2\n');
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
  assert.match(r.message, /two reports from different locales added together/);
  assert.match(r.message, /add them as separate files/);
  assert.doesNotMatch(r.message, /re-saving it from a spreadsheet can mix formats/, 'the old sentence named one cause for two');
});

test('an ambiguous amount says the file cannot settle it, instead of claiming the download carries decimals', () => {
  const r = parseSettlement(H + 'S1\tItemFees\tCommission\t1,500\tOrder\t404-1\nS1\tItemFees\tCommission\t2,000\tOrder\t404-2\n');
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
  assert.match(r.message, /Nothing in this settlement report shows which one it is/);
  assert.match(r.message, /download it from Amazon again and add it unopened/);
  // The clause that told the seller to add a second report is gone: a second file cannot settle this file's format (parent ruling, 02:26).
  assert.doesNotMatch(r.message, /Add the same .*report/);
  assert.doesNotMatch(r.message, /its amounts carry decimals, which settle the format/, 'the old sentence asserted a fact about the file that was not true');
});

test('a truncated file says what the reader saw and what to do about each case', () => {
  const r = parseSettlement(H + 'S1\tItemFees\tCommission\t1.50\tOrder\t404-1\nS1\tItemFees\t');
  const spot = describeSettlement(r).find((x) => x.code === 'LINES_TRUNCATED');
  assert.ok(spot, 'the truncation is disclosed');
  assert.match(spot.text, /the last line was incomplete, or the file is longer than one check reads/);
  assert.match(spot.text, /Download the report again and add it unopened/);
  assert.match(spot.text, /split the period by month, or by marketplace/);
  assert.doesNotMatch(spot.text, /^The file looks cut off or too large\. Only the part that was read is checked\.$/);
});
