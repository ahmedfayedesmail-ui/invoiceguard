// Cap-position measurement (W2d). Usage: node tools/bench/cap-position.mjs <rows> <string|stream> <audit|auditstream>
// Prints one JSON line: ms, peak RSS (MB), refusal error. Synthetic rows, all with a unique unrecognised description.
import { SETTLEMENT_COLUMNS as H, runAudit, runAuditStream } from '../../src/index.js';
import { chunksFromString } from '../../src/ingest/stream-source.js';
const [n, path, fn] = [Number(process.argv[2] ?? 250000), process.argv[3] ?? 'string', process.argv[4] ?? 'audit'];
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
const rows = [H.join('\t')]; { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = '-' + n + ',00'; rows.push(c.join('\t')); }
for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = 'FeeKind' + i; c[ix.amount] = '-1,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % 28)).padStart(2, '0'); c[ix.sku] = 'S' + (i % 20); c[ix.currency] = 'EUR'; rows.push(c.join('\t')); }
const text = rows.join('\n') + '\n';
const t = performance.now();
const r = fn === 'audit' && path === 'string' ? runAudit({ settlements: [text] }, { maxRows: 5e6 }) : await runAuditStream({ settlementSources: [{ name: 'a', source: chunksFromString(text) }] }, { maxRows: 5e6 });
console.log(JSON.stringify({ rows: n, path, fn, ms: Math.round(performance.now() - t), peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024), ok: r.ok, error: r.error ?? null }));
