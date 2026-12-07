import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, ALLOCATION_METHODS } from '../../../src/process/finance/index.js';

const invoices = () => [
  { id: 'INV-1', openMinor: 5000, dueAt: '2026-01-10' },
  { id: 'INV-2', openMinor: 7000, dueAt: '2026-01-05' },
  { id: 'INV-3', openMinor: 3000 }
];

test('F01 every minor unit of a payment is allocated or reported unapplied, and the two add back exactly', () => {
  for (const method of ALLOCATION_METHODS.filter((m) => m !== 'specified')) {
    for (const paid of [1, 999, 5000, 10000, 15000, 20000, 100001]) {
      const r = allocate({ amountMinor: paid, currency: 'EUR' }, invoices(), { method: method });
      assert.equal(r.ok, true, method + ' ' + paid);
      assert.equal(r.conservation.holds, true, method + ' at ' + paid + ': ' + JSON.stringify(r.conservation));
      assert.equal(r.allocatedMinor + r.unappliedMinor, paid);
      assert.ok(r.allocations.every((a) => a.amountMinor > 0 && Number.isSafeInteger(a.amountMinor)));
      for (const a of r.allocations) {
        const inv = invoices().find((i) => i.id === a.invoiceId);
        assert.ok(a.amountMinor <= inv.openMinor, a.invoiceId + ' over-allocated');
      }
    }
  }
});

test('F02 oldest-first pays by due date and then by id, and an invoice with no due date is paid last', () => {
  const r = allocate({ amountMinor: 10000, currency: 'EUR' }, invoices(), { method: 'oldest-first' });
  assert.deepEqual(r.allocations, [{ invoiceId: 'INV-2', amountMinor: 7000 }, { invoiceId: 'INV-1', amountMinor: 3000 }]);
  assert.equal(r.openAfterAllocationMinor, 5000, 'what is still open after the payment is stated, not left to arithmetic');
  assert.match(r.rule.orderedBy, /due date then id, undated last/);
});

test('F03 pro-rata splits by open balance, gives the remainder out by largest fraction then id, and does not depend on input order', () => {
  const a = allocate({ amountMinor: 10000, currency: 'EUR' }, invoices(), { method: 'pro-rata' });
  assert.deepEqual(a.allocations, [
    { invoiceId: 'INV-1', amountMinor: 3333 },
    { invoiceId: 'INV-2', amountMinor: 4667 },
    { invoiceId: 'INV-3', amountMinor: 2000 }
  ]);
  const shuffled = [invoices()[2], invoices()[0], invoices()[1]];
  const b = allocate({ amountMinor: 10000, currency: 'EUR' }, shuffled, { method: 'pro-rata' });
  assert.deepEqual(b.allocations, a.allocations, 'the same invoices in another order give the same split');
  assert.equal(a.conservation.holds && b.conservation.holds, true);
});

test('F04 the specified method pays the named invoices in the order named and refuses an invoice that is not there', () => {
  const r = allocate({ amountMinor: 9000, currency: 'EUR' }, invoices(), { method: 'specified', specified: ['INV-3', 'INV-1'] });
  assert.deepEqual(r.allocations, [{ invoiceId: 'INV-3', amountMinor: 3000 }, { invoiceId: 'INV-1', amountMinor: 5000 }]);
  assert.equal(r.unappliedMinor, 1000, 'a named list that is fully paid leaves the rest unapplied rather than inventing a target');
  const missing = allocate({ amountMinor: 100, currency: 'EUR' }, invoices(), { method: 'specified', specified: ['INV-9'] });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.refusals.map((x) => x.code), ['INVOICE_NOT_IN_LIST']);
  assert.equal(missing.refusals[0].subject.invoiceId, 'INV-9');
});

test('F05 an overpayment allocates no more than is open and states the unapplied remainder', () => {
  const r = allocate({ amountMinor: 20000, currency: 'EUR' }, invoices(), { method: 'oldest-first' });
  assert.equal(r.allocations.reduce((n, a) => n + a.amountMinor, 0), 15000);
  assert.equal(r.unappliedMinor, 5000);
  assert.equal(r.openAfterAllocationMinor, 0);
  assert.equal(r.conservation.holds, true);
});

