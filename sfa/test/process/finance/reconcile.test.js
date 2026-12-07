import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reconcile, datasetFromPeerEntities } from '../../../src/process/finance/index.js';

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
    { id: 'INV-1', grossMinor: 11900, creditedMinor: 0, allocatedMinor: 11900, openMinor: 0, status: 'paid', statedStatus: null },
    { id: 'INV-2', grossMinor: 5950, creditedMinor: 0, allocatedMinor: 0, openMinor: 5950, status: 'unpaid', statedStatus: null }
  ]);
  assert.deepEqual(r.totals.checks, {
    allocationsWithinInvoices: true,
    allocationsWithinPayments: true,
    payoutsMatchSettlements: true,
    noSettlementPaidTwice: true,
    noDuplicateObjectIds: true,
    creditsWithinInvoices: true,
    refundsWithinCreditNotes: true,
    everyFigureHasEvidence: true,
    ordersBilledWithinValue: true,
    settlementLinesMatchOrderItems: true
  });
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
  assert.equal(Object.values(clean).every((v) => v === true), true, JSON.stringify(clean));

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
  assert.equal(reconcile(overPaidOut).totals.checks.payoutsMatchSettlements, false, 'a payout that does not match the settlements it names');
  assert.equal(one(reconcile(overPaidOut), 'PAYOUT_NOT_SETTLEMENTS').length, 1);

  const twice = dataset();
  twice.payouts = [{ id: 'PO-1', amountMinor: 11900, settlementIds: ['STL-1'] }, { id: 'PO-2', amountMinor: 11900, settlementIds: ['STL-1'] }];
  const r = reconcile(twice);
  assert.equal(r.totals.checks.noSettlementPaidTwice, false);
  assert.equal(one(r, 'SETTLEMENT_NAMED_BY_TWO_PAYOUTS').length, 1);
});

test('F47 the same payment ingested twice is one payment: a 50.00 payment against a 100.00 invoice does not read as settled', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, netMinor: 10000, vatMinor: 0 }],
    payments: [
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }] },
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }] }
    ],
    settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(r.totals.paidMinor, 5000, 'the money that arrived, once');
  assert.equal(r.totals.allocatedMinor, 5000);
  assert.equal(r.invoices[0].status, 'partial');
  assert.equal(r.invoices[0].openMinor, 5000, 'the invoice is not paid');
  assert.equal(r.totals.checks.noDuplicateObjectIds, false);
  const f = r.findings.filter((x) => x.code === 'DUPLICATE_OBJECT_ID_COLLAPSED');
  assert.deepEqual(f.map((x) => [x.subject.kind, x.subject.id, x.subject.count]), [['payment', 'PAY-1', 2]]);
  assert.deepEqual(r.totals.identity.collapsed, [{ kind: 'payment', id: 'PAY-1', count: 2 }]);
  assert.equal(r.ok, false, 'a dataset that repeated an object says so rather than reading clean');
});

test('F48 the same settlement ingested twice settles once, and the totals and the payout check cannot disagree', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    payments: [],
    settlements: [
      { id: 'SET-1', totalMinor: 10000, lines: [{ id: 'L1', amountMinor: 10000 }] },
      { id: 'SET-1', totalMinor: 10000, lines: [{ id: 'L1', amountMinor: 10000 }] }
    ],
    payouts: [{ id: 'PO-1', amountMinor: 10000, settlementIds: ['SET-1'], bankTransactionId: 'BTX-1' }],
    bankTransactions: [{ id: 'BTX-1', amountMinor: 10000 }]
  });
  assert.equal(r.totals.settledMinor, 10000, 'not 20000');
  assert.equal(r.totals.unsettledMinor, 0);
  assert.equal(r.settlements.length, 1);
  assert.equal(r.totals.checks.noSettlementPaidTwice, true);
  assert.equal(r.totals.checks.noDuplicateObjectIds, false);
  assert.equal(r.payouts[0].relation, 'matches');
});

