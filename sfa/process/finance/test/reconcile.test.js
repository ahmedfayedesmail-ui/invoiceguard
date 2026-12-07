// A settlement against the invoices it should cover. Every difference has to carry its own explanation
// and its own rows, and the parts have to add up to the total the check reports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileSettlement, DIFFERENCE_CODES } from '../reconcile.js';

const settlement = (lines, over = {}) => ({ id: 'S-1', currency: 'EUR', periodEnd: '2026-11-30', file: 'settlement.tsv', lines, ...over });
const invoice = (id, totalMinor, over = {}) => ({ id, orderId: 'O-' + id, currency: 'EUR', totalMinor, fees: [], ...over });

const clean = () => reconcileSettlement({
  settlement: settlement([
    { line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 },
    { line: 3, kind: 'fee', invoiceId: 'INV-1', feeType: 'commission', amountMinor: -1500 },
    { line: 4, kind: 'fee', invoiceId: 'INV-1', feeType: 'fulfilment', amountMinor: -500 },
  ], { depositMinor: 8000 }),
  invoices: [invoice('INV-1', 10000, { fees: [{ type: 'commission', amountMinor: 1500 }, { type: 'fulfilment', amountMinor: 500 }] })],
});

test('a settlement that matches its invoice produces no difference at all', () => {
  const r = clean();
  assert.equal(r.status, 'matched');
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.findings, []);
  assert.equal(r.totals.differenceMinor, 0);
  assert.equal(r.totals.depositDifferenceMinor, 0);
  assert.deepEqual(r.matched, ['INV-1']);
});

test('a fee that does not reconcile is its own finding, with the fee name and the amount', () => {
  const r = reconcileSettlement({
    settlement: settlement([
      { line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 },
      { line: 3, kind: 'fee', invoiceId: 'INV-1', feeType: 'commission', amountMinor: -1800 },
    ]),
    invoices: [invoice('INV-1', 10000, { fees: [{ type: 'commission', amountMinor: 1500 }] })],
  });
  assert.equal(r.status, 'differences');
  const d = r.differences.find((x) => x.code === 'FEE_DIFFERS');
  assert.equal(d.differenceMinor, -300);
  assert.equal(d.feeType, 'commission');
  const f = r.findings.find((x) => x.kind === 'fee_differs');
  assert.equal(f.money.amount, '3.00');
  assert.match(f.title, /higher than the invoice said/);
  assert.match(f.evidence.calculation, /commission: invoice said 15\.00, settlement shows 18\.00, difference -3\.00 EUR/);
  assert.ok(f.evidence.rows.some((row) => row.line === 3));
  assert.equal(f.status, 'needs_review');
});

test('the money the settlement pays is compared with the invoice, in both directions', () => {
  const less = reconcileSettlement({ settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 9700 }]), invoices: [invoice('INV-1', 10000)] });
  const more = reconcileSettlement({ settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10300 }]), invoices: [invoice('INV-1', 10000)] });
  assert.equal(less.findings[0].money.direction, 'owed_to_seller');
  assert.equal(less.findings[0].money.amount, '3.00');
  assert.equal(more.findings[0].money.direction, 'owed_by_seller');
});

test('a refund the invoice does not show is a difference of its own', () => {
  const r = reconcileSettlement({
    settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 }, { line: 3, kind: 'refund', invoiceId: 'INV-1', amountMinor: -1200 }]),
    invoices: [invoice('INV-1', 10000, { refundedMinor: 0 })],
  });
  const d = r.differences.find((x) => x.code === 'REFUND_DIFFERS');
  assert.equal(d.differenceMinor, -1200);
  assert.ok(r.findings.some((f) => f.kind === 'refund_differs' && f.money.amount === '12.00'));
});