test('F06 an amount that cannot be held exactly in its currency is refused rather than rounded', () => {
  const r = allocate({ amount: '10.005', currency: 'EUR' }, invoices());
  assert.equal(r.ok, false);
  assert.deepEqual(r.refusals.map((x) => x.code), ['AMOUNT_NOT_EXACT']);
  const jpy = allocate({ amount: '100.5', currency: 'JPY' }, [{ id: 'I', openMinor: 1000 }]);
  assert.equal(jpy.ok, false);
  assert.equal(jpy.refusals[0].code, 'AMOUNT_NOT_EXACT');
  const jpyOk = allocate({ amount: '100', currency: 'JPY' }, [{ id: 'I', openMinor: 1000 }]);
  assert.equal(jpyOk.ok, true);
  assert.equal(jpyOk.allocations[0].amountMinor, 100);
});

test('F07 the engine refuses what it cannot establish instead of guessing', () => {
  const cases = [
    [allocate({ amountMinor: 100, currency: 'ZZZ' }, invoices()), 'CURRENCY_UNKNOWN'],
    [allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'I', openMinor: 100, currency: 'USD' }]), 'MIXED_CURRENCY'],
    [allocate({ amountMinor: 0, currency: 'EUR' }, invoices()), 'PAYMENT_NOT_POSITIVE'],
    [allocate({ amountMinor: -5, currency: 'EUR' }, invoices()), 'PAYMENT_NOT_POSITIVE'],
    [allocate({ amountMinor: 100, currency: 'EUR' }, invoices(), { method: 'nearest' }), 'UNKNOWN_METHOD'],
    [allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'A', openMinor: 10 }, { id: 'A', openMinor: 10 }]), 'INVOICE_LISTED_TWICE'],
    [allocate({ amountMinor: 100, currency: 'EUR' }, invoices(), { method: 'specified', specified: [] }), 'SPECIFIED_EMPTY']
  ];
  for (const [result, code] of cases) {
    assert.equal(result.ok, false, code);
    assert.ok(result.refusals.some((x) => x.code === code), code + ' not refused: ' + JSON.stringify(result.refusals.map((x) => x.code)));
  }
});

test('F08 no invoice has an open balance: the whole payment is unapplied and nothing is invented', () => {
  const r = allocate({ amountMinor: 2500, currency: 'EUR' }, [{ id: 'I', openMinor: 0 }], { method: 'pro-rata' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.allocations, []);
  assert.equal(r.unappliedMinor, 2500);
  assert.equal(r.conservation.holds, true);
});

test('F35 a due date that is not an ISO calendar date is refused rather than sorted as text', () => {
  const bad = allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'A', openMinor: 100, dueAt: '10/01/2026' }]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.refusals.map((x) => x.code), ['DUE_DATE_NOT_ISO']);
  assert.equal(bad.refusals[0].subject.dueAt, '10/01/2026');
  const impossible = allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'A', openMinor: 100, dueAt: '2026-02-30' }]);
  assert.deepEqual(impossible.refusals.map((x) => x.code), ['DUE_DATE_NOT_ISO'], 'a day that does not exist is not a date');
  // the two formats that would sort the wrong way against each other are both refused, so no allocation happens at all
  const mixed = allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'A', openMinor: 100, dueAt: '2026-01-10' }, { id: 'B', openMinor: 100, dueAt: '01/02/2026' }]);
  assert.equal(mixed.ok, false);
  assert.deepEqual(mixed.refusals.map((x) => x.code), ['DUE_DATE_NOT_ISO']);
  assert.equal(allocate({ amountMinor: 100, currency: 'EUR' }, [{ id: 'A', openMinor: 100, dueAt: '2026-01-10' }]).ok, true);
});

test('F36 under the specified method, what is still open on the whole list and what is still open on the named invoices are separate figures', () => {
  const r = allocate({ amountMinor: 9000, currency: 'EUR' }, invoices(), { method: 'specified', specified: ['INV-3', 'INV-1'] });
  assert.equal(r.openAfterAllocationMinor, 7000, 'INV-2 was never named and is still open');
  assert.equal(r.unpaidNamedMinor, 0, 'everything the payment was aimed at is paid');
  const partial = allocate({ amountMinor: 1000, currency: 'EUR' }, invoices(), { method: 'specified', specified: ['INV-3'] });
  assert.equal(partial.unpaidNamedMinor, 2000);
  assert.equal(partial.openAfterAllocationMinor, 14000);
  const oldest = allocate({ amountMinor: 9000, currency: 'EUR' }, invoices(), { method: 'oldest-first' });
  assert.equal(oldest.unpaidNamedMinor, oldest.openAfterAllocationMinor, 'under the other methods every invoice is aimed at, so the two agree');
});
