import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from '../../../src/process/finance/index.js';

const dataset = () => ({
  currency: 'EUR',
  invoices: [
    { id: 'INV-1', netMinor: 10000, vatMinor: 1900, grossMinor: 11900, lines: [{ id: 'L1', amountMinor: 6000 }, { id: 'L2', amountMinor: 4000 }] },
    { id: 'INV-2', netMinor: 5000, vatMinor: 950, grossMinor: 5950 }
  ],
  payments: [{ id: 'PAY-1', amountMinor: 11900, allocations: [{ invoiceId: 'INV-1', amountMinor: 11900 }] }],
  settlements: [{ id: 'STL-1', totalMinor: 11900, lines: [{ id: 'S1', amountMinor: 11900 }] }],
  payouts: [{ id: 'PO-1', amountMinor: 11900, settlementIds: ['STL-1'], bankTransactionId: 'BTX-1' }],
  bankTransactions: [{ id: 'BTX-1', amountMinor: 11900 }]
});
const codes = (r) => r.findings.map((f) => f.code);
const one = (r, code) => r.findings.filter((f) => f.code === code);

test('F09 a dataset whose money closes reconciles clean, and each invoice carries the state the money puts it in', () => {
  const r = reconcile(dataset());
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.deepEqual(r.invoices, [
    { id: 'INV-1', grossMinor: 11900, allocatedMinor: 11900, openMinor: 0, status: 'paid' },
    { id: 'INV-2', grossMinor: 5950, allocatedMinor: 0, openMinor: 5950, status: 'unpaid' }
  ]);
  assert.deepEqual(r.totals.checks, { allocationsWithinInvoices: true, allocationsWithinPayments: true, payoutsWithinSettlements: true, noSettlementPaidTwice: true });
  assert.equal(r.totals.openMinor, 5950);
  assert.equal(r.payouts[0].bankTransaction, 'agrees');
});

test('F10 a partial payment leaves the invoice partial and the open balance exact', () => {
  const d = dataset();
  d.payments[0].amountMinor = 5000;
  d.payments[0].allocations = [{ invoiceId: 'INV-1', amountMinor: 5000 }];
  d.settlements[0].totalMinor = 5000;
  d.settlements[0].lines = [{ id: 'S1', amountMinor: 5000 }];
  d.payouts[0].amountMinor = 5000;
  d.bankTransactions[0].amountMinor = 5000;
  const r = reconcile(d);
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.invoices[0].status, 'partial');
  assert.equal(r.invoices[0].openMinor, 6900);
  assert.equal(r.payments[0].unappliedMinor, 0);
});

test('F11 net plus tax that does not add to gross is a finding carrying the exact difference', () => {
  const d = dataset();
  d.invoices[1].grossMinor = 6000;
  const r = reconcile(d);
  const f = one(r, 'INVOICE_NET_TAX_NOT_GROSS');
  assert.equal(f.length, 1);
  assert.equal(f[0].subject.invoiceId, 'INV-2');
  assert.equal(f[0].differenceMinor, -50);
});

test('F12 invoice lines that do not add to the net are a finding, not a rounded net', () => {
  const d = dataset();
  d.invoices[0].lines[1].amountMinor = 3900;
  const r = reconcile(d);
  assert.equal(one(r, 'INVOICE_LINES_NOT_NET').length, 1);
  assert.equal(one(r, 'INVOICE_LINES_NOT_NET')[0].differenceMinor, -100);
});

test('F13 an allocation larger than the invoice, and larger than the payment, are both reported', () => {
  const d = dataset();
  d.payments[0].allocations = [{ invoiceId: 'INV-1', amountMinor: 11900 }, { invoiceId: 'INV-1', amountMinor: 500 }];
  const r = reconcile(d);
  assert.equal(one(r, 'ALLOCATION_EXCEEDS_INVOICE')[0].differenceMinor, 500);
  assert.equal(one(r, 'ALLOCATION_EXCEEDS_PAYMENT')[0].differenceMinor, 500);
  assert.equal(r.invoices[0].allocatedMinor, 12400, 'the allocation is counted as it was given, not clamped to hide it');
});

test('F14 settlement lines, payout totals and the bank figure are each checked on their own', () => {
  const d = dataset();
  d.settlements[0].lines[0].amountMinor = 11800;
  d.payouts[0].amountMinor = 11700;
  d.bankTransactions[0].amountMinor = 11800;
  const r = reconcile(d);
  assert.equal(one(r, 'SETTLEMENT_LINES_NOT_TOTAL')[0].differenceMinor, -100);
  // the payout is held to the settlement's stated total (11900), not to the lines that already failed: the difference is
  // 200, so the two findings do not both shrink to the same number and hide which figure is wrong.
  assert.equal(one(r, 'PAYOUT_NOT_SETTLEMENTS')[0].differenceMinor, 200);
  assert.equal(one(r, 'BANK_TRANSACTION_NOT_PAYOUT')[0].differenceMinor, 100);
});

test('F15 a payout whose bank transaction is absent or unknown is reported, never assumed settled', () => {
  const missing = dataset();
  missing.payouts[0].bankTransactionId = 'BTX-9';
  const r1 = reconcile(missing);
  assert.equal(one(r1, 'PAYOUT_WITHOUT_BANK_TRANSACTION').length, 1);
  assert.equal(r1.payouts[0].bankTransaction, 'named but absent');

  const unnamed = dataset();
  delete unnamed.payouts[0].bankTransactionId;
  const r2 = reconcile(unnamed);
  assert.equal(r2.ok, true, 'no bank transaction named is not a finding, but it is stated');
  assert.equal(r2.payouts[0].bankTransaction, 'no bank transaction named');

  const dangling = dataset();
  dangling.payouts[0].settlementIds = ['STL-7'];
  const r3 = reconcile(dangling);
  assert.equal(one(r3, 'PAYOUT_SETTLEMENT_UNKNOWN').length, 1, 'a payout naming an absent settlement is its own code, not a bank one');
});

