import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVidr, vidrChannelStats } from '../../src/ingest/vidr.js';
const H = ['order-id', 'shipping-id', 'transaction-id', 'transaction-type', 'quantity-purchased', 'recommended-invoice-format', 'buyer-e-invoice-account-id'];
const t = (h, ...rows) => [h.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n') + '\n';
test('vidr: new columns are read raw, empty string stays empty string', () => {
  const s = parseVidr(t(H, ['O1', 'S1', 'T1', 'SHIPMENT', '1', 'PDF', ''], ['O2', 'S2', 'T2', 'SHIPMENT', '1', 'XML', 'IT123']));
  assert.equal(s[0].recommendedInvoiceFormat, 'PDF'); assert.equal(s[0].buyerEInvoiceAccountId, ''); assert.equal(s[1].recommendedInvoiceFormat, 'XML'); assert.equal(s[1].buyerEInvoiceAccountId, 'IT123');
});
test('vidr: absent columns are null, not empty string', () => {
  const s = parseVidr(t(H.slice(0, 5), ['O1', 'S1', 'T1', 'SHIPMENT', '1']));
  assert.equal(s[0].recommendedInvoiceFormat, null); assert.equal(s[0].buyerEInvoiceAccountId, null);
});
test('vidr: channel stats count distinct observed values and name the column', () => {
  const st = vidrChannelStats(t(H, ['O1', 'S1', 'T1', 'SHIPMENT', '1', 'PDF', ''], ['O2', 'S2', 'T2', 'SHIPMENT', '1', 'PDF', ''], ['O3', 'S3', 'T3', 'SHIPMENT', '1', 'XML', 'IT1']));
  assert.deepEqual(st['recommended-invoice-format'], { column: 'recommended-invoice-format', rows: 3, values: { PDF: 2, XML: 1 } });
  assert.deepEqual(st['buyer-e-invoice-account-id'].values, { '': 2, IT1: 1 });
  const none = vidrChannelStats(t(H.slice(0, 5), ['O1', 'S1', 'T1', 'SHIPMENT', '1']));
  assert.equal(none['recommended-invoice-format'].column, null); assert.deepEqual(none['recommended-invoice-format'].values, {});
});
