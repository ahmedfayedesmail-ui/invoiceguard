// Wave 5 inbox wiring (red-first): the Amazon-invoicer watch stored on a period snapshot becomes inbox items,
// one per shipment, needs_review, never money, phrased about Amazon's document. VIDR-less periods are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, newWs } from '../b2-workspace/fixtures.js';
import { worldFromWorkspace } from '../../web/office/attention-workspace.js';

const HEAD = 'order-id\tshipping-id\tshipment-date\tmarketplace-id\tcurrency\tsku\tproduct-name\tquantity-purchased\titem-vat-incl-amount\titem-vat-amount\ttransaction-id\ttransaction-type\tis-amazon-invoiced\tinvoice-status\tinvoice-status-description\tis-business-order\tseller-vat-number';
const row = (o) => {
  const c = Object.fromEntries(HEAD.split('\t').map((h) => [h, '']));
  Object.assign(c, { 'marketplace-id': 'ES', currency: 'EUR', 'quantity-purchased': '1', 'transaction-type': 'SHIPMENT', 'is-business-order': 'TRUE', 'seller-vat-number': 'ESB11111119' }, o);
  return HEAD.split('\t').map((h) => c[h]).join('\t');
};
const vidr = (...rows) => [HEAD, ...rows].join('\n') + '\n';

const store = async (ws, label, seed, who, extraSources = []) => {
  const a = audit(seed);
  const c = ws.list().find((r) => r.label === who)?.id ?? ws.addClient(who);
  const r = await ws.addPeriod(c, { label, report: a.report, sources: [...a.sources, ...extraSources] });
  return { c, r };
};

test('AII-1 a rejected Amazon-issued invoice is one needs_review inbox item with no amount, stored on the snapshot', async () => {
  const ws = newWs();
  const v = vidr(row({ 'order-id': '405-1', 'shipping-id': 'S1', 'transaction-id': 'S1', 'shipment-date': '2026-11-24T08:00:00Z', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceRejected', 'invoice-status-description': 'Buyer VAT number is missing' }));
  const { c, r } = await store(ws, '2026-11', 3, 'Acme', [{ source: 'vidr', text: v }]);
  const p = await ws.period(c, r.periodId);
  assert.equal(p.snapshot.amazonInvoicer.schema, 'sfa-amazon-invoicer.v1');
  assert.equal(p.snapshot.amazonInvoicer.rejectedTotal, 1);
  const w = await worldFromWorkspace((await ws.save()).bytes);
  const items = w.items.filter((i) => i.source === 'amazon_invoicer');
  assert.equal(items.length, 1);
  assert.equal(items[0].evidence, 'needs_review');
  assert.equal(items[0].amount, null);
  assert.match(items[0].title, /Amazon/);
  assert.match(items[0].title, /Buyer VAT number is missing/);
  assert.equal(items[0].clientLabel, 'Acme');
  assert.equal(items[0].periodLabel, '2026-11');
});

test('AII-2 a wait that persists into the next period raises one item in the later period only', async () => {
  const ws = newWs();
  const v = vidr(row({ 'order-id': '405-2', 'shipping-id': 'S2', 'transaction-id': 'S2', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoicePending' }));
  await store(ws, '2026-10', 3, 'Bolt', [{ source: 'vidr', text: v }]);
  const w1 = await worldFromWorkspace((await ws.save()).bytes);
  assert.equal(w1.items.filter((i) => i.source === 'amazon_invoicer').length, 0, 'the first wait is not an exception');
  // a fresh download for the next period: the same shipment still waits, plus an unrelated issued row so the bytes differ
  const v2 = vidr(
    row({ 'order-id': '405-2', 'shipping-id': 'S2', 'transaction-id': 'S2', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoicePending' }),
    row({ 'order-id': '405-9', 'shipping-id': 'S9', 'transaction-id': 'S9', 'is-amazon-invoiced': 'TRUE', 'invoice-status': 'InvoiceUploaded' }));
  await store(ws, '2026-11', 5, 'Bolt', [{ source: 'vidr', text: v2 }]);
  const w2 = await worldFromWorkspace((await ws.save()).bytes);
  const items = w2.items.filter((i) => i.source === 'amazon_invoicer');
  assert.equal(items.length, 1);
  assert.equal(items[0].periodLabel, '2026-11');
  assert.match(items[0].title, /2026-10/);
  assert.doesNotMatch(items[0].title, /overdue|deadline|urgent/i);
});

test('AII-3 a period without a VIDR source has no watch section and no items', async () => {
  const ws = newWs();
  const { c, r } = await store(ws, '2026-10', 3, 'Cato');
  const p = await ws.period(c, r.periodId);
  assert.ok(typeof p.snapshot === 'object' && p.snapshot !== null, 'shape: p.snapshot is a real object, so a missing key is a missing key'); assert.equal(p.snapshot.amazonInvoicer, undefined);
  const w = await worldFromWorkspace((await ws.save()).bytes);
  assert.equal(w.items.filter((i) => i.source === 'amazon_invoicer').length, 0);
});
