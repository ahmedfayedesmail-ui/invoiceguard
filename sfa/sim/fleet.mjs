// Simulation fleet: seeded seller/period cases built on gen/generate.js (which has its own fault ledger and imports nothing from src).
// Every case carries a profile, the generator config and a list of "overlays" (hard-case transforms with a known truth rule). SYNTHETIC only.
import { rng } from '../gen/generate.js';

export const STORES = [
  { name: 'Amazon.es', cur: 'EUR', w: 22 }, { name: 'Amazon.de', cur: 'EUR', w: 22 }, { name: 'Amazon.fr', cur: 'EUR', w: 10 }, { name: 'Amazon.it', cur: 'EUR', w: 10 },
  { name: 'Amazon.co.uk', cur: 'GBP', w: 12 }, { name: 'Amazon.com', cur: 'USD', w: 14 }, { name: 'Amazon.nl', cur: 'EUR', w: 4 }, { name: 'Amazon.pl', cur: 'PLN', w: 3 }, { name: 'Amazon.se', cur: 'SEK', w: 3 },
];
// size classes: [name, weight, skus, ordersPerDay per sku]
const SIZES = [['micro', 30, [2, 5], 0.8], ['small', 38, [6, 20], 0.6], ['medium', 25, [30, 120], 0.35], ['large', 6, [300, 900], 0.12], ['xl', 1, [1500, 2500], 0.06]];
const pickW = (R, list, wi) => { const tot = list.reduce((a, x) => a + (wi == null ? x.w : x[wi]), 0); let u = R() * tot; for (const x of list) { u -= wi == null ? x.w : x[wi]; if (u <= 0) return x; } return list[list.length - 1]; };

/** Overlay catalogue. truth: how the result must relate to the plain run of the same case. */
export const OVERLAYS = {
  none: { w: 46 },
  shuffle: { w: 8, truth: 'identical findings and money after the rows of every file are shuffled' },
  split: { w: 6, truth: 'same findings and money when the same rows come in shorter settlement periods' },
  dupImport: { w: 8, truth: 'importing the same files twice never raises any money figure and never adds claimable money' },
  noPreview: { w: 6, truth: 'no Fee Preview: no claimable money for any store' },
  previewOtherStore: { w: 5, truth: 'a Fee Preview for another store releases nothing: no claimable money' },
  previewAgrees: { w: 5, truth: 'a current Fee Preview that already expects the charged level never backs a claimable fee step' },
  skuCaseSplit: { w: 3, truth: 'KNOWN LIMIT: SKUs differing only by letter case are different SKUs; findings may split. Counted separately, never claimable without cover' },
  dupLinesInjected: { w: 5, truth: 'a duplicated fee line never inflates claimable money' },
  truncatedTail: { w: 4, truth: 'a file cut in the middle never produces claimable money from the cut file' },
  badSummary: { w: 4, truth: 'a summary total that does not add up makes the file unreliable: no claimable money from it' },
};
const OVL = Object.entries(OVERLAYS).map(([k, v]) => ({ k, w: v.w }));

export function sellerCase(id) {
  const R = rng(id * 104729 + 7);
  const store = pickW(R, STORES), size = pickW(R, SIZES.map((s) => ({ s, w: s[1] })));
  const [sname, , [lo, hi], opd] = size.s; const skus = lo + Math.floor(R() * (hi - lo + 1));
  const days = [28, 42, 56, 84][Math.floor(R() * 4)], periodDays = [7, 14, 14, 28][Math.floor(R() * 4)];
  const stable = R() < 0.55; const faults = []; const used = new Set();
  const take = () => { for (let i = 0; i < 30; i++) { const n = 1 + Math.floor(R() * Math.min(skus, 6)); if (!used.has(n)) { used.add(n); return `SYN-SKU-${String(n).padStart(3, '0')}`; } } return null; };
  const fees = [310, 395, 428, 515, 672, 837];
  const nSteps = stable ? (R() < 0.35 ? 1 : 0) : 1 + Math.floor(R() * 3);
  for (let i = 0; i < nSteps; i++) { const sku = take(); if (!sku) break; const idx = Number(sku.slice(-3)) - 1; const base = fees[idx % 6] + (idx >= 6 ? 7 * idx : 0); const pct = [3, 4.5, 8, 15, 30][Math.floor(R() * 5)]; faults.push({ kind: 'fee_step', sku, day: Math.floor(days * (0.4 + R() * 0.3)), newFee: Math.round(base * (1 + pct / 100)) }); }
  if (R() < 0.35) { const sku = take(); if (sku) faults.push({ kind: 'referral_step', sku, day: Math.floor(days * 0.5), rate: 15 + [0.5, 2, 6, 12][Math.floor(R() * 4)] }); }
  if (R() < 0.25) faults.push({ kind: 'other_lump', day: Math.floor(days * 0.5), cents: [1500, 4250, 12000][Math.floor(R() * 3)] });
  if (R() < 0.25) { const sku = take(); if (sku) faults.push({ kind: 'dup_line', sku, day: Math.floor(days * 0.4) }); }
  if (R() < 0.25) faults.push({ kind: 'surcharge', day: Math.floor(days * 0.3), inputRatePct: 3.5, chargedRatePct: [3.5, 4.1, 5][Math.floor(R() * 3)] });
  if (R() < 0.25) { const sku = take(); if (sku) faults.push({ kind: 'dim_inflate', sku, factor: [1.02, 1.5, 2][Math.floor(R() * 3)] }); }
  if (!stable && R() < 0.12 && !faults.some((f) => f.kind === 'fee_step')) faults.push({ kind: 'global_step', day: Math.floor(days * 0.5), pct: [6, 12, 25][Math.floor(R() * 3)] });
  if (R() < 0.12) { const sku = take(); if (sku) faults.push({ kind: 'legit_band', sku, day: Math.floor(days * 0.5), newPrice: 3990, rate: 8 }); }
  const overlay = pickW(R, OVL).k;
  const config = { seed: id, skus, days, periodDays, currency: store.cur, marketplace: store.name, locale: R() < 0.3 ? 'comma' : 'dot', dateFormat: R() < 0.3 ? 'dotted' : 'iso', feeRowQty: R() < 0.5, refundRate: [0, 0.05, 0.15][Math.floor(R() * 3)], promo: R() < 0.4, ordersPerDay: opd, bom: R() < 0.15, crlf: R() < 0.2, faults };
  return { id, profile: { size: sname, skus, store: store.name, currency: store.cur, days, periodDays, stable, locale: config.locale, dateFormat: config.dateFormat }, config, overlay };
}
