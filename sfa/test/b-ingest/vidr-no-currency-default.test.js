// A VAT Invoice Data Report row with no currency must keep "no currency". It is never defaulted to euro:
// a default that invents a currency would turn a non-euro marketplace row into a confident wrong figure later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVidr } from '../../src/ingest/vidr.js';

const HEAD = ['order-id', 'shipping-id', 'transaction-id', 'transaction-type', 'marketplace-id', 'is-business-order', 'is-amazon-invoiced', 'invoice-status', 'currency'];
const mk = (cur) => HEAD.join('\t') + '\n' + ['405-1', 'S1', 'S1', 'SHIPMENT', 'AMAZON.SE', 'TRUE', 'FALSE', 'InvoicePending', cur].join('\t') + '\n';

test('VCD-1 a Swedish-marketplace row with an empty currency has currency null, not EUR', () => {
  const [s] = parseVidr(mk(''));
  assert.ok(s, 'the row is read');
  assert.equal(s.currency, null);
});
test('VCD-2 a blank-only currency cell is also null', () => {
  assert.equal(parseVidr(mk('  '))[0].currency, null);
});
test('VCD-3 a stated currency is kept as written (SEK stays SEK)', () => {
  assert.equal(parseVidr(mk('SEK'))[0].currency, 'SEK');
});
test('VCD-4 a file with no currency column at all gives null for every row', () => {
  const t = HEAD.slice(0, -1).join('\t') + '\n405-1\tS1\tS1\tSHIPMENT\tAMAZON.SE\tTRUE\tFALSE\tInvoicePending\n';
  assert.equal(parseVidr(t)[0].currency, null);
});
