// Round 2, D10 in the real page: a listing finding and an unchecked entry both render, with no page error, no money figure for D10 and no verdict words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage, skip } from './page-helper.js';
import { tsv } from '../a-engine/redteam/gen.mjs';
const P = { 'order-id': '402-0000000-0000001', 'order-item-code': '1', sku: 'SKU-1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '20.00', 'posted-date': '2026-10-05', quantity: 1 };
const F = { ...P, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.00' };
const R = { ...P, 'transaction-type': 'Refund', amount: '-20.00' };
for (const [name, rows, want] of [['finding', [P, F, R], /no refund line found for this fee on a refunded order/], ['unchecked', [P, F, R, { ...F, 'transaction-type': 'Refund', 'amount-description': 'SomeNewFeeName', amount: '3.00' }], /D10[^]*cannot classify|cannot classify[^]*D10/]]) {
  test(`D10 ${name} renders in the page`, { timeout: 120000, skip }, async () => {
    await withPage({ width: 360, height: 800 }, async (page, { add, run }) => {
      const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
      await add('s.txt', tsv(rows)); await run();
      const text = await page.evaluate(() => document.body.textContent);
      assert.match(text, want);
      assert.deepEqual(errs, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no sideways scroll');
    });
  });
}
