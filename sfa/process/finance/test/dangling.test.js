// A reference to a document that is not there. The engine keeps the link and says nothing; these checks
// name the exact reference and the record it sits on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findDanglingReferences } from '../dangling.js';

const full = () => ({
  invoices: [{ id: 'INV-1' }],
  bankTransactions: [{ id: 'BTX-1' }],
  settlements: [{ id: 'S-1' }],
  payments: [{ id: 'P-1', currency: 'EUR', amountMinor: 5000, receivedOn: '2026-11-02', bankTransactionId: 'BTX-1', row: 2 }],
  settlementLines: [{ id: 'L-1', settlementId: 'S-1', line: 3, amountMinor: 1000, currency: 'EUR' }],
  events: [{ id: 'E-1', kind: 'payment', amountMinor: 5000, currency: 'EUR', occurredAt: '2026-11-02', invoiceId: 'INV-1', row: 1 }],
  allocations: [{ paymentId: 'P-1', invoiceId: 'INV-1', amountMinor: 5000, currency: 'EUR' }],
});

test('a dataset whose references all resolve has nothing to report', () => {
  const r = findDanglingReferences(full());
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.problems, []);
  assert.ok(r.checked >= 4);
  assert.equal(r.ok, true);
});

test('a payment pointing at a missing bank transaction names both ids', () => {
  const d = full();
  d.payments[0].bankTransactionId = 'BTX-9';
  const r = findDanglingReferences(d);
  const f = r.findings.find((x) => x.kind === 'dangling_reference');
  assert.match(f.title, /bank transaction/);
  assert.match(f.evidence.calculation, /BTX-9/);
  assert.equal(f.money.amount, '50.00');
  assert.deepEqual(r.unresolved[0], { kind: 'payment_bank_transaction', id: 'P-1', reference: 'BTX-9', amountMinor: 5000, currency: 'EUR' });
  assert.ok(r.problems.some((p) => p.code === 'DANGLING_OBJECT_REF'));
});

test('a settlement line pointing at a settlement that is not there is reported', () => {
  const d = full();
  d.settlementLines[0].settlementId = 'S-9';
  const r = findDanglingReferences(d);
  assert.match(r.findings[0].evidence.calculation, /S-9/);
  assert.equal(r.unresolved[0].kind, 'line_settlement');
});

test('a movement pointing at an invoice that is not there is reported', () => {
  const d = full();
  d.events[0].invoiceId = 'INV-9';
  const r = findDanglingReferences(d);
  assert.match(r.findings[0].title, /invoice/);
  assert.deepEqual(r.unresolved[0], { kind: 'movement_invoice', id: 'E-1', reference: 'INV-9', amountMinor: 5000, currency: 'EUR' });
});

test('a refund pointing at a charge that is not there is reported', () => {
  const d = full();
  d.events.push({ id: 'E-2', kind: 'refund', amountMinor: -1200, currency: 'EUR', occurredAt: '2026-11-05', originalChargeId: 'E-99', row: 2 });
  const r = findDanglingReferences(d);
  const f = r.findings.find((x) => /charge/.test(x.title));
  assert.match(f.evidence.calculation, /E-99/);
});

test('a payment applied to an invoice that is not there is reported', () => {
  const d = full();
  d.allocations[0].invoiceId = 'INV-77';
  const r = findDanglingReferences(d);
  assert.match(r.findings[0].evidence.calculation, /INV-77/);
  assert.equal(r.unresolved[0].kind, 'allocation_invoice');
});

test('every finding carries the exact reference and the row it came from', () => {
  const d = full();
  d.payments[0].bankTransactionId = 'BTX-404';
  const f = findDanglingReferences(d).findings[0];
  assert.ok(f.evidence.rows[0].excerpt.includes('BTX-404'));
  assert.ok(f.evidence.calculation.includes('BTX-404'));
  assert.ok(f.action.length > 20);
  assert.deepEqual(f.evidence.limits.length, 1);
});
