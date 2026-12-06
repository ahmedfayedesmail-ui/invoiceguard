// An unassigned currency must refuse at the entrance, never default to two decimals.
//
// exponentOf defaults a code it does not know to 2. That is right for a formatter and wrong at a boundary: a file that says
// "ZZZ" would have its amounts read at a scale nobody declared, and 1.234 would be quietly rounded to 1.23. The ingest
// readers are the place a currency enters from outside, so the refusal belongs there. This test fails on the behaviour
// before that change: ZZZ was kept as a currency and the row was read at the default exponent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/ingest/index.js';
import { exponentOf, exponentOrNull } from '../../src/contracts/currency.js';

const H = ['settlement-id', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'sku'];
const mk = (rows) => [H.join('\t'), ...rows.map((o) => H.map((h) => o[h] ?? '').join('\t'))].join('\n') + '\n';
const row = (o) => ({ 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '1.00', sku: 'A', ...o });

test('an unassigned currency code is refused at ingest, and the rest of the file is still read', () => {
  const r = parseSettlement(mk([row({ currency: 'ZZZ' }), row({ currency: 'EUR', 'order-id': '2' })]));
  assert.equal(r.ok, true);
  const unknown = r.rows.find((x) => x.orderId === '1');
  assert.equal(unknown.currency, null, 'ZZZ was kept as a currency, so exponentOf would default it to two decimals');
  assert.equal(r.stats.badCurrencyRows, 1);
  assert.equal(r.rows.find((x) => x.orderId === '2').currency, 'EUR', 'a valid code in the same file must still be read');
});

test('the default is what the entrance is protecting against', () => {
  assert.equal(exponentOf('ZZZ'), 2, 'exponentOf still defaults, which is why the boundary asks the strict question');
  assert.equal(exponentOrNull('ZZZ'), null);
  assert.equal(exponentOrNull('EUR'), 2);
});

test('the settlement summary row is refused the same way, not only the detail rows', () => {
  // A summary row carries no amount line; it is the row the file total comes from, so an unassigned code there matters twice.
  const r = parseSettlement(mk([row({ currency: 'ZZZ', 'total-amount': '10.00', 'settlement-start-date': '2026-11-01', 'settlement-end-date': '2026-11-30' })]));
  assert.equal(r.ok, true);
  assert.equal(r.stats.badCurrencyRows, 1);
  assert.ok(r.rows.every((x) => x.currency === null), 'an unassigned code must not reach a row as a currency');
});