test('a line that belongs to no invoice is reported, not guessed into one', () => {
  const r = reconcileSettlement({ settlement: settlement([{ line: 9, kind: 'order', orderId: 'O-999', amountMinor: 7700 }]), invoices: [invoice('INV-1', 10000)] });
  const f = r.findings.find((x) => x.kind === 'settlement_line_without_invoice');
  assert.ok(f);
  assert.equal(f.money.amount, '77.00');
  assert.equal(f.events[0].objectIds[0], 'O-999');
  assert.equal(r.totals.orphanLinesMinor, 7700);
  assert.equal(r.totals.invoiceLinesMinor, 0);
});

test('an invoice with no line in the settlement is reported with what it expected to net', () => {
  const r = reconcileSettlement({ settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 }]), invoices: [invoice('INV-1', 10000), invoice('INV-2', 3000, { fees: [{ type: 'commission', amountMinor: 300 }] })] });
  const d = r.differences.find((x) => x.code === 'INVOICE_NOT_IN_SETTLEMENT');
  assert.equal(d.invoiceId, 'INV-2');
  assert.equal(d.differenceMinor, -2700);
  assert.ok(r.findings.some((f) => f.kind === 'invoice_not_in_settlement' && f.money.amount === '27.00'));
});

test('a fee of the account itself is not an orphan line', () => {
  const r = reconcileSettlement({
    settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 }, { line: 3, kind: 'fee', feeType: 'account', amountMinor: -2500 }]),
    invoices: [invoice('INV-1', 10000)],
  });
  assert.equal(r.totals.accountFeesMinor, -2500);
  assert.equal(r.totals.orphanLinesMinor, 0);
  assert.ok(!r.findings.some((f) => f.kind === 'settlement_line_without_invoice'));
});

test('a settlement whose lines do not add up to the deposit says so, on its own', () => {
  const r = reconcileSettlement({
    settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 }], { depositMinor: 10050 }),
    invoices: [invoice('INV-1', 10000)],
  });
  const f = r.findings.find((x) => x.kind === 'deposit_differs');
  assert.equal(f.money.amount, '0.50');
  assert.equal(f.money.direction, 'owed_to_seller');
  assert.equal(r.totals.depositDifferenceMinor, -50);
});

test('the explained parts add up to the difference the check reports', () => {
  const r = reconcileSettlement({
    settlement: settlement([
      { line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 9700 },
      { line: 3, kind: 'fee', invoiceId: 'INV-1', feeType: 'commission', amountMinor: -1800 },
      { line: 4, kind: 'refund', invoiceId: 'INV-1', amountMinor: -500 },
      { line: 5, kind: 'adjustment', invoiceId: 'INV-1', amountMinor: -250 },
    ]),
    invoices: [invoice('INV-1', 10000, { refundedMinor: 0, fees: [{ type: 'commission', amountMinor: 1500 }] })],
  });
  const parts = r.differences.filter((d) => d.scope === 'invoice').reduce((a, d) => a + d.differenceMinor, 0);
  assert.equal(parts, r.totals.differenceMinor);
  assert.equal(r.totals.lineSumMinor, r.totals.invoiceLinesMinor + r.totals.accountFeesMinor + r.totals.orphanLinesMinor);
});

test('an invoice in another currency is left out rather than converted', () => {
  const r = reconcileSettlement({ settlement: settlement([{ line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 }]), invoices: [invoice('INV-1', 10000), { id: 'INV-2', currency: 'USD', totalMinor: 5000, fees: [] }] });
  assert.ok(r.problems.some((p) => p.code === 'INVOICE_CURRENCY_DIFFERS'));
  assert.ok(!r.differences.some((d) => d.invoiceId === 'INV-2'));
});

test('a settlement line of a kind we do not know is reported and left out', () => {
  const r = reconcileSettlement({ settlement: settlement([{ line: 2, kind: 'mystery', invoiceId: 'INV-1', amountMinor: 100 }]), invoices: [invoice('INV-1', 10000)] });
  assert.ok(r.problems.some((p) => p.code === 'LINE_KIND_UNKNOWN'));
  assert.equal(r.totals.lineSumMinor, 0);
});

