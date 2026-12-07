// Two defects the simulation corpus found, kept as tests: money charged for more units than the same report says were
// bought, and a settlement view comparison that blamed the event log for money the file puts on no order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../../src/ingest/index.js';
import { logFromSettlementText } from '../../../src/process/from-settlement.js';
import { datasetFromSettlement, financialProcess, reconcile, runFinancePipeline } from '../../../src/process/finance/index.js';

const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];

/** A settlement file as the seller would upload it: a summary row, then the lines, with the total the file states. */
function file(lines, opts = {}) {
  const total = lines.reduce((n, l) => n + Math.round(Number(l.amount) * 100), 0);
  const summary = { 'settlement-id': 'SET-1', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-14', 'deposit-date': '2026-09-15', 'total-amount': (total / 100).toFixed(2), currency: 'EUR' };
  const rows = lines.map((l) => Object.assign({
    'settlement-id': 'SET-1', currency: 'EUR', 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'fulfillment-id': 'AFN',
    'posted-date': '2026-09-02', 'posted-date-time': '2026-09-02T10:00:00+00:00'
  }, l));
  return [COLS.join('\t'), COLS.map((k) => summary[k] ?? '').join('\t'), ...rows.map((r) => COLS.map((k) => r[k] ?? '').join('\t'))].join('\n') + '\n';
}

const order = (n) => ({ 'order-id': 'SYN-ORDER-' + n, 'order-item-code': 'OIC-' + n, sku: 'SYN-SKU-00' + n });

test('B05 a per-unit charge for more units than the order states is a finding with the units on it', () => {
  const text = file([
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': '2' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10', 'quantity-purchased': '2' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10', 'quantity-purchased': '2' })
  ]);
  const parsed = parseSettlement(text, { fileName: 'units.txt' });
  assert.equal(parsed.ok, true, String(parsed.message));
  const built = datasetFromSettlement(parsed);
  const r = reconcile(built.dataset);
  const found = r.findings.filter((f) => f.code === 'SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER');
  assert.equal(found.length, 1, JSON.stringify(r.findings));
  assert.equal(found[0].subject.orderedUnits, 2);
  assert.equal(found[0].subject.chargedUnits, 4);
  assert.equal(found[0].subject.orderItemCode, 'OIC-1');
  assert.equal(found[0].differenceMinor, 2);
});

test('B06 two charge lines that together charge the units the order states are not a finding', () => {
  const text = file([
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': '2' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10', 'quantity-purchased': '1' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10', 'quantity-purchased': '1' })
  ]);
  const built = datasetFromSettlement(parseSettlement(text, { fileName: 'units.txt' }));
  assert.deepEqual(built.dataset.settlements[0].unitCharges, []);
  assert.equal(reconcile(built.dataset).findings.filter((f) => f.code === 'SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER').length, 0);
});

test('B07 a file whose charge lines state no quantity says the units were not checked instead of guessing', () => {
  const text = file([
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': '2' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10' })
  ]);
  const result = runFinancePipeline({ kind: 'settlement', text: text, origin: 'synthetic', fileName: 'units.txt' });
  assert.equal(result.status, 'ready', JSON.stringify(result.findings));
  assert.equal(result.findings.filter((f) => f.code === 'SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER').length, 0);
  assert.ok(result.notEstablished.some((s) => s.indexOf('states no quantity on its charge lines') !== -1), JSON.stringify(result.notEstablished));
});

test('B08 money the file puts on no order is counted, and it is not a disagreement between the two views', () => {
  const text = file([
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': '1' }),
    { 'transaction-type': 'other-transaction', 'amount-type': 'other-transaction', 'amount-description': 'Miscellaneous adjustment', amount: '-12.00' }
  ]);
  const parsed = parseSettlement(text, { fileName: 'lump.txt' });
  const built = datasetFromSettlement(parsed);
  const log = logFromSettlementText(text, { origin: 'synthetic' });
  const pi = financialProcess({ parsed: parsed, events: log.log.events, settlements: built.settlements, invoices: built.dataset.invoices });
  assert.equal(pi.findings.filter((f) => f.code === 'SETTLEMENT_VIEWS_DISAGREE').length, 0, JSON.stringify(pi.findings));
  assert.equal(pi.settlements[0].orphanMinor, -1200);
  assert.equal(pi.settlements[0].agree, false, 'the raw three-way comparison still says the views are not equal');
});

test('B09 a line that belongs to an order and is mispriced in the event log is still a disagreement', () => {
  const text = file([
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': '1' }),
    Object.assign(order(1), { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.10', 'quantity-purchased': '1' })
  ]);
  const parsed = parseSettlement(text, { fileName: 'mispriced.txt' });
  const built = datasetFromSettlement(parsed);
  const log = logFromSettlementText(text, { origin: 'synthetic' });
  const events = log.log.events.map((e, i) => (i === 0 ? Object.assign({}, e, { amountCents: e.amountCents + 1 }) : e));
  const pi = financialProcess({ parsed: parsed, events: events, settlements: built.settlements, invoices: built.dataset.invoices });
  assert.equal(pi.findings.filter((f) => f.code === 'SETTLEMENT_VIEWS_DISAGREE').length, 1, JSON.stringify(pi.findings));
  assert.equal(pi.settlements[0].orphanMinor, 0);
});

test('B12 a total written with a decimal comma is read, so the lines are checked against it', () => {
  const summary = { 'settlement-id': 'SET-C', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-14', 'deposit-date': '2026-09-15', 'total-amount': '99,99', currency: 'EUR' };
  const line = { 'settlement-id': 'SET-C', currency: 'EUR', 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'fulfillment-id': 'AFN', 'posted-date': '2026-09-02', 'transaction-type': 'Order', 'order-id': 'SYN-ORDER-1', 'order-item-code': 'OIC-1', sku: 'SYN-SKU-001', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10,00', 'quantity-purchased': '1' };
  const text = [COLS.join('\t'), COLS.map((k) => summary[k] === undefined ? '' : summary[k]).join('\t'), COLS.map((k) => line[k] === undefined ? '' : line[k]).join('\t')].join('\n') + '\n';
  const parsed = parseSettlement(text, { fileName: 'comma.txt' });
  assert.equal(parsed.ok, true, String(parsed.message));
  assert.equal(parsed.convention, 'comma');
  const built = datasetFromSettlement(parsed);
  assert.equal(built.settlements[0].totalSource, 'summary row', 'the stated total is read, not replaced by the sum of the lines');
  const found = reconcile(built.dataset).findings.filter((f) => f.code === 'SETTLEMENT_LINES_NOT_TOTAL');
  assert.equal(found.length, 1, JSON.stringify(built.settlements[0]));
  assert.equal(found[0].differenceMinor, 1000 - 9999);
});