test('F49 two rows that share an id and are not the same record are refused, not resolved by choosing one', () => {
  const r = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 100 }, { id: 'INV-1', grossMinor: 200 }] });
  assert.equal(r.ok, false);
  assert.equal(r.totals, null, 'no totals are offered for a dataset whose objects are not identified');
  assert.deepEqual(r.findings.map((f) => f.code), ['DUPLICATE_OBJECT_ID_CONFLICT']);
  assert.equal(r.findings[0].subject.distinctRecords, 2);
  assert.equal(r.findings[0].subject.kind, 'invoice');
});

test('F50 two separate transactions that look identical both count, and the basis for calling them separate is stated', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }, { id: 'INV-2', grossMinor: 10000 }],
    payments: [
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }], paidAt: '2026-01-09T10:00:00Z', bankTransactionId: 'BTX-1' },
      { id: 'PAY-2', amountMinor: 5000, allocations: [{ invoiceId: 'INV-2', amountMinor: 5000 }], paidAt: '2026-01-09T10:00:00Z', bankTransactionId: 'BTX-2' }
    ],
    settlements: [], payouts: [],
    bankTransactions: [{ id: 'BTX-1', amountMinor: 5000 }, { id: 'BTX-2', amountMinor: 5000 }]
  });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.totals.paidMinor, 10000, 'same amount, same currency, same date, two different objects: both are money');
  assert.equal(r.payments.length, 2);
  assert.match(r.totals.identity.basis, /equal amounts, currencies or dates are never identity/);
  // and the exact repeat of one of those rows is not a second payment
  const repeated = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    payments: [
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }], paidAt: '2026-01-09T10:00:00Z', bankTransactionId: 'BTX-1' },
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }], paidAt: '2026-01-09T10:00:00Z', bankTransactionId: 'BTX-1' }
    ],
    settlements: [], payouts: [], bankTransactions: [{ id: 'BTX-1', amountMinor: 5000 }]
  });
  assert.equal(repeated.totals.paidMinor, 5000);
  assert.equal(repeated.payments.length, 1);
});

test('F51 two invoices that bill the same order and disagree are both kept, with the disagreement named', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [
      { id: 'INV-1', grossMinor: 10000, orderIds: ['ORD-1'], status: 'issued' },
      { id: 'INV-2', grossMinor: 12000, orderIds: ['ORD-1'], status: 'paid' }
    ],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const amount = r.findings.filter((f) => f.code === 'CONFLICTING_INVOICE_FOR_ORDER' && f.differenceMinor !== undefined);
  assert.equal(amount.length, 1);
  assert.deepEqual(amount[0].subject.invoiceIds, ['INV-1', 'INV-2']);
  assert.deepEqual(amount[0].subject.amountsMinor, [10000, 12000]);
  assert.equal(amount[0].differenceMinor, 2000);
  const status = r.findings.filter((f) => f.code === 'CONFLICTING_INVOICE_FOR_ORDER' && f.subject.statuses !== undefined);
  assert.equal(status.length, 1);
  assert.deepEqual(status[0].subject.statuses, ['issued', 'paid']);
  assert.equal(r.invoices.length, 2, 'both records are kept');
  assert.equal(r.totals.invoicedMinor, 22000, 'and both are counted, because both are in the data');
});

test('F52 two payments claiming one bank transaction and disagreeing are both kept', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    payments: [
      { id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }], bankTransactionId: 'BTX-1' },
      { id: 'PAY-2', amountMinor: 4000, allocations: [{ invoiceId: 'INV-1', amountMinor: 4000 }], bankTransactionId: 'BTX-1' }
    ],
    settlements: [], payouts: [], bankTransactions: [{ id: 'BTX-1', amountMinor: 5000 }]
  });
  const f = r.findings.filter((x) => x.code === 'CONFLICTING_PAYMENT_FOR_BANK_TRANSACTION');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].subject.paymentIds, ['PAY-1', 'PAY-2']);
  assert.equal(f[0].differenceMinor, 1000);
  assert.equal(r.payments.length, 2);
});

