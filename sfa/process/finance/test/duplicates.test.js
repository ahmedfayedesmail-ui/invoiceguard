// The same money twice. The engine we ship keeps both copies silently, so these checks have to catch
// both shapes and report them without dropping either record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateMovements } from '../duplicates.js';

const ev = (id, over = {}) => ({ id, kind: 'payment', currency: 'EUR', amountMinor: 4500, occurredAt: '2026-11-03T10:00:00Z', source: 'movements', ...over });

test('one record id used twice is reported, and both rows are kept', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { row: 2 }), ev('P-1', { row: 9 })] });
  assert.equal(r.kept.length, 2);
  assert.equal(r.findings.length, 1);
  const f = r.findings[0];
  assert.equal(f.kind, 'duplicate_event_id');
  assert.equal(f.money.amount, '45.00');
  assert.equal(f.evidence.rows.length, 2);
  assert.match(f.evidence.calculation, /2 rows share the id P-1/);
  assert.ok(r.problems.some((p) => p.code === 'DUPLICATE_EVENT_ID' && p.handling === 'flagged_and_kept'));
});

test('the same movement under two different ids is caught by its bank reference', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { bankTransactionId: 'BTX-7' }), ev('P-2', { bankTransactionId: 'BTX-7' })] });
  const f = r.findings.find((x) => x.kind === 'duplicate_movement');
  assert.ok(f);
  assert.equal(f.evidence.confidence, 'high');
  assert.deepEqual(r.excludedIds, ['P-2']);
  assert.equal(r.totals.EUR.extraMinor, 4500);
  assert.equal(r.kept.length, 2);
});

test('two different bank references are never merged, even at the same amount and moment', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { bankTransactionId: 'BTX-7' }), ev('P-2', { bankTransactionId: 'BTX-8' })] });
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.excludedIds, []);
});

test('the same amount at the same moment, with no reference, is a medium-confidence duplicate', () => {
  const r = findDuplicateMovements({ events: [ev('P-1'), ev('P-2')] });
  const f = r.findings.find((x) => x.kind === 'duplicate_movement');
  assert.equal(f.evidence.confidence, 'medium');
  assert.match(f.evidence.limits[0], /not proof/);
});

test('the same amount on the same day, with no reference, is reported as a weaker signal', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { occurredAt: '2026-11-03T09:00:00Z' }), ev('P-2', { occurredAt: '2026-11-03T18:00:00Z' })] });
  const f = r.findings.find((x) => x.kind === 'duplicate_movement');
  assert.equal(f.evidence.confidence, 'low');
  assert.match(f.evidence.calculation, /same amount on the same day/);
});

test('a one-cent difference is not a duplicate', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { bankTransactionId: 'BTX-7' }), ev('P-2', { bankTransactionId: 'BTX-7', amountMinor: 4501 })] });
  assert.deepEqual(r.findings, []);
});

test('the totals count every record and say separately what would be counted twice', () => {
  const r = findDuplicateMovements({ events: [ev('P-1', { bankTransactionId: 'BTX-7' }), ev('P-2', { bankTransactionId: 'BTX-7' }), ev('P-3', { amountMinor: 1000, bankTransactionId: 'BTX-9' })] });
  assert.equal(r.totals.EUR.countedMinor, 4500 + 4500 + 1000);
  assert.equal(r.totals.EUR.extraMinor, 4500);
  assert.equal(r.kept.length, 3);
});

test('a record that cannot be read is reported, not counted', () => {
  const r = findDuplicateMovements({ events: [ev('P-1'), { id: 'P-2', kind: 'mystery', currency: 'EUR', amountMinor: 1 }] });
  assert.ok(r.problems.some((p) => p.code === 'EVENT_KIND_UNKNOWN'));
  assert.equal(r.kept.length, 1);
});
