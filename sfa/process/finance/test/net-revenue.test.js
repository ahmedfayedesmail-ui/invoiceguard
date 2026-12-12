// Net revenue per order, on the real settlement parser's output. The numbers here are checked by hand
// against the synthetic file the generator writes, not against the engine's own idea of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNetRevenue, classifyRow, minorFromMajorNumber } from '../net-revenue.js';
import { generateSettlementFile } from '../synthetic.js';
import { parseSettlement } from '../../../src/ingest/settlement.js';

const parsed = (withFaults = false) => parseSettlement(generateSettlementFile({ seed: 7, withFaults }), { fileName: 'synthetic-settlement.tsv' });

test('a clean settlement reconciles to its own total with no residual', () => {
  const p = parsed(false);
  assert.equal(p.ok, true);
  const r = computeNetRevenue(p);
  assert.equal(r.reconciles, true);
  assert.equal(r.residual.amount, '0.00');
  assert.equal(r.total.currency, 'EUR');
  assert.deepEqual(r.issues, []);
  assert.ok(r.byOrder.length >= 3);
});

test('the order totals are principal minus commission and fulfilment, plus or minus refunds', () => {
  const r = computeNetRevenue(parsed(false));
  const o = r.byOrder.find((x) => x.orderId === 'ORD-1001');
  assert.equal(o.principal, '120.00');
  assert.equal(o.commission, '-18.00');
  assert.equal(o.fulfilment, '-4.50');
  assert.equal(o.refund, '-25.50');
  assert.equal(o.net, '72.00');
  const o2 = r.byOrder.find((x) => x.orderId === 'ORD-1003');
  assert.equal(o2.principal, '99.99');
  assert.equal(o2.tax, '15.00');
  assert.equal(o2.net, '101.49');
});

test('an account fee with no order is kept apart from the orders', () => {
  const r = computeNetRevenue(parsed(false));
  assert.equal(r.admin.EUR, '-25.00');
  assert.ok(!r.byOrder.some((o) => o.orderId === ''));
});

test('the order nets plus the account fees plus the residual equal the settlement total', () => {
  for (const faults of [false, true]) {
    const r = computeNetRevenue(parsed(faults));
    const net = r.byOrder.reduce((a, o) => a + minorFromMajorNumber(Number(o.net), o.currency), 0);
    const admin = minorFromMajorNumber(Number(r.admin.EUR ?? '0'), 'EUR');
    const residual = minorFromMajorNumber(Number(r.residual.amount), 'EUR');
    const total = minorFromMajorNumber(Number(r.total.amount), 'EUR');
    assert.equal(net + admin + residual, total, 'faults=' + faults);
  }
});

test('an amount name we do not know is reported and kept in other, never dropped', () => {
  const r = computeNetRevenue(parsed(true));
  const issue = r.issues.find((i) => i.code === 'UNKNOWN_AMOUNT_NAME');
  assert.ok(issue);
  assert.equal(issue.rows.length, 1);
  assert.match(issue.rows[0].excerpt, /Mystery Line/);
  const o = r.byOrder.find((x) => x.orderId === 'ORD-9999');
  assert.equal(o.other, '-1.00');
  assert.equal(r.reconciles, true);
});

test('a file that could not be read is an issue, and nothing is claimed from it', () => {
  const r = computeNetRevenue({ ok: false, error: 'TOO_MANY_ROWS', message: 'The file has too many lines.' });
  assert.equal(r.issues[0].code, 'FILE_NOT_READ');
  assert.equal(r.total.amount, null);
  assert.equal(r.reconciles, false);
  assert.equal(r.byOrder.length, 0);
});

test('two currencies are reported side by side and never added together', () => {
  const rows = [
    { file: 0, fileName: 'a.tsv', line: 2, type: 'Order', orderId: 'O-1', amountType: 'ItemPrice', desc: 'Principal', amount: 10, currency: 'EUR' },
    { file: 1, fileName: 'b.tsv', line: 2, type: 'Order', orderId: 'O-2', amountType: 'ItemPrice', desc: 'Principal', amount: 20, currency: 'USD' },
  ];
  const r = computeNetRevenue({ ok: true, rows, stats: {} });
  assert.equal(r.total.amount, null);
  assert.deepEqual(r.total.byCurrency, { EUR: '10.00', USD: '20.00' });
  assert.ok(r.issues.some((i) => i.code === 'MIXED_CURRENCIES'));
});

test('a row with no currency is reported rather than guessed', () => {
  const r = computeNetRevenue({ ok: true, rows: [{ file: 0, fileName: 'a.tsv', line: 2, type: 'Order', orderId: 'O-1', amountType: 'ItemPrice', desc: 'Principal', amount: 10, currency: '' }], stats: {} });
  assert.ok(r.issues.some((i) => i.code === 'ROW_WITHOUT_CURRENCY'));
  assert.equal(r.reconciles, false);
});

test('a parser amount becomes minor units exactly, and one that cannot is refused', () => {
  assert.equal(minorFromMajorNumber(1234.56, 'EUR'), 123456);
  assert.equal(minorFromMajorNumber(-0.01, 'EUR'), -1);
  assert.equal(minorFromMajorNumber(7, 'JPY'), 7);
  assert.throws(() => minorFromMajorNumber(1.234, 'EUR'), (e) => e.code === 'AMOUNT_TOO_MANY_DECIMALS');
  assert.throws(() => minorFromMajorNumber(1e21, 'EUR'), (e) => e.code === 'AMOUNT_UNREADABLE');
});

test('the classifier reads the names the settlement actually uses', () => {
  assert.equal(classifyRow({ type: 'Order', amountType: 'ItemPrice', desc: 'Principal' }).bucket, 'principal');
  assert.equal(classifyRow({ type: 'Order', amountType: 'ItemFees', desc: 'Commission' }).bucket, 'commission');
  assert.equal(classifyRow({ type: 'Order', amountType: 'ItemFees', desc: 'FBAWeightBasedFee' }).bucket, 'fulfilment');
  assert.equal(classifyRow({ type: 'Refund', amountType: 'ItemPrice', desc: 'Principal' }).bucket, 'refund');
  assert.equal(classifyRow({ type: 'ServiceFee', amountType: 'other-transaction', desc: 'Subscription' }).bucket, 'admin');
  assert.equal(classifyRow({ type: 'Order', amountType: 'other-transaction', desc: 'Something New' }).known, false);
});