test('F53 an empty dataset reconciles to zero and says so, rather than failing or inventing an object', () => {
  const r = reconcile({ currency: 'EUR' });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.deepEqual(r.invoices, []);
  assert.equal(r.totals.invoicedMinor, 0);
  assert.equal(r.totals.paidMinor, 0);
  assert.equal(r.totals.checks.allocationsWithinInvoices, true);
  assert.equal(r.totals.checks.noDuplicateObjectIds, true);
  assert.deepEqual(r.totals.identity.collapsed, []);
});

test('F54 an incomplete record is reported for what it does not say, and the checks it cannot support stay out of the way', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    payments: [],
    settlements: [{ id: 'SET-1' }],
    payouts: [],
    bankTransactions: []
  });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.invoices[0].openMinor, 10000);
  assert.equal(r.settlements[0].totalMinor, 0, 'no lines and no total is zero, and the row says it came from its lines');
  assert.equal(r.totals.checks.allocationsWithinInvoices, true);
});

test('F55 twenty thousand invoices and twenty thousand payments reconcile in one pass, correctly and quickly', () => {
  const N = 20000;
  const invoices = [];
  const payments = [];
  for (let i = 0; i < N; i++) {
    const id = 'INV-' + i;
    invoices.push({ id: id, netMinor: 10000, vatMinor: 1900, grossMinor: 11900 });
    payments.push({ id: 'PAY-' + i, amountMinor: 11900, allocations: [{ invoiceId: id, amountMinor: 11900 }] });
  }
  const started = process.hrtime.bigint();
  const r = reconcile({ currency: 'EUR', invoices: invoices, payments: payments, settlements: [], payouts: [], bankTransactions: [] });
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(r.ok, true, JSON.stringify(r.findings.slice(0, 3)));
  assert.equal(r.totals.invoicedMinor, N * 11900);
  assert.equal(r.totals.allocatedMinor, N * 11900);
  assert.equal(r.totals.openMinor, 0);
  assert.equal(r.invoices.filter((i) => i.status === 'paid').length, N);
  assert.ok(elapsedMs < 5000, 'reconcile took ' + elapsedMs.toFixed(0) + ' ms for ' + (2 * N) + ' objects');
  assert.equal(typeof elapsedMs, 'number');
});

test('F56 a credit note reduces what an invoice still owes before any payment is applied', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }, { id: 'INV-2', grossMinor: 5000 }],
    creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 10000 }],
    payments: [{ id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-2', amountMinor: 5000 }] }],
    settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.deepEqual(r.invoices.map((i) => [i.id, i.creditedMinor, i.allocatedMinor, i.openMinor, i.status]), [
    ['INV-1', 10000, 0, 0, 'credited'],
    ['INV-2', 0, 5000, 0, 'paid']
  ]);
  assert.equal(r.totals.creditedMinor, 10000);
  assert.equal(r.totals.openMinor, 0);
  assert.deepEqual(r.creditNotes, [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 10000 }]);
});

test('F57 a credit note larger than its invoice is exposed with the excess, not netted away to zero', () => {
  const r = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 1000 }], creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 1500 }], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  const f = r.findings.filter((x) => x.code === 'CREDIT_NOTE_EXCEEDS_INVOICE');
  assert.equal(f.length, 1);
  assert.equal(f[0].differenceMinor, 500);
  assert.equal(r.invoices[0].openMinor, -500, 'the balance in the other direction is shown');
  assert.equal(r.totals.checks.creditsWithinInvoices, false);
});

test('F58 a credit note against an invoice that is not there is a finding', () => {
  const r = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 1000 }], creditNotes: [{ id: 'CN-1', invoiceId: 'INV-404', amountMinor: 100 }], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  assert.deepEqual(r.findings.filter((x) => x.code === 'CREDIT_NOTE_UNKNOWN_INVOICE').map((x) => [x.subject.creditNoteId, x.subject.invoiceId]), [['CN-1', 'INV-404']]);
});

