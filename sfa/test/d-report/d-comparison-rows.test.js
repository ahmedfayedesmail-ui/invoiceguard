// The refund and reversal rows beside a D1/D4 finding are the rows the engine states (refundRows, reversalRows). No transaction
// type is read from the file, and a list the engine capped is said to be capped, with its total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonRows } from '../../src/report/comparison.js';
import { SourceBook } from '../../src/report/sources.js';

const HEAD = 'transaction-type\torder-id\torder-item-code\tamount-description\tamount\tposted-date\tsku\tquantity-purchased';
const rows = [
  'Order\tO1\tI1\tFBAPerUnitFulfillmentFee\t-5.00\t2026-09-21\tS1\t1',
  'Refund\tO1\tI1\tFBAPerUnitFulfillmentFee\t3.00\t2026-09-22\tS1\t1',
  'Anything\tO1\tI1\tFBAPerUnitFulfillmentFee\t1.00\t2026-09-23\tS1\t1',
  'Order\tO2\tI2\tFBAPerUnitFulfillmentFee\t-5.00\t2026-09-21\tS1\t1',
];
const book = new SourceBook([{ source: 'settlement', text: [HEAD, ...rows].join('\n') }]);
const base = { rule: 'D4', sku: 'S1', firstDay: '2026-09-21', feeLine: 'FBAPerUnitFulfillmentFee', baselinePerUnit: 5 };
const refs = [{ source: 'settlement', file: 0, line: 2 }];
const roleLines = (f) => comparisonRows(f, book, refs).rows.filter((r) => r.role === 'reversal').map((r) => r.line);

test('the rows beside a finding are the ones the engine states, whatever their transaction type says', () => {
  const f = { ...base, refundRows: [{ file: 0, line: 3, amount: 3, kind: 'refund', transactionType: 'Refund' }], refundRowsTotal: 1, reversalRows: [{ file: 0, line: 4, amount: 1, kind: 'fee_reversal' }], reversalRowsTotal: 1 };
  assert.deepEqual(roleLines(f), [3, 4], 'line 4 has no refund-like type and is listed because the engine states it');
  assert.deepEqual(roleLines({ ...base }), [], 'with no rows stated, none is found by reading the file');
});

test('a capped list says there are more rows than it shows, with the total, and the comparison is not complete', () => {
  const f = { ...base, refundRows: [{ file: 0, line: 3, amount: 3, kind: 'refund' }], refundRowsTotal: 12, refundRowsTruncated: true, reversalRows: [], reversalRowsTotal: 0 };
  const c = comparisonRows(f, book, refs);
  assert.equal(c.complete, false);
  assert.ok(c.gaps.some((g) => /12 refund rows/.test(g) && /only the first 1 is listed/.test(g)), c.gaps.join(' | '));
  const one = comparisonRows({ ...f, refundRowsTotal: 1, refundRowsTruncated: false }, book, refs);
  assert.ok(!one.gaps.some((g) => /refund rows/.test(g)));
});

test('D6 fee-basis rows are the ones the engine states; none stated is a gap, a capped list says its total', () => {
  const f = { rule: 'D6', sku: 'S1', firstDay: '2026-09-21' };
  const basis = (c) => comparisonRows({ ...f, ...c }, book, refs);
  const roles = (c) => basis(c).rows.filter((r) => r.role === 'fee_basis').map((r) => r.line);
  assert.deepEqual(roles({ basisRows: [{ file: 0, line: 5, amount: -5 }], basisRowsTotal: 1 }), [5]);
  assert.ok(basis({}).gaps.some((g) => /states no fee line/.test(g)), 'nothing stated is said, not searched for');
  assert.ok(basis({ basisRows: [{ file: 0, line: 5, amount: -5 }], basisRowsTotal: 9, basisRowsTruncated: true }).gaps.some((g) => /9 fee rows/.test(g)));
});
