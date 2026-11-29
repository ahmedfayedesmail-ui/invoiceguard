// Differential for a report-engine change: builds the export bundle for a set of adversarial inputs and prints one fingerprint per input.
// Run it in two trees (before / after) and diff the output. Usage: node tools/bench/index-differential.mjs   (inputs are generated; synthetic only)
import { createHash } from 'node:crypto';
import { generate } from '../../gen/generate.js'; import { runAudit } from '../../src/index.js'; import * as R from '../../src/report/index.js';
const h = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const faults = (skus) => skus.flatMap((s, i) => [{ kind: 'fee_step', sku: s, day: 20 + (i % 3), newFee: 1100 + i * 10 }]);
const base = (o = {}) => generate({ seed: 41, periodDays: 56, skus: 8, faults: [...faults(['SYN-SKU-001', 'SYN-SKU-002', 'SYN-SKU-003']), { kind: 'referral_step', sku: 'SYN-SKU-004', day: 22, newRate: 0.25 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 25 }, { kind: 'dim_inflate', sku: 'SYN-SKU-006', factor: 2 }], ...o });
const cols = (t) => t.split('\n')[0].split('\t'); const edit = (t, f) => { const L = t.split('\n'); const H = L[0].split('\t'); return L.map((l, i) => (i === 0 || !l ? l : f(l.split('\t'), (n) => H.indexOf(n)).join('\t'))).join('\n'); };
const V = {};
const g0 = base(); V.plain = { s: [g0.files[0]], p: g0.feePreview, d: g0.declared };
V.twoFiles = { s: [g0.files[0], base({ seed: 77 }).files[0]], p: g0.feePreview, d: g0.declared };
V.dupSkuCaseAndSpace = { s: [edit(g0.files[0], (c, ix) => { if (/SKU-00[12]/.test(c[ix('sku')])) { c[ix('sku')] = c[ix('sku')] + ' '; } return c; })], p: g0.feePreview };
V.oddChars = { s: [edit(g0.files[0], (c, ix) => { const m = { 'SYN-SKU-001': 'S\u00e9-\u00fc"\'\\', 'SYN-SKU-002': '__proto__', 'SYN-SKU-003': 'constructor', 'SYN-SKU-004': '\ud83d\ude00 emoji', 'SYN-SKU-005': ' lead', 'SYN-SKU-006': 'a,b;c|d' }; if (m[c[ix('sku')]]) c[ix('sku')] = m[c[ix('sku')]]; return c; })], p: g0.feePreview };
V.noOrderId = { s: [edit(g0.files[0], (c, ix) => { if (Number(c[ix('order-id')].split('-').pop()) % 3 === 0) c[ix('order-id')] = ''; return c; })], p: g0.feePreview };
V.noOrderIdOrItem = { s: [edit(g0.files[0], (c, ix) => { c[ix('order-id')] = ''; c[ix('order-item-code')] = ''; return c; })], p: g0.feePreview };
V.emptySku = { s: [edit(g0.files[0], (c, ix) => { if (c[ix('sku')] === 'SYN-SKU-001' || c[ix('sku')] === 'SYN-SKU-004') c[ix('sku')] = ''; return c; })], p: g0.feePreview };
V.emptySkuInPreview = { s: [g0.files[0]], p: g0.feePreview.split('\n').map((l, i) => (i && i % 2 ? l.replace(/^[^\t]*/, '') : l)).join('\n') };
V.shortLines = { s: [g0.files[0].split('\n').map((l, i) => (i > 5 && i % 7 === 0 ? l.split('\t').slice(0, 3).join('\t') : l)).join('\n') + '\n\n\n'], p: g0.feePreview + '\n\n' };
V.nulInOrderId = { s: [edit(g0.files[0], (c, ix) => { if (c[ix('order-id')]) { const o = c[ix('order-id')]; c[ix('order-id')] = Number(o.split('-').pop()) % 2 ? o.slice(0, 4) + '\u0000' + o.slice(4) : o; } return c; })], p: g0.feePreview };
V.qtyOnlyOnItemRows = (() => { const g = base({ feeRowQty: false }); return { s: [g.files[0]], p: g.feePreview }; })();
V.sameSkuTwoFiles = { s: [g0.files[0], g0.files[0]], p: g0.feePreview };
V.crlf = { s: [g0.files[0].replace(/\n/g, '\r\n')], p: g0.feePreview };
const out = {};
for (const [name, v] of Object.entries(V)) {
  try {
    const input = { settlements: v.s, feePreview: v.p, declared: v.d }; const r = runAudit(input);
    const entries = v.s.map((text, i) => ({ source: 'settlement', fileName: 'n' + i, text })); if (v.p) entries.push({ source: 'fee_preview', fileName: 'p0', text: v.p });
    const b = await R.buildBundle(r, { book: new R.SourceBook(entries), generatedAt: '2026-11-29T05:00:00.000Z' });
    const files = Object.fromEntries(b.files.map((f) => [f.name, h(f.bytes)]));
    out[name] = { findings: r.findings.length, rules: [...new Set(r.findings.map((f) => f.rule))].sort().join(','), files: b.files.length, overall: h(JSON.stringify(Object.entries(files).sort())) };
  } catch (e) { out[name] = { threw: String(e.message).slice(0, 100) }; }
}
console.log(JSON.stringify(out, null, 1));