test('F59 refunds are held to the credit note they draw on, and to a note that exists', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 3000 }],
    refunds: [{ id: 'RF-1', creditNoteId: 'CN-1', amountMinor: 2000 }, { id: 'RF-2', creditNoteId: 'CN-1', amountMinor: 1500 }, { id: 'RF-3', creditNoteId: 'CN-9', amountMinor: 50 }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const over = r.findings.filter((x) => x.code === 'REFUND_EXCEEDS_CREDIT_NOTE');
  assert.equal(over.length, 1, 'the second refund takes the total past the note');
  assert.equal(over[0].differenceMinor, 500);
  assert.deepEqual(r.findings.filter((x) => x.code === 'REFUND_UNKNOWN_CREDIT_NOTE').map((x) => x.subject.refundId), ['RF-3']);
  assert.equal(r.totals.checks.refundsWithinCreditNotes, false);
  assert.equal(r.refunds.length, 3, 'every refund is kept, including the one that does not fit');
});

test('F60 evidence: a partial evidence layer is a gap, no evidence layer at all is not', () => {
  const partial = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 1000, evidence: { source: 'invoices.csv', line: 2 } }, { id: 'INV-2', grossMinor: 1000 }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const f = partial.findings.filter((x) => x.code === 'EVIDENCE_MISSING');
  assert.equal(f.length, 1);
  assert.deepEqual(partial.totals.evidence, { objects: 2, withEvidence: 1, without: 1 });
  assert.equal(partial.totals.checks.everyFigureHasEvidence, false);

  const none = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 1000 }], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  assert.equal(none.findings.filter((x) => x.code === 'EVIDENCE_MISSING').length, 0, 'a dataset with no evidence layer is not accused of missing evidence');
  assert.equal(none.totals.checks.everyFigureHasEvidence, true);

  const full = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 1000, evidence: { source: 'a', line: 1 } }], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  assert.deepEqual(full.totals.evidence, { objects: 1, withEvidence: 1, without: 0 });
  assert.equal(full.totals.checks.everyFigureHasEvidence, true);
});

test('F61 credit notes and refunds follow the same identity rules as everything else', () => {
  const repeated = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 2000 }, { id: 'CN-1', invoiceId: 'INV-1', amountMinor: 2000 }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(repeated.invoices[0].creditedMinor, 2000, 'a credit note seen twice is credited once');
  assert.equal(repeated.totals.checks.noDuplicateObjectIds, false);
  const conflicting = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }],
    creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 2000 }, { id: 'CN-1', invoiceId: 'INV-1', amountMinor: 2500 }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(conflicting.ok, false);
  assert.deepEqual(conflicting.findings.map((x) => x.code), ['DUPLICATE_OBJECT_ID_CONFLICT']);
  assert.equal(conflicting.totals, null);
});

test('F62 a dataset with credit notes and refunds reconciles to the same answer twice', () => {
  const build = () => ({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000 }, { id: 'INV-2', grossMinor: 4000 }],
    creditNotes: [{ id: 'CN-1', invoiceId: 'INV-1', amountMinor: 2500 }, { id: 'CN-2', invoiceId: 'INV-2', amountMinor: 4000 }],
    refunds: [{ id: 'RF-1', creditNoteId: 'CN-1', amountMinor: 1000 }],
    payments: [{ id: 'PAY-1', amountMinor: 5000, allocations: [{ invoiceId: 'INV-1', amountMinor: 5000 }] }],
    settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(JSON.stringify(reconcile(build())), JSON.stringify(reconcile(build())));
  const r = reconcile(build());
  assert.deepEqual(r.invoices.map((i) => [i.id, i.openMinor, i.status]), [['INV-1', 2500, 'partial'], ['INV-2', 0, 'credited']]);
});

