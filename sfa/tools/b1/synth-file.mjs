// Writes a SYNTHETIC settlement file of about N data rows to disk in pieces (never holds the file). Deterministic (profile, seed). Same row model as tools/bench/synth.js.
// Usage: node tools/b1/synth-file.mjs <rows> <profile> <seed> <outfile>
import { openSync, writeSync, closeSync } from 'node:fs';
import { PROFILES } from '../bench/synth.js';
import { SETTLEMENT_COLUMNS } from '../../src/parse.js';
const [rowsTarget, profile = 'mixed', seed = '1', out] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4] ?? 1), process.argv[5]];
const P = PROFILES[profile]; if (!P) throw new Error('profile');
const cols = [...SETTLEMENT_COLUMNS]; const ix = Object.fromEntries(cols.map((c, i) => [c, i]));
const skus = []; for (let i = 0; i < P.skus; i++) skus.push(('SYN' + i + '-').padEnd(P.skuLen, 'X').slice(0, Math.max(P.skuLen, 4)));
function* rowsGen(emit) {
  let a = seed >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let n = 0, order = 0;
  while (n < rowsTarget) {
    let si = P.uniqueSku ? order + 1 : Math.floor(rnd() * skus.length), s = P.uniqueSku ? ('SYN' + si + '-').padEnd(P.skuLen, 'X') : skus[si]; order++; // uniqueSku: every order has its own SKU (worst case for per-SKU state)
    const day = 1 + (n % 27); const dt = `2026-09-${String(day).padStart(2, '0')}T10:00:00+00:00`;
    const mk = 'Amazon.' + (P.marketplaces > 1 ? 'm' + Math.floor(rnd() * P.marketplaces) : 'es');
    const price = 1500 + Math.floor(rnd() * 3000); let fee = P.constantFee ? 400 : 300 + Math.floor(rnd() * 200);
    if (P.ownStep) { fee = 300 + (si % 5) * 20; if (day >= 6 + (si * 13) % 18) fee = Math.round(fee * (1 + (10 + (si * 7) % 50) / 100)); }
    if (P.stepDay) { fee = 300 + (si % 5) * 20; if (day >= P.stepDay) fee = Math.round(fee * (1 + P.stepPct / 100)); }
    for (const [type, d, cents] of [['ItemPrice', 'Principal', price], ['ItemFees', 'FBAPerUnitFulfillmentFee', -fee], ['ItemFees', 'Commission', -Math.round(price * 0.15)]]) {
      if (P.perRow) { order++; s = ('SYN' + order + '-').padEnd(P.skuLen, 'X'); } // perRow: every line its own order and SKU
      emit(cents, () => { const c = new Array(cols.length).fill(''); c[ix['settlement-id']] = '9000000001'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '999-' + order; c[ix['marketplace-name']] = mk; c[ix['amount-type']] = type; c[ix['amount-description']] = d; c[ix['amount']] = (cents / 100).toFixed(2); c[ix['posted-date']] = dt.slice(0, 10); c[ix['posted-date-time']] = dt; c[ix['order-item-code']] = String(order); c[ix['sku']] = s; c[ix['quantity-purchased']] = '1'; if (P.tail) c[ix['merchant-order-id']] = ('T' + order + '-').padEnd(P.tail, 'q'); c[ix['currency']] = 'EUR'; return c.join('\t'); });
      n++;
    }
  }
}
let total = 0; for (const _ of rowsGen((c) => { total += c; })) { /* dry run for the summary total */ }
const fd = openSync(out, 'w'); let buf = []; let size = 0; const flush = () => { if (buf.length) { writeSync(fd, buf.join('\n') + '\n'); buf = []; size = 0; } };
const push = (l) => { buf.push(l); size += l.length; if (size > 4e6) flush(); };
push(cols.join('\t')); const sum = new Array(cols.length).fill(''); sum[ix['settlement-id']] = '9000000001'; sum[ix['currency']] = 'EUR'; sum[ix['total-amount']] = (total / 100).toFixed(2); push(sum.join('\t'));
for (const _ of rowsGen((c, mk) => { push(mk()); })) { /* emits */ }
flush(); closeSync(fd); console.log(JSON.stringify({ out, rows: rowsTarget, total }));
