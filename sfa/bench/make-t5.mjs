// T5 fixture: one settlement file with N data rows (default 1,000,000), streamed to disk. A fee step on SYN-SKU-007 from 80% of the file.
// node bench/make-t5.mjs --rows 1000000 --out bench/out/t5 [--chunks 1]   (chunks>1 splits into settlements that each stay under the product row/byte limits)
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '../gen/generate.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ROWS = Number(arg('rows', 1000000)); const OUT = arg('out', 'bench/out/t5'); const CH = Number(arg('chunks', 1));
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const NS = 40, STEP_SKU = 'SYN-SKU-007';
const fee = (i) => 300 + 11 * i; const price = (i) => 1500 + 130 * i; // cents
function* orders(seed) { const R = rng(seed); const n = Math.floor(ROWS / 3); for (let k = 0; k < n; k++) { const i = Math.floor(R() * NS); const q = 1 + Math.floor(R() * 3); const day = Math.floor(k / n * 28); const stepped = i === 6 && k >= n * 0.8; yield { k, i, q, day, sku: 'SYN-SKU-' + String(i + 1).padStart(3, '0'), fee: stepped ? fee(i) + 250 : fee(i), stepped }; } }
const dstr = (d) => '2026-02-' + String(d + 1).padStart(2, '0');
const row = (sid, o, atype, desc, amt, pre = 'Order') => { const c = Object.fromEntries(COLS.map((x) => [x, ''])); Object.assign(c, { 'settlement-id': sid, currency: 'EUR', 'transaction-type': pre, 'order-id': 'SYN-T5-' + String(o.k).padStart(8, '0'), 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'amount-type': atype, 'amount-description': desc, amount: (amt / 100).toFixed(2), 'fulfillment-id': 'AFN', 'posted-date': dstr(o.day), 'posted-date-time': dstr(o.day) + 'T09:00:00+00:00', 'order-item-code': 'OIC' + o.k, sku: o.sku, 'quantity-purchased': String(o.q) }); return COLS.map((x) => c[x]).join('\t'); };
const per = (o) => [row('', o, 'ItemPrice', 'Principal', price(o.i) * o.q), row('', o, 'ItemFees', 'Commission', -Math.round(price(o.i) * o.q * 0.15)), row('', o, 'ItemFees', 'FBAPerUnitFulfillmentFee', -o.fee * o.q)];
mkdirSync(OUT, { recursive: true }); let truthCents = 0, stepRows = 0; const chunkOf = (k, n) => Math.min(CH - 1, Math.floor(k / (n / CH)));
const n = Math.floor(ROWS / 3); const totals = new Array(CH).fill(0);
for (const o of orders(5)) { const t = per(o).reduce((a, l) => a + Math.round(parseFloat(l.split('\t')[14]) * 100), 0); totals[chunkOf(o.k, n)] += t; if (o.stepped) { truthCents += 250 * o.q; stepRows++; } }
const streams = [];
for (let c = 0; c < CH; c++) { const s = createWriteStream(join(OUT, `p${c + 1}.tsv`)); const sid = 'SYN-T5-' + c; const sum = Object.fromEntries(COLS.map((x) => [x, ''])); Object.assign(sum, { 'settlement-id': sid, 'settlement-start-date': '2026-02-01', 'settlement-end-date': '2026-02-28', 'deposit-date': '2026-03-01', 'total-amount': (totals[c] / 100).toFixed(2), currency: 'EUR' }); s.write(COLS.join('\t') + '\n' + COLS.map((x) => sum[x]).join('\t') + '\n'); streams.push({ s, sid }); }
for (const o of orders(5)) { const { s, sid } = streams[chunkOf(o.k, n)]; for (const l of per(o)) s.write(l.replace(/^\t/, sid + '\t') + '\n'); }
await Promise.all(streams.map(({ s }) => new Promise((r) => s.end(r))));
writeFileSync(join(OUT, 'truth.json'), JSON.stringify({ rows: n * 3, chunks: CH, issue: { sku: STEP_SKU, class: 'unit_fee_step', money: truthCents / 100, affectedRows: stepRows } }));
console.log(JSON.stringify({ rows: n * 3, chunks: CH, issueMoney: truthCents / 100 }));
