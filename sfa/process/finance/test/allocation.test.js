// Partial payment allocation. The cases here are the ones that break naive code: payments that arrive
// out of order, one payment across two invoices, overpayment, underpayment, a payment in the wrong
// currency, a payment that names an invoice that is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allocatePayments } from '../allocation.js';

const inv = (id, totalMinor, over = {}) => ({ id, currency: 'EUR', totalMinor, issuedOn: '2026-11-01', dueOn: '2026-11-15', ...over });
const pay = (id, amountMinor, over = {}) => ({ id, currency: 'EUR', amountMinor, receivedOn: '2026-11-05', ...over });
const kinds = (r) => r.findings.map((f) => f.kind);

test('three payments settle one invoice, arriving in the reverse of the invoice order', () => {
  const r = allocatePayments({
    invoices: [inv('INV-1', 12000)],
    payments: [pay('P-3', 3000, { receivedOn: '2026-11-12', targets: ['INV-1'] }), pay('P-1', 4000, { receivedOn: '2026-11-10', targets: ['INV-1'] }), pay('P-2', 5000, { receivedOn: '2026-11-06', targets: ['INV-1'] })],
  });
  const i = r.invoices[0];
  assert.equal(i.paidMinor, 12000);
  assert.equal(i.status, 'paid');
  assert.equal(i.outstandingMinor, 0);
  assert.deepEqual(i.allocations.map((a) => a.paymentId), ['P-2', 'P-1', 'P-3']);
  assert.deepEqual(i.allocations.map((a) => a.amountMinor), [5000, 4000, 3000]);
  assert.deepEqual(r.findings, []);
});

test('the result does not depend on the order the payments arrive in the file', () => {
  const invoices = [inv('A', 10000), inv('B', 5000, { dueOn: '2026-11-16' })];
  const payments = [pay('P-1', 4000, { receivedOn: '2026-11-03' }), pay('P-2', 6000, { receivedOn: '2026-11-05' }), pay('P-3', 5000, { receivedOn: '2026-11-07' })];
  const a = allocatePayments({ invoices, payments });
  const b = allocatePayments({ invoices, payments: [...payments].reverse() });
  assert.deepEqual(a.invoices, b.invoices);
  assert.deepEqual(a.totals, b.totals);
});

test('one payment is applied across two invoices', () => {
  const r = allocatePayments({ invoices: [inv('A', 25000, { dueOn: '2026-11-16' }), inv('B', 9000, { dueOn: '2026-11-17' })], payments: [pay('P-1', 34000, { targets: ['A', 'B'] })] });
  assert.deepEqual(r.invoices.map((i) => [i.id, i.paidMinor, i.status]), [['A', 25000, 'paid'], ['B', 9000, 'paid']]);
  assert.equal(r.payments[0].unappliedMinor, 0);
});

test('a split that names no amounts is exact even when the money does not divide evenly', () => {
  const r = allocatePayments({ invoices: [inv('A', 3333), inv('B', 3333), inv('C', 3334)], payments: [pay('P-1', 10000, { targets: ['A', 'B', 'C'] })] });
  assert.equal(r.invoices.reduce((a, i) => a + i.paidMinor, 0), 10000);
  assert.ok(r.invoices.every((i) => i.status === 'paid'));
});

test('an overpayment is reported, never dropped', () => {
  const r = allocatePayments({ invoices: [inv('A', 8000)], payments: [pay('P-1', 10000, { targets: ['A'] })] });
  assert.equal(r.invoices[0].paidMinor, 8000);
  assert.equal(r.invoices[0].status, 'paid');
  assert.equal(r.payments[0].unappliedMinor, 2000);
  assert.equal(r.totals.EUR.unappliedMinor, 2000);
  const f = r.findings.find((x) => x.kind === 'payment_not_fully_applied');
  assert.ok(f, 'the extra money must have its own finding');
  assert.equal(f.money.amount, '20.00');
  assert.equal(f.money.direction, 'owed_by_seller');
  assert.match(f.evidence.calculation, /100\.00 - applied 80\.00 = 20\.00/);
});

