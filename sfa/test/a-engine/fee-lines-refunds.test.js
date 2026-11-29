// A fee line on a Refund or Reversal row is not a fee charge. It is money going back, so it must never enter the
// per-SKU fee series that D1 reads: if it did, a refund would look like a fee step. (X08 survived the extended
// mutations before this test existed.) SYNTHETIC rows, no file parsing involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveFeeLines } from '../../src/engine/derive/fee-lines.js';
import { DEFAULTS } from '../../src/engine/shared.js';

const row = (o) => ({ currency: 'GBP', marketplace: 'Amazon.co.uk', desc: 'FBAPerUnitFulfillmentFee', amountType: 'ItemFees', sku: 'SKU-1', qty: 1, day: '2024-10-01', file: 1, line: 1, ...o });
const c = (all) => ({ p: DEFAULTS, all, files: [1], health: { notes: [], blindSpots: [], dataQuality: [] } });

test('a fee line on a Refund row is not a fee charge and never enters the per-SKU series', () => {
  const order = row({ orderId: '1', orderItemCode: 'i1', type: 'Order', amount: -2.89, t: Date.parse('2024-10-01'), line: 2 });
  const refund = row({ orderId: '2', orderItemCode: 'i2', type: 'Refund', amount: -3.50, t: Date.parse('2024-10-05'), line: 3 });
  const d = deriveFeeLines(c([order, refund]));
  assert.equal(d.fee.length, 1, `only the Order row is a charge, got ${d.fee.map((x) => `${x.orderId}/${x.type}`).join(', ')}`);
  assert.equal(d.fee[0].orderId, '1');
  assert.equal(d.charge(refund), false, 'a Refund row is not a charge');
});

test('a fee line on a Reversal row is not a fee charge either', () => {
  const order = row({ orderId: '1', orderItemCode: 'i1', type: 'Order', amount: -2.89, t: Date.parse('2024-10-01'), line: 2 });
  const rev = row({ orderId: '3', orderItemCode: 'i3', type: 'Reversal', amount: -4.10, t: Date.parse('2024-10-06'), line: 3 });
  const d = deriveFeeLines(c([order, rev]));
  assert.equal(d.fee.length, 1);
  assert.equal(d.charge(rev), false);
});