test('F63 a stated payment status that the money contradicts is reported with both values, and a document status is not treated as a payment claim', () => {
  const statedPaid = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, netMinor: 10000, vatMinor: 0, status: 'paid' }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const f = statedPaid.findings.filter((x) => x.code === 'STATUS_CONTRADICTED_BY_MONEY');
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].subject.statedStatus, f[0].subject.statedMeans, f[0].subject.derivedFromMoney], ['paid', 'paid', 'unpaid']);
  assert.equal(statedPaid.invoices[0].status, 'unpaid', 'the money is reported as it is');
  assert.equal(statedPaid.invoices[0].statedStatus, 'paid', 'and what the source said is kept beside it');

  const statedOpen = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, status: 'open' }],
    payments: [{ id: 'PAY-1', amountMinor: 10000, allocations: [{ invoiceId: 'INV-1', amountMinor: 10000 }] }],
    settlements: [], payouts: [], bankTransactions: []
  });
  assert.deepEqual(statedOpen.findings.filter((x) => x.code === 'STATUS_CONTRADICTED_BY_MONEY').map((x) => [x.subject.statedStatus, x.subject.derivedFromMoney]), [['open', 'paid']]);

  const documentStatus = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, status: 'issued' }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  assert.equal(documentStatus.findings.filter((x) => x.code === 'STATUS_CONTRADICTED_BY_MONEY').length, 0, 'issued says where the paperwork got to, not whether it was paid');
  assert.equal(documentStatus.invoices[0].statedStatusKind, 'document');
  assert.equal(documentStatus.invoices[0].statedStatus, 'issued');

  const unknownWord = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, status: 'provisionally_fine' }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  assert.deepEqual(unknownWord.findings.filter((x) => x.code === 'STATUS_NOT_UNDERSTOOD').map((x) => x.subject.statedStatus), ['provisionally_fine']);
});

