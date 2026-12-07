// The convention refusal is the whole page for a seller whose file was not read: it is the only thing they get to act on.
// Two defects were found in it by reading it (parent ruling, 02:26): it told the seller to add a second report to settle the
// format, which the product cannot do (the convention is analysed per file), and it printed the same clause twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeConvention, conventionRefusal } from '../../src/ingest/numbers.js';

const ambiguous = () => analyzeConvention(['1.234', '5.678']);
const mixed = () => analyzeConvention(['1,23', '4.56']);

// A sentence repeated verbatim in one paragraph reads as a machine and wastes the one line the seller will actually read.
const sentences = (s) => String(s).split(/(?<=[.:])\s+/).map((x) => x.trim()).filter((x) => x.length > 20);

test('the ambiguous-format refusal does not tell the seller to add a second report', () => {
  const r = conventionRefusal(ambiguous(), 'settlement report');
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
  assert.doesNotMatch(r.message, /Add the same .*report/i, 'the refusal still names a control the product does not have: ' + r.message);
  assert.doesNotMatch(r.message, /the format is settled from that/i, 'the refusal still promises a settlement a second file cannot give: ' + r.message);
});

test('the ambiguous-format refusal does not say the same thing twice', () => {
  const r = conventionRefusal(ambiguous(), 'settlement report');
  const seen = sentences(r.message);
  const dupes = seen.filter((s, i) => seen.findIndex((t) => t === s) !== i);
  assert.deepEqual(dupes, [], 'a clause is printed twice: ' + JSON.stringify(dupes));
  // The same warning, worded twice in one paragraph, is the defect that was actually there: count the thought, not the string.
  const cost = (String(r.message).match(/factor of a thousand/g) || []).length;
  assert.equal(cost, 1, 'the cost of guessing is stated ' + cost + ' times in one refusal: ' + r.message);
});

test('the mixed-format refusal does not say the same thing twice either', () => {
  const r = conventionRefusal(mixed(), 'settlement report');
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
  const seen = sentences(r.message);
  const dupes = seen.filter((s, i) => seen.findIndex((t) => t === s) !== i);
  assert.deepEqual(dupes, [], 'a clause is printed twice: ' + JSON.stringify(dupes));
});

test('the ambiguous-format refusal still names a real action and keeps the reference to the report it was given', () => {
  const r = conventionRefusal(ambiguous(), 'Fee Preview report');
  assert.match(r.message, /download it from Amazon again/i, 'the refusal names no action the seller can actually take: ' + r.message);
  assert.match(r.message, /Fee Preview report/, 'the refusal stopped naming which report it is about: ' + r.message);
});