test('F16 an amount that is not an integer number of minor units is refused rather than reconciled', () => {
  const d = dataset();
  d.invoices[0].grossMinor = 119.5;
  const r = reconcile(d);
  assert.equal(one(r, 'AMOUNT_NOT_AN_INTEGER').length, 1);
  const unknown = reconcile({ currency: 'ZZZ', invoices: [] });
  assert.deepEqual(codes(unknown), ['CURRENCY_UNKNOWN']);
  assert.equal(unknown.totals, null, 'no totals are offered for a currency the engine cannot read');
  const mixed = dataset();
  mixed.invoices[1].currency = 'USD';
  assert.equal(one(reconcile(mixed), 'CURRENCY_MIXED').length, 1);
});

test('F17 the findings and the totals do not depend on the order the rows arrived in', () => {
  const d = dataset();
  d.invoices[1].grossMinor = 6000;
  d.settlements[0].lines[0].amountMinor = 11800;
  const a = reconcile(d);
  const shuffled = Object.assign({}, d, {
    invoices: d.invoices.slice().reverse(),
    payments: d.payments.slice().reverse(),
    settlements: d.settlements.slice().reverse(),
    payouts: d.payouts.slice().reverse(),
    bankTransactions: d.bankTransactions.slice().reverse()
  });
  const b = reconcile(shuffled);
  assert.deepEqual(codes(b), codes(a));
  assert.deepEqual(b.totals, a.totals);
  assert.deepEqual(b.invoices, a.invoices);
});

test('F37 each dangling reference names the thing that dangles: an allocation, a settlement invoice, a payout settlement', () => {
  const alloc = dataset();
  alloc.payments[0].allocations = [{ invoiceId: 'INV-404', amountMinor: 100 }];
  assert.deepEqual(one(reconcile(alloc), 'ALLOCATION_TARGET_UNKNOWN').map((f) => f.subject.invoiceId), ['INV-404']);
  assert.equal(one(reconcile(alloc), 'PAYOUT_SETTLEMENT_UNKNOWN').length, 0);
  assert.equal(one(reconcile(alloc), 'SETTLEMENT_INVOICE_UNKNOWN').length, 0);

  const settle = dataset();
  settle.settlements[0].invoiceIds = ['INV-404'];
  assert.deepEqual(one(reconcile(settle), 'SETTLEMENT_INVOICE_UNKNOWN').map((f) => f.subject.settlementId), ['STL-1']);
  assert.equal(one(reconcile(settle), 'ALLOCATION_TARGET_UNKNOWN').length, 0);

  const pay = dataset();
  pay.payouts[0].settlementIds = ['STL-404'];
  assert.deepEqual(one(reconcile(pay), 'PAYOUT_SETTLEMENT_UNKNOWN').map((f) => f.subject.settlementId), ['STL-404']);
  assert.equal(one(reconcile(pay), 'ALLOCATION_TARGET_UNKNOWN').length, 0);
});

test('F38 a payout with no settlement and no bank transaction behind it is a finding, not silence', () => {
  const d = dataset();
  d.payouts = [{ id: 'PO-9', amountMinor: 5000 }];
  const r = reconcile(d);
  const f = one(r, 'PAYOUT_WITHOUT_BACKING');
  assert.equal(f.length, 1);
  assert.equal(f[0].subject.payoutId, 'PO-9');
  assert.equal(f[0].differenceMinor, 5000, 'the money that left with nothing behind it');
  assert.equal(r.ok, false);
});

test('F39 every conservation statement in the totals can come out false', () => {
  const clean = reconcile(dataset()).totals.checks;
  assert.deepEqual(Object.values(clean), [true, true, true, true]);

  const overInvoice = dataset();
  overInvoice.payments[0].allocations = [{ invoiceId: 'INV-1', amountMinor: 12000 }];
  overInvoice.payments[0].amountMinor = 12000;
  assert.equal(reconcile(overInvoice).totals.checks.allocationsWithinInvoices, false);

  const overPayment = dataset();
  overPayment.payments[0].allocations = [{ invoiceId: 'INV-1', amountMinor: 11900 }, { invoiceId: 'INV-2', amountMinor: 100 }];
  assert.equal(reconcile(overPayment).totals.checks.allocationsWithinPayments, false);

  const overPaidOut = dataset();
  overPaidOut.payouts[0].amountMinor = 20000;
  overPaidOut.bankTransactions[0].amountMinor = 20000;
  assert.equal(reconcile(overPaidOut).totals.checks.payoutsWithinSettlements, false);

  const twice = dataset();
  twice.payouts = [{ id: 'PO-1', amountMinor: 11900, settlementIds: ['STL-1'] }, { id: 'PO-2', amountMinor: 11900, settlementIds: ['STL-1'] }];
  const r = reconcile(twice);
  assert.equal(r.totals.checks.noSettlementPaidTwice, false);
  assert.equal(one(r, 'SETTLEMENT_NAMED_BY_TWO_PAYOUTS').length, 1);
});
