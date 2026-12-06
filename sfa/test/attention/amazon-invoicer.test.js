// Red-first for wave 5 (SP-040 class, detect-not-correct): Amazon-invoicer watch.
// The VIDR marks some shipments is-amazon-invoiced=TRUE: the invoice is Amazon's to issue. Today every layer
// skips those rows ("Amazon creates this invoice"), so when Amazon fails, nobody says anything. This module
// watches exactly those rows and speaks only from Amazon's own report: a rejection Amazon states, or a wait
// that persists across two imported reports. It never calls anything a seller error, never carries an amount,
// and never claims a deadline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchFromVidr, watchFromVidrs, AI_SCHEMA, CANNOT_TELL_ADDRESS } from '../../src/office/amazon-invoicer.js';

const HEAD = 'order-id\torder-item-id\tshipping-id\tfulfilled-by\torder-date\tmarketplace-id\trecipient-name\tbuyer-name\tship-country\tshipment-date\tbilling-name\tbill-address-1\tbill-city\tbill-postal-code\tbill-country\tsku\tproduct-name\tquantity-purchased\tcurrency\titem-vat-incl-amount\titem-vat-amount\titem-vat-excl-amount\titem-vat-rate\ttransaction-id\ttransaction-type\tis-amazon-invoiced\tinvoice-status\tinvoice-status-description\tis-business-order\tseller-vat-number\tbuyer-vat-number\tbuyer-company-name\tbuyer-tax-registration-type';
const row = (o) => {
  const c = Object.fromEntries(HEAD.split('\t').map((h) => [h, '']));
  Object.assign(c, { 'fulfilled-by': 'MFN', 'marketplace-id': 'ES', currency: 'EUR', 'transaction-type': 'SHIPMENT', 'is-business-order': 'TRUE', 'seller-vat-number': 'ESB11111119', 'quantity-purchased': '1' }, o);
  return HEAD.split('\t').map((h) => c[h]).join('\t');
};
const vidr = (...rows) => [HEAD, ...rows].join('\n') + '\n';

test('AI-1 an Amazon-invoiced business shipment Amazon itself reports as rejected is one exception, phrased about Amazon', () => {
  const w = watchFromVidr(vidr(row({ 'order-id': '405-1', 'shipping-id': 'S1', 'transaction-id': 'S1', 'shipment-date': '2026-11-24T08:00:00Z', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceRejected', 'invoice-status-description': 'Buyer VAT number is missing' })));
  assert.equal(w.schema, AI_SCHEMA);
  assert.equal(w.rejected.length, 1);
  const it = w.rejected[0];
  assert.equal(it.key, 'SHIPMENT:S1');
  assert.match(it.text, /Amazon/);
  assert.match(it.text, /Buyer VAT number is missing/); // Amazon's own reason, quoted, never paraphrased into a verdict
  assert.doesNotMatch(it.text.toLowerCase(), /you (must|should|need)|your (error|mistake|fault)/); // never instructs, never blames
  assert.match(it.text, /not about your books/); // the disclaimer is stated, not implied
  assert.equal(it.amount, null); // never money
});

test('AI-2 a first pending wait is not an exception; the same wait in a later import is', () => {
  const text = vidr(row({ 'order-id': '405-2', 'shipping-id': 'S2', 'transaction-id': 'S2', 'shipment-date': '2026-11-24T08:00:00Z', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoicePending' }));
  const first = watchFromVidr(text);
  assert.equal(first.stillPending.length, 0);
  assert.deepEqual(first.pendingKeys, ['SHIPMENT:S2']);
  const second = watchFromVidr(text, { priorPeriods: [{ label: '2026-11', pendingKeys: first.pendingKeys }] });
  assert.equal(second.stillPending.length, 1);
  assert.match(second.stillPending[0].text, /2026-11/); // names the earlier period it already waited in
  assert.doesNotMatch(second.stillPending[0].text, /overdue|late|deadline|urgent/i); // no urgency fields, ever
});

test('AI-3 an uploaded invoice and a non-business shipment raise nothing', () => {
  const w = watchFromVidr(vidr(
    row({ 'order-id': '405-3', 'shipping-id': 'S3', 'transaction-id': 'S3', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceUploaded' }),
    row({ 'order-id': '405-4', 'shipping-id': 'S4', 'transaction-id': 'S4', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceRejected', 'invoice-status-description': 'x', 'is-business-order': 'FALSE' }),
  ));
  assert.equal(w.rejected.length, 0);
  assert.equal(w.stillPending.length, 0);
  assert.deepEqual(w.pendingKeys, []);
});

test('AI-4 seller-invoiced rows are out of scope for this watch (the repair path owns them)', () => {
  const w = watchFromVidr(vidr(row({ 'order-id': '405-5', 'shipping-id': 'S5', 'transaction-id': 'S5', 'is-amazon-invoiced': 'FALSE', 'invoice-status': 'InvoicePending' })));
  assert.equal(w.rejected.length, 0);
  assert.deepEqual(w.pendingKeys, []);
});

test('AI-5 an unrecognised status is counted as not checked, never guessed', () => {
  const w = watchFromVidr(vidr(row({ 'order-id': '405-6', 'shipping-id': 'S6', 'transaction-id': 'S6', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'SomeFutureStatus' })));
  assert.equal(w.notChecked, 1);
  assert.equal(w.rejected.length, 0);
  assert.deepEqual(w.pendingKeys, []);
});

test('AI-6 the address blind spot is stated openly (SP-040): printed content of Amazon invoices is not in this report', () => {
  assert.match(CANNOT_TELL_ADDRESS, /address/i);
  assert.match(CANNOT_TELL_ADDRESS, /not (in|checked)/i);
});

test('AI-7 long reports are capped and the cap is stated', () => {
  const rows = [];
  for (let i = 0; i < 250; i++) rows.push(row({ 'order-id': '405-7-' + i, 'shipping-id': 'T' + i, 'transaction-id': 'T' + i, 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceRejected', 'invoice-status-description': 'd' }));
  const w = watchFromVidr(vidr(...rows));
  assert.equal(w.rejected.length, 200);
  assert.equal(w.rejectedTotal, 250);
});

test('AI-8 the same shipment in two files of one import is one item, rejection wins', () => {
  const pendingFile = vidr(row({ 'order-id': '405-8', 'shipping-id': 'S8', 'transaction-id': 'S8', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoicePending' }));
  const rejectedFile = vidr(row({ 'order-id': '405-8', 'shipping-id': 'S8', 'transaction-id': 'S8', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceRejected', 'invoice-status-description': 'd' }));
  const w = watchFromVidrs([pendingFile, rejectedFile], { priorPeriods: [{ label: '2026-10', pendingKeys: ['SHIPMENT:S8'] }] });
  assert.equal(w.rejected.length + w.stillPending.length, 1);
  assert.equal(w.rejected.length, 1);
});