test('F64 a field this engine does not read is named, because a value nobody reads can hide the conflict the row is about', () => {
  const r = reconcile({
    currency: 'EUR',
    invoices: [{ id: 'INV-1', grossMinor: 10000, orderId: 'ORD-1' }, { id: 'INV-2', grossMinor: 10000, orderIds: ['ORD-1'] }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const f = r.findings.filter((x) => x.code === 'UNRECOGNISED_FIELD');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].subject.fields, ['orderId']);
  assert.deepEqual(f[0].subject.counts, { orderId: 1 });
  assert.equal(f[0].subject.kind, 'invoice');
  const clean = reconcile({ currency: 'EUR', invoices: [{ id: 'INV-1', grossMinor: 10000, orderIds: ['ORD-1'] }], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  assert.equal(clean.findings.filter((x) => x.code === 'UNRECOGNISED_FIELD').length, 0);
});

test('F65 an order billed for more than it is worth is caught even when every total balances', () => {
  const r = reconcile({
    currency: 'EUR',
    orders: [{ id: 'ORD-1', valueMinor: 7450, skus: ['PH-DOCK-1'] }],
    invoices: [{ id: 'INV-1', grossMinor: 7450, orderIds: ['ORD-1'] }, { id: 'INV-2', grossMinor: 7450, orderIds: ['ORD-1'] }],
    payments: [], settlements: [], payouts: [], bankTransactions: []
  });
  const f = r.findings.filter((x) => x.code === 'ORDER_BILLED_MORE_THAN_ORDERED');
  assert.equal(f.length, 1);
  assert.equal(f[0].differenceMinor, 7450);
  assert.deepEqual([f[0].subject.billedMinor, f[0].subject.orderValueMinor], [14900, 7450]);
  assert.equal(r.totals.checks.ordersBilledWithinValue, false);
});

test('F66 a settlement line naming an item its order does not contain, or an order that is not there, is caught', () => {
  const r = reconcile({
    currency: 'EUR',
    orders: [{ id: 'ORD-1', valueMinor: 7450, skus: ['PH-DOCK-1'] }, { id: 'ORD-2', valueMinor: 7450, skus: ['PH-CASE-1'] }],
    invoices: [],
    payments: [],
    settlements: [{ id: 'S1', totalMinor: 14900, lines: [
      { id: 'L1', amountMinor: 7450, orderId: 'ORD-1', sku: 'PH-CASE-1' },
      { id: 'L2', amountMinor: 7450, orderId: 'ORD-9', sku: 'PH-CASE-1' }
    ] }],
    payouts: [], bankTransactions: []
  });
  const sku = r.findings.filter((x) => x.code === 'SETTLEMENT_LINE_SKU_NOT_IN_ORDER');
  assert.equal(sku.length, 1);
  assert.deepEqual([sku[0].subject.lineId, sku[0].subject.orderId, sku[0].subject.sku, sku[0].subject.orderSkus], ['L1', 'ORD-1', 'PH-CASE-1', ['PH-DOCK-1']]);
  assert.deepEqual(r.findings.filter((x) => x.code === 'SETTLEMENT_LINE_UNKNOWN_ORDER').map((x) => x.subject.orderId), ['ORD-9']);
  assert.equal(r.totals.checks.settlementLinesMatchOrderItems, false);
});

test('F67 the two peer scenarios the engine used to call clean are now answered from their own data', () => {
  const read = (name) => JSON.parse(readFileSync(new URL('../../../fixtures/third-party/peer-fixtures/' + name + '/entities.json', import.meta.url), 'utf8'));

  const wrong = datasetFromPeerEntities(read('s25_balanced_but_wrong'));
  const rw = reconcile(wrong.dataset);
  assert.deepEqual([...new Set(rw.findings.map((f) => f.code))].sort(), ['ORDER_BILLED_MORE_THAN_ORDERED', 'SETTLEMENT_LINE_SKU_NOT_IN_ORDER']);
  assert.equal(rw.totals.checks.ordersBilledWithinValue, false);
  assert.equal(rw.totals.checks.settlementLinesMatchOrderItems, false);

  const status = datasetFromPeerEntities(read('s18_conflicting_status'));
  const rs = reconcile(status.dataset);
  assert.equal(rs.invoices[0].statedStatus, 'issued');
  assert.equal(rs.invoices[0].statedStatusKind, 'document');
  assert.equal(rs.findings.filter((f) => f.code === 'STATUS_CONTRADICTED_BY_MONEY').length, 0, 'the only status word in this scenario is a document state, so nothing in the data contradicts the money');
});

test('R-REFUSAL every refusal returns the same six arrays and no totals, so a caller never gets a half-built result', () => {
  const arrays = (r) => Object.keys(r).filter((k) => Array.isArray(r[k])).sort();
  const six = ['creditNotes', 'findings', 'invoices', 'payments', 'payouts', 'refunds', 'settlements'];
  const normal = reconcile({ currency: 'EUR', invoices: [], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  const unknownCurrency = reconcile({ currency: 'XYZ', invoices: [], payments: [], settlements: [], payouts: [], bankTransactions: [] });
  const conflicting = reconcile({
    currency: 'EUR', invoices: [], settlements: [], payouts: [], bankTransactions: [],
    payments: [{ id: 'P-1', amountMinor: 100, allocations: [] }, { id: 'P-1', amountMinor: 200, allocations: [] }]
  });
  for (const [label, r] of [['normal', normal], ['unknown currency', unknownCurrency], ['conflicting ids', conflicting]]) {
    assert.deepEqual(arrays(r), six, label);
    assert.equal(typeof r.ok, 'boolean', label);
  }
  assert.equal(normal.ok, true);
  for (const [label, r] of [['unknown currency', unknownCurrency], ['conflicting ids', conflicting]]) {
    assert.equal(r.ok, false, label);
    assert.equal(r.totals, null, label);
    assert.ok(r.findings.length >= 1, label);
    assert.equal(r.invoices.length + r.payments.length + r.settlements.length + r.payouts.length + r.creditNotes.length + r.refunds.length, 0, label);
  }
  assert.deepEqual(unknownCurrency.findings.map((f) => f.code), ['CURRENCY_UNKNOWN']);
  assert.deepEqual(conflicting.findings.map((f) => f.code), ['DUPLICATE_OBJECT_ID_CONFLICT']);
});
