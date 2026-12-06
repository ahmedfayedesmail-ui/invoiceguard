// Not a chunked-reader bug: the shared engine (string path and stream path alike) gets super-linear when fee descriptions are unique per row and rows span many days.
// Measured at b53bc85 (C1, 1 CPU): 4,000 rows, 20 SKUs, 28 days, every row its own amount-description: string path 7.9 s, stream path 8.3 s; the same 4,000 rows on 1 day: 0.17 s. 8,000 rows, 50 SKUs, 28 days: 5.1 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLEMENT_COLUMNS as H, runAudit } from '../../src/index.js';
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
function file(n, days, skus) { const rows = [H.join('\t')]; { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = '-' + n + ',00'; rows.push(c.join('\t')); }
  for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = 'FeeKind' + i; c[ix.amount] = '-1,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % days)).padStart(2, '0'); c[ix.sku] = 'S' + (i % skus); c[ix.currency] = 'EUR'; rows.push(c.join('\t')); }
  return rows.join('\n') + '\n'; }
test('engine time is bounded when every row has its own fee description over 28 days (4,000 rows must take under 3 s)', () => {
  const t = file(4000, 28, 20); const s = Date.now(); runAudit({ settlements: [t] }, {}); const ms = Date.now() - s;
  assert.ok(ms < 3000, '4,000 rows took ' + ms + ' ms');
});
