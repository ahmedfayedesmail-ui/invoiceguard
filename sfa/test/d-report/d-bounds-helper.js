// One settlement file with one row per unique SKU and order id, from gen/generate.js (synthetic).
import { generate } from '../../gen/generate.js';

export function uniqueSkuInput(n) {
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
  const lines = g.files[0].split('\n'); const H = lines[0].split('\t'); const ix = (c) => H.indexOf(c);
  const tmpl = lines.slice(1).filter((l) => l.split('\t')[ix('sku')] && /FBAPerUnit/.test(l));
  const out = [lines[0]];
  for (let i = 0; i < n; i++) { const c = tmpl[i % tmpl.length].split('\t'); c[ix('sku')] = 'U' + i; c[ix('order-id')] = '111-' + i; out.push(c.join('\t')); }
  return { text: out.join('\n'), feePreview: g.feePreview, declared: g.declared };
}

/** n SKUs, each with a fee step (a D1 finding each): about 50 cited rows per finding. */
export function manyFindingsInput(n) {
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 20, newFee: 1100 }] });
  const lines = g.files[0].split('\n'); const H = lines[0].split('\t'); const ix = (c) => H.indexOf(c);
  const tmpl = lines.slice(1).filter((l) => l.split('\t')[ix('sku')] === 'SYN-SKU-001' && /FBAPerUnit/.test(l));
  const out = [lines[0]];
  for (let s = 0; s < n; s++) for (let i = 0; i < tmpl.length; i++) {
    const c = tmpl[i].split('\t'); c[ix('sku')] = 'K' + s; c[ix('order-id')] = '111-' + s + '-' + i;
    if (i >= 8 + (s % 20)) c[ix('amount')] = (Number(c[ix('amount')]) * 1.6).toFixed(2);
    out.push(c.join('\t'));
  }
  return { text: out.join('\n'), feePreview: g.feePreview, declared: g.declared };
}
