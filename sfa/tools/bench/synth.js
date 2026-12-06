// Synthetic settlement-file generator for performance work. SYNTHETIC data only. Deterministic.
// Produces a valid Flat File V2 text whose rows add up to its own summary total, so the audit runs its full path.
import { SETTLEMENT_COLUMNS } from '../../src/parse.js'; // not on the facade: see REQUESTS R10

export const PROFILES = {
  mixed:       { skus: 60,  marketplaces: 3,  wide: 0,   skuLen: 12 },
  uniqueSku:   { skus: 1, marketplaces: 1, wide: 0, skuLen: 12, uniqueSku: true },
  uniqueSkuWide: { skus: 1, marketplaces: 1, wide: 0, skuLen: 42, uniqueSku: true, tail: 30 },
  uniqueRow:   { skus: 1, marketplaces: 1, wide: 0, skuLen: 12, uniqueSku: true, perRow: true },
  uniqueRowWide: { skus: 1, marketplaces: 1, wide: 0, skuLen: 42, uniqueSku: true, perRow: true, tail: 30 },
  oneSku:      { skus: 1,   marketplaces: 1,  wide: 0,   skuLen: 12 },
  oneSeries:   { skus: 1,   marketplaces: 1,  wide: 0,   skuLen: 12, constantFee: true },
  manyMkts:    { skus: 40,  marketplaces: 400, wide: 0,  skuLen: 12 },
  wideCols:    { skus: 40,  marketplaces: 3,  wide: 400, skuLen: 12 },
  longSkus:    { skus: 40,  marketplaces: 3,  wide: 0,   skuLen: 400 },
  manySkus:    { skus: 20000, marketplaces: 3, wide: 0,  skuLen: 12 },
  // account-wide fee change: every SKU has its own constant fee, all go up 10% from day 14 (the case D2 / deriveGlobals exists for). skus scales with rows via skusPerRows.
  globalStep:  { skus: 2000, marketplaces: 1, wide: 0,  skuLen: 12, constantFee: true, stepDay: 14, stepPct: 10 },
  globalStep6k:{ skus: 6000, marketplaces: 1, wide: 0,  skuLen: 12, constantFee: true, stepDay: 14, stepPct: 10 },
  // findings-heavy: every SKU has its own constant fee and its own step day and size (10 to 59 %), so there is no account-wide change and each SKU yields its own finding (D1)
  manyFindings: { skus: 4000, marketplaces: 1, wide: 0, skuLen: 12, constantFee: true, ownStep: true },
  globalStep20k:{ skus: 20000, marketplaces: 1, wide: 0, skuLen: 12, constantFee: true, stepDay: 14, stepPct: 10 },
};

/** rowsTarget is the approximate number of data lines. Returns the file text. */
export function synth(rowsTarget, profile = 'mixed', seed = 1) {
  const P = PROFILES[profile]; if (!P) throw new Error('unknown profile ' + profile);
  let a = seed >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cols = [...SETTLEMENT_COLUMNS]; for (let i = 0; i < P.wide; i++) cols.push('extra-col-' + i);
  const ix = Object.fromEntries(cols.map((c, i) => [c, i]));
  const blank = () => new Array(cols.length).fill('');
  const skus = []; for (let i = 0; i < P.skus; i++) skus.push(('SYN' + i + '-').padEnd(P.skuLen, 'X').slice(0, Math.max(P.skuLen, 4)));
  const out = [cols.join('\t')]; let total = 0;
  const sum = blank(); sum[ix['settlement-id']] = '9000000001'; sum[ix['currency']] = 'EUR'; out.push(null);
  let n = 0, order = 0;
  while (n < rowsTarget) {
    let si = P.uniqueSku ? order + 1 : Math.floor(rnd() * skus.length), s = P.uniqueSku ? ('SYN' + si + '-').padEnd(P.skuLen, 'X') : skus[si]; order++; // uniqueSku: every order has its own SKU (worst case for per-SKU state)
    const day = 1 + (n % 27); const dt = `2026-09-${String(day).padStart(2, '0')}T10:00:00+00:00`;
    const mk = 'Amazon.' + (P.marketplaces > 1 ? 'm' + Math.floor(rnd() * P.marketplaces) : 'es');
    const price = 1500 + Math.floor(rnd() * 3000); let fee = P.constantFee ? 400 : 300 + Math.floor(rnd() * 200);
    if (P.ownStep) { fee = 300 + (si % 5) * 20; if (day >= 6 + (si * 13) % 18) fee = Math.round(fee * (1 + (10 + (si * 7) % 50) / 100)); }
    if (P.stepDay) { fee = 300 + (si % 5) * 20; if (day >= P.stepDay) fee = Math.round(fee * (1 + P.stepPct / 100)); }
    for (const [type, d, cents] of [['ItemPrice', 'Principal', price], ['ItemFees', 'FBAPerUnitFulfillmentFee', -fee], ['ItemFees', 'Commission', -Math.round(price * 0.15)]]) {
      if (P.perRow) { order++; s = ('SYN' + order + '-').padEnd(P.skuLen, 'X'); } // perRow: every line its own order and SKU (the heaviest shape per byte)
      const c = blank(); c[ix['settlement-id']] = '9000000001'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '999-' + order; c[ix['marketplace-name']] = mk; c[ix['amount-type']] = type; c[ix['amount-description']] = d;
      c[ix['amount']] = (cents / 100).toFixed(2); c[ix['posted-date']] = dt.slice(0, 10); c[ix['posted-date-time']] = dt; c[ix['order-item-code']] = String(order); c[ix['sku']] = s; c[ix['quantity-purchased']] = '1'; if (P.tail) c[ix['merchant-order-id']] = ('T' + order + '-').padEnd(P.tail, 'q'); c[ix['currency']] = 'EUR';
      for (let w = 0; w < P.wide; w++) c[SETTLEMENT_COLUMNS.length + w] = 'v' + w;
      total += cents; out.push(c.join('\t')); n++;
    }
  }
  sum[ix['total-amount']] = (total / 100).toFixed(2); out[1] = sum.join('\t');
  return out.join('\n') + '\n';
}
