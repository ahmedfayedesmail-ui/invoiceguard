// W2d: sha256 of the full cap-refusal object (every returned field) for several synthetic inputs, string and stream path.
import { createHash } from 'node:crypto';
import { SETTLEMENT_COLUMNS as H, runAudit, runAuditStream } from '../../src/index.js';
import { chunksFromString } from '../../src/ingest/stream-source.js';
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
function file(n, { cur = () => 'EUR', skus = 20, type = 'ItemFees' } = {}) { const rows = [H.join('\t')]; { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = '-' + n + ',00'; rows.push(c.join('\t')); }
  for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = type; c[ix['amount-description']] = 'FeeKind' + i; c[ix.amount] = '-1,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % 28)).padStart(2, '0'); c[ix.sku] = 'S' + (i % skus); c[ix.currency] = cur(i); rows.push(c.join('\t')); }
  return rows.join('\n') + '\n'; }
const cases = { base: file(2001), multicur: file(2001, { cur: (i) => (i % 2 ? 'EUR' : 'GBP') }), nosku: file(2001, { skus: 1e9 }), other: file(2500, { type: 'Other' }), over_many: file(6000) };
const out = {};
for (const [k, t] of Object.entries(cases)) {
  const a = runAudit({ settlements: [t] }, {}); const b = await runAuditStream({ settlementSources: [{ name: 'a', source: chunksFromString(t) }] }, {});
  for (const [p, r] of [['string', a], ['stream', b]]) out[k + ':' + p] = { error: r.error, h: createHash('sha256').update(JSON.stringify(r)).digest('hex').slice(0, 16), notes: r.health?.notes?.length, dq: r.health?.dataQuality?.length };
}
console.log(JSON.stringify(out, null, 1));