test('an underpayment leaves the invoice open with the exact amount still owed', () => {
  const r = allocatePayments({ invoices: [inv('A', 6000)], payments: [pay('P-1', 2500, { targets: ['A'] })] });
  assert.equal(r.invoices[0].status, 'partial');
  assert.equal(r.invoices[0].outstandingMinor, 3500);
  const f = r.findings.find((x) => x.kind === 'invoice_underpaid');
  assert.equal(f.money.amount, '35.00');
  assert.equal(f.money.direction, 'owed_to_seller');
  assert.equal(r.totals.EUR.outstandingMinor, 3500);
});

test('a payment in another currency is not converted and not applied', () => {
  const r = allocatePayments({ invoices: [inv('A', 10000)], payments: [{ id: 'P-1', currency: 'USD', amountMinor: 10000, receivedOn: '2026-11-05', targets: ['A'] }] });
  assert.equal(r.invoices[0].paidMinor, 0);
  assert.equal(r.totals.USD.unappliedMinor, 10000);
  const f = r.findings.find((x) => x.kind === 'payment_currency_mismatch');
  assert.ok(f);
  assert.match(f.evidence.calculation, /no rate is applied/);
});

test('a payment that names an invoice that is not in the data is reported with the reference', () => {
  const r = allocatePayments({ invoices: [inv('A', 10000)], payments: [pay('P-1', 5000, { targets: ['INV-GONE'] })] });
  const f = r.findings.find((x) => x.kind === 'payment_target_missing');
  assert.ok(f);
  assert.equal(f.events[0].objectIds[0], 'INV-GONE');
  assert.match(f.evidence.calculation, /INV-GONE/);
  assert.equal(r.totals.EUR.unappliedMinor, 5000);
});

test('a payment that names an amount larger than the invoice keeps the extra as a credit on it', () => {
  const r = allocatePayments({ invoices: [inv('A', 8000)], payments: [pay('P-1', 10000, { targets: [{ invoiceId: 'A', amountMinor: 10000 }] })] });
  assert.equal(r.invoices[0].status, 'overpaid');
  assert.equal(r.invoices[0].creditMinor, 2000);
  const f = r.findings.find((x) => x.kind === 'invoice_overpaid');
  assert.equal(f.money.amount, '20.00');
});

test('money that arrives before any invoice is a prepayment, not a settled invoice', () => {
  const r = allocatePayments({ invoices: [inv('A', 10000, { issuedOn: '2026-12-01' })], payments: [pay('P-1', 5000, { receivedOn: '2026-11-01' })] });
  assert.equal(r.invoices[0].paidMinor, 0);
  assert.equal(r.payments[0].unappliedMinor, 5000);
  assert.ok(kinds(r).includes('payment_before_any_invoice'));
});

test('a duplicate copy is left out of the paid totals by id, and says so', () => {
  const r = allocatePayments({ invoices: [inv('A', 4500)], payments: [pay('P-1', 4500, { targets: ['A'] }), pay('P-2', 4500, { targets: ['A'] })], options: { excludePaymentIds: [{ id: 'P-2', reason: 'DUPLICATE_COPY' }] } });
  assert.equal(r.invoices[0].paidMinor, 4500);
  assert.equal(r.payments.find((p) => p.id === 'P-2').skipped, 'DUPLICATE_COPY');
  assert.equal(r.totals.EUR.paymentsMinor, 4500);
});

test('every payment is either applied to an invoice or reported as not applied', () => {
  const r = allocatePayments({
    invoices: [inv('A', 10000), inv('B', 5000, { dueOn: '2026-11-16' })],
    payments: [pay('P-1', 4000), pay('P-2', 13000), pay('P-3', 100, { targets: ['A'] })],
  });
  for (const p of r.payments) assert.equal(p.appliedMinor + p.unappliedMinor, p.amountMinor, p.id);
  const applied = r.payments.reduce((a, p) => a + p.appliedMinor, 0);
  assert.equal(applied, r.invoices.reduce((a, i) => a + i.paidMinor, 0));
});

test('a payment record that cannot be read is reported and left out, not guessed', () => {
  const r = allocatePayments({ invoices: [inv('A', 1000)], payments: [{ id: 'P-1', currency: 'EUR', amountMinor: 12.5, receivedOn: '2026-11-05' }] });
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].code, 'PAYMENT_AMOUNT_UNREADABLE');
  assert.equal(r.payments[0].skipped, 'PAYMENT_AMOUNT_UNREADABLE');
  assert.equal(r.totals.EUR.paidMinor, 0);
});
