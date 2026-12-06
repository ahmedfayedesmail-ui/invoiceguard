// Time runAudit (string path) vs runAuditStream on N rows whose amount-description is unique per row. Usage: node desc-probe.mjs N
import { SETTLEMENT_COLUMNS as H, runAudit, runAuditStream, chunksFromBytes } from '../../src/index.js';
const n = Number(process.argv[2]); const ix = Object.fromEntries(H.map((c, i) => [c, i])); const rows = [H.join('\t')];
{ const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = process.env.TOT === '1' ? '-' + n + ',00' : '0'; rows.push(c.join('\t')); }
for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = 'FeeKind' + i; c[ix.amount] = process.env.AMT ?? '0,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % Number(process.env.DAYS ?? 1))).padStart(2, '0'); c[ix.sku] = 'S' + (i % Number(process.env.SKUS ?? 20)); c[ix.currency] = 'EUR'; rows.push(c.join('\t')); }
const text = rows.join('\n') + '\n'; const bytes = new TextEncoder().encode(text);
let t = Date.now(); runAudit({ settlements: [text] }, {}); const a = Date.now() - t;
t = Date.now(); await runAuditStream({ settlementSources: [{ name: '', source: chunksFromBytes(bytes, 1 << 20) }] }, {}); const b = Date.now() - t;
console.log(JSON.stringify({ n, stringPathMs: a, streamMs: b }));