const mixed = () => reconcileSettlement({
  settlement: settlement([
    { line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 9700 },
    { line: 3, kind: 'fee', invoiceId: 'INV-1', feeType: 'commission', amountMinor: -1800 },
    { line: 4, kind: 'adjustment', invoiceId: 'INV-1', amountMinor: -500 },
    { line: 5, kind: 'order', orderId: 'O-999', amountMinor: 2500 },
  ], { depositMinor: 9000 }),
  invoices: [invoice('INV-1', 10000, { fees: [{ type: 'commission', amountMinor: 1500 }] })],
});

test('every difference is a finding in the contract shape and the summary only points at it', () => {
  const r = mixed();
  const byId = new Map(r.findings.map((f) => [f.id, f]));
  assert.equal(byId.size, r.findings.length, 'no two findings share an id');
  assert.equal(r.differences.length, r.findings.length);
  for (const d of r.differences) {
    assert.ok(d.findingId, 'the summary carries the finding id: ' + d.code);
    assert.equal(d.finding, undefined, 'the summary is not a second copy of the finding: ' + d.code);
    const f = byId.get(d.findingId);
    assert.ok(f, 'and that finding is in the same result: ' + d.code);
    assert.ok(f.title && /[.!?]$/.test(f.title), d.code);
    assert.ok(f.action && /[.!?]$/.test(f.action), d.code);
    assert.ok(!/\d/.test(f.action), 'the action carries no numbers: ' + d.code);
    assert.ok(f.evidence.rows.length > 0, d.code);
    assert.ok(f.evidence.calculation.trim(), d.code);
    assert.ok(['high', 'medium', 'low'].includes(f.evidence.confidence), d.code);
    assert.equal(f.money.amount, (Math.abs(d.differenceMinor) / 100).toFixed(2), d.code);
    assert.ok(DIFFERENCE_CODES[d.code], 'the code has plain wording written for it: ' + d.code);
    assert.equal(DIFFERENCE_CODES[d.code].action, f.action, 'one plain action per code, from one place');
    assert.ok(DIFFERENCE_CODES[d.code].titles.includes(f.title), 'one plain sentence per code, from one place');
  }
  assert.deepEqual([...new Set(r.differences.map((d) => d.code))].sort(), ['ADJUSTMENT_LINE', 'DEPOSIT_DIFFERS', 'FEE_DIFFERS', 'LINE_WITHOUT_INVOICE', 'PRINCIPAL_DIFFERS']);
});

test('every difference code has plain wording a page can render without inventing it', () => {
  for (const [code, entry] of Object.entries(DIFFERENCE_CODES)) {
    assert.ok(entry.action && /[.!?]$/.test(entry.action), code);
    assert.ok(!/\d/.test(entry.action), 'no numbers in the action: ' + code);
    assert.ok(entry.titles.length > 0, code);
    for (const t of entry.titles) assert.ok(/[.!?]$/.test(t), code);
    assert.ok(['invoice', 'orphan', 'settlement'].includes(entry.scope), code);
  }
});

test('two fees of different types on one order are two findings with two ids', () => {
  const r = reconcileSettlement({
    settlement: settlement([
      { line: 2, kind: 'order', invoiceId: 'INV-1', amountMinor: 10000 },
      { line: 3, kind: 'fee', invoiceId: 'INV-1', feeType: 'commission', amountMinor: -1800 },
      { line: 4, kind: 'fee', invoiceId: 'INV-1', feeType: 'fulfilment', amountMinor: -700 },
    ]),
    invoices: [invoice('INV-1', 10000, { fees: [{ type: 'commission', amountMinor: 1500 }, { type: 'fulfilment', amountMinor: 500 }] })],
  });
  const fees = r.differences.filter((d) => d.code === 'FEE_DIFFERS');
  assert.equal(fees.length, 2);
  assert.notEqual(fees[0].findingId, fees[1].findingId);
  assert.equal(new Set(r.findings.map((f) => f.id)).size, r.findings.length);
});
