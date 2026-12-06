// A D7 finding is a GROUP of unclassified lines sharing amount type, raw description, currency and hold reason. The engine's id carried
// only the description and the first day, so two different groups with the same description and day produced the identical id - and
// therefore the identical finding_key - and the once-per-key rule would have collapsed two real findings into one row. Proven before the
// fix: one run with two amount types produced ['D7:Other:2026-10-01', 'D7:Other:2026-10-01'], distinct ids 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runD7 } from '../../src/engine/rules/d7-unclassified.js';
import { keyOf } from '../../src/report/text.js';

const row = (o = {}) => ({ cls: 'unclassified', desc: 'Other', amountType: 'fee', currency: 'EUR', amount: 5, type: 'other', day: '2026-10-01', file: 0, line: 2, sku: null, orderId: null, ...o });
const p = { maxRefs: 5, minBase: 2, minRun: 2 };
const ids = (rows) => runD7({ p, all: rows }).findings.map((f) => f.id);

test('two D7 groups that differ only by amount type get different ids, and therefore different keys', () => {
  const both = ids([row(), row({ amountType: 'shipping' })]);
  assert.equal(both.length, 2, 'the two groups did not produce two findings');
  assert.notEqual(both[0], both[1], `two groups share one id: ${both[0]}`);
  assert.notEqual(keyOf(both[0]), keyOf(both[1]), 'two groups share one finding_key');
});

test('two D7 groups that differ only by currency get different ids', () => {
  const both = ids([row(), row({ currency: 'GBP' })]);
  assert.equal(both.length, 2);
  assert.notEqual(both[0], both[1], `two currency groups share one id: ${both[0]}`);
});

test('two D7 groups that differ only by hold reason get different ids', () => {
  const both = ids([row(), row({ skipWhy: 'no_sku' })]);
  assert.equal(both.length, 2);
  assert.notEqual(both[0], both[1], `two hold-reason groups share one id: ${both[0]}`);
});
