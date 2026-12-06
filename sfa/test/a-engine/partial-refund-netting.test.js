// Partial refunds and D1 step money (held-out set finding, oracle tree 30a17e04: product netted ALL units of a
// refunded fee line instead of the REFUNDED units, showing smaller money than correct). Convention, from the
// truth the oracle used: fee-step money is net of refunds - a refunded unit was charged and paid back, so its
// excess is removed; the units the seller kept still carry their excess. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep, order } from './redteam/gen.mjs';

const d1 = (r) => r.findings.filter((f) => f.rule === 'D1');

/** Refund rows (same order-id / item as the charge from order(i,...)): qty units returned, full per-unit fee credited back. */
const refundOf = (i, day, sku, feePerUnit, qty) => {
  const oid = '402-' + String(1000000 + i) + '-1234567'; const d = `2026-10-${String(day).padStart(2, '0')}`;
  const b = { 'order-id': oid, 'order-item-code': String(i), sku, 'quantity-purchased': qty, 'posted-date': d, 'posted-date-time': d + 'T11:00:00+00:00', 'transaction-type': 'Refund' };
  return [
    { ...b, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: (20 * qty).toFixed(2) },
    { ...b, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: (feePerUnit * qty).toFixed(2) },
  ];
};

// Base 3.00 x 6 orders (qty 1), step to 3.50/unit on 4 orders of qty 2 (fee line 7.00): gross excess 8 x 0.50 = 4.00.
const base = [...run(rep(3, 6), 'PR1', 0, 1), ...run(rep(7, 4), 'PR1', 6, 7, 2)];

test('partial refund (1 of 2 units): only the refunded unit leaves the excess - 3.50, not 3.00', () => {
  const r = runAudit({ settlements: [tsv([...base, ...refundOf(6, 12, 'PR1', 3.5, 1)])] });
  const f = d1(r)[0];
  assert.equal(f.grossMoney, 4, 'gross excess before refunds is 8 x 0.50');
  assert.equal(f.money, 3.5, `one unit refunded removes 0.50, got ${f.money}`);
  assert.equal(f.reversalNetted, 0.5, 'only the refunded unit excess (0.50) was netted, not the whole 3.50 credit');
  assert.equal(f.reversalAmount, 3.5, 'the credit itself is still reported in full');
});

test('full refund of a 2-unit order: both units leave the excess - 3.00 (agrees with the old rule)', () => {
  const r = runAudit({ settlements: [tsv([...base, ...refundOf(6, 12, 'PR1', 3.5, 2)])] });
  assert.equal(d1(r)[0].money, 3);
});

test('refund of a base-fee order (no step on it): nothing is netted - 4.00', () => {
  const r = runAudit({ settlements: [tsv([...base, ...refundOf(2, 12, 'PR1', 3.0, 1)])] });
  assert.equal(d1(r)[0].money, 4);
});

test('two partial refunds on two stepped orders: 4.00 - 2 x 0.50 = 3.00', () => {
  const r = runAudit({ settlements: [tsv([...base, ...refundOf(6, 12, 'PR1', 3.5, 1), ...refundOf(7, 13, 'PR1', 3.5, 1)])] });
  assert.equal(d1(r)[0].money, 3);
});

test('a credit WITHOUT quantity anywhere (goodwill-style) still nets by amount, capped at the line excess', () => {
  const L = [...run(rep(3, 6), 'PR2', 0, 1), ...run(rep(3.5, 8), 'PR2', 6, 7)]; // excess 8 x 0.50 = 4.00
  const cr = order(10, 11, 'PR2', -0.5, 1)
    .filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee')
    .map((x) => ({ ...x, 'transaction-type': 'Refund', 'quantity-purchased': '' })); // no qty on the credit, no Principal sibling
  const f = d1(runAudit({ settlements: [tsv([...L, ...cr])] }))[0];
  assert.equal(f.money, 3.5, 'amount netting still applies when no refunded quantity is knowable');
});
