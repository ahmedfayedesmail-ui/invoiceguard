// Seeded synthetic benchmark set. Usage: node bench/make-set.mjs --seed 20261202 --out bench/out/shared [--clients 100]
// Layout (the arms see ONLY inputs/; the scorer alone reads truth/):
//   <out>/inputs/manifest.json
//   <out>/inputs/<CID>/<MKT>/p1.tsv .. p6.tsv, preview.tsv
//   <out>/truth/truth.json
// Truth is taken from the generator's independent fault ledger (integer cents built from the generator's own
// variables), never from any arm's output.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generate, rng } from '../gen/generate.js';
import { PERIODS, PERIOD_DAYS, START_DATE, readTsv, num } from './lib/common.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = Number(arg('seed', 20261202)); const OUT = arg('out', 'bench/out/shared'); const N = Number(arg('clients', 100));
const MARKETS = {
  ES: { currency: 'EUR', locale: 'dot', dateFormat: 'iso', marketplace: 'Amazon.es (SYNTHETIC)' },
  DE: { currency: 'EUR', locale: 'comma', dateFormat: 'dotted', marketplace: 'Amazon.de (SYNTHETIC)' },
  UK: { currency: 'GBP', locale: 'dot', dateFormat: 'iso', marketplace: 'Amazon.co.uk (SYNTHETIC)' },
};
const BASE_FEES = [310, 395, 428, 515, 672, 837];
const R = rng(SEED);
const pick = (a) => a[Math.floor(R() * a.length)];
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// composition: 30 clean, 20 decoy-only, 50 with seeded issues (of which 6 are two-market)
const kinds = shuffle([...Array(N).keys()].map((i) => (i < Math.round(N * 0.3) ? 'clean' : i < Math.round(N * 0.5) ? 'decoy' : 'issues')));
let twoMarketLeft = Math.round(N * 0.06);
const truth = { setId: 'shared-' + SEED, seed: SEED, generatedBy: 'bench/make-set.mjs', periods: PERIODS, periodDays: PERIOD_DAYS, startDate: START_DATE, clients: {} };
const manifest = { setId: truth.setId, periods: PERIODS, periodDays: PERIOD_DAYS, startDate: START_DATE, clients: [] };

function faultPlan(kind, nSkus) {
  const faults = []; const issues = []; const decoys = []; const skuOf = (i) => `SYN-SKU-${String(i + 1).padStart(3, '0')}`;
  const order = shuffle([...Array(nSkus).keys()]);
  if (kind === 'issues') {
    const n = int(1, Math.min(3, nSkus - 1));
    for (let j = 0; j < n; j++) {
      const i = order.shift(); const sku = skuOf(i); const t = R();
      const type = t < 0.35 ? 'fee_step' : t < 0.6 ? 'referral_step' : t < 0.8 ? 'dup_line' : 'other_lump';
      const k = int(0, 4); const day = PERIOD_DAYS * k + int(3, 10);
      if (type === 'fee_step') { const b = BASE_FEES[i % 6]; faults.push({ kind: 'fee_step', sku, day, newFee: b + Math.round(b * (0.12 + R() * 0.48)) }); }
      else if (type === 'referral_step') faults.push({ kind: 'referral_step', sku, day, rate: 15 + int(3, 10) });
      else if (type === 'dup_line') faults.push({ kind: 'dup_line', sku, day: PERIOD_DAYS * int(0, 5) + int(1, 12) });
      else faults.push({ kind: 'other_lump', day: PERIOD_DAYS * int(0, 5) + int(1, 12), cents: pick([1500, 4250, 12000, 31000]) });
    }
  }
  const wantDecoy = kind === 'decoy' ? int(1, 2) : (kind === 'issues' && R() < 0.3 ? 1 : 0);
  for (let j = 0; j < wantDecoy && order.length; j++) {
    const i = order.shift(); const sku = skuOf(i);
    if (R() < 0.5) { faults.push({ kind: 'legit_band', sku, day: PERIOD_DAYS * int(1, 3) + 2, newPrice: 3990, rate: 8 }); decoys.push({ kind: 'legit_price_band', sku }); }
    else { faults.push({ kind: 'fee_step', sku, day: PERIOD_DAYS * int(1, 3) + 2, newFee: BASE_FEES[i % 6] + 5 }); decoys.push({ kind: 'below_threshold_fee_step', sku }); }
  }
  return { faults, decoys };
}

for (let n = 1; n <= N; n++) {
  const cid = 'C' + String(n).padStart(3, '0'); const kind = kinds[n - 1];
  let mk = [pick(['ES', 'ES', 'DE', 'UK', 'UK', 'DE'])];
  if (kind === 'issues' && twoMarketLeft > 0 && R() < 0.2) { mk = ['ES', 'UK']; twoMarketLeft--; }
  const cl = { id: cid, markets: [] }; const tc = { kind, markets: mk, issues: [], decoys: [] };
  for (const m of mk) {
    const M = MARKETS[m]; const nSkus = int(3, 6);
    const { faults, decoys } = faultPlan(kind === 'issues' && m !== mk[0] ? 'clean' : kind, nSkus);
    const g = generate({ seed: SEED * 1000 + n * 10 + (m === 'UK' ? 1 : 0), skus: nSkus, days: PERIODS * PERIOD_DAYS, periodDays: PERIOD_DAYS, startDate: START_DATE, currency: M.currency, locale: M.locale, dateFormat: M.dateFormat, marketplace: M.marketplace, ordersPerDay: pick([0.6, 0.9, 1.4]), refundRate: pick([0.03, 0.05, 0.1]), promo: true, idPrefix: `SYN-${cid}-${m}-`, faults });
    const dir = join(OUT, 'inputs', cid, m); mkdirSync(dir, { recursive: true });
    const files = g.files.map((t, i) => { const p = `p${i + 1}.tsv`; writeFileSync(join(dir, p), t); return `${cid}/${m}/${p}`; });
    writeFileSync(join(dir, 'preview.tsv'), g.feePreview); cl.markets.push({ market: m, currency: M.currency, files, feePreview: `${cid}/${m}/preview.tsv` });
    const tabs = g.files.map((t) => { const x = readTsv(t); const byLine = new Map(x.rows.map((r) => [r.line, r])); const princ = new Map(); const refunded = new Set(); for (const r of x.rows) { if (r['transaction-type'] === 'Order' && r['amount-description'] === 'Principal') princ.set(r['order-id'] + '|' + r.sku, Math.round(num(r.amount) * 100)); if (r['transaction-type'] === 'Refund' && r['amount-description'] === 'FBAPerUnitFulfillmentFee') refunded.add(r['order-id']); } return { byLine, princ, refunded }; });
    // per-row cents of an issue, recomputed from the written file text and the generator's own baselines (self-check against the ledger total below)
    const rowCents = (l, p, line) => { const T = tabs[p]; const r = T.byLine.get(line); const a = Math.round(num(r.amount) * 100);
      if (l.kind === 'dup_line') return -a; if (l.kind === 'other_lump') return -a;
      if (l.kind === 'fee_step') { const q = num(r['quantity-purchased']) || num(T.byLine.get(line - 2)?.['quantity-purchased']); return T.refunded.has(r['order-id']) ? 0 : (-a / q - g.cfg[l.sku].fee) * q; }
      if (l.kind === 'referral_step') { const pr = T.princ.get(r['order-id'] + '|' + r.sku); return -a - Math.round(pr * 15 / 100); }
      return 0; };
    const decoySkus = new Set(decoys.map((d) => d.sku));
    for (const d of decoys) tc.decoys.push({ ...d, market: m, currency: M.currency });
    for (const l of g.ledger) {
      if (l.kind === 'fee_step' && decoySkus.has(l.sku)) continue; // below-threshold decoy: recorded as decoy, not as an issue
      const type = { fee_step: 'unit_fee_step', referral_step: 'referral_rate', dup_line: 'duplicate', other_lump: 'unexplained_charge' }[l.kind];
      const periods = [...new Set(l.rows.map((r) => r.file))].sort((a, b) => a - b);
      const moneyByPeriod = {}; let tot = 0; for (const r of l.rows) { const c = rowCents(l, r.file, r.line); moneyByPeriod[r.file] = (moneyByPeriod[r.file] ?? 0) + c; tot += c; }
      if (Math.abs(tot - l.cents) > 1) throw new Error(`self-check failed ${cid} ${l.id}: rows ${tot} vs ledger ${l.cents}`);
      for (const k of Object.keys(moneyByPeriod)) moneyByPeriod[k] = Math.round(moneyByPeriod[k]) / 100;
      tc.issues.push({ id: `${cid}:${m}:${l.id}`, class: type, market: m, currency: M.currency, sku: l.sku, firstDay: l.firstDay, onsetPeriod: periods[0], periods, money: l.money, moneyByPeriod, rows: l.rows.map((r) => ({ period: r.file, line: r.line })) });
    }
  }
  manifest.clients.push(cl); truth.clients[cid] = tc;
}
mkdirSync(join(OUT, 'truth'), { recursive: true });
writeFileSync(join(OUT, 'inputs', 'manifest.json'), JSON.stringify(manifest));
writeFileSync(join(OUT, 'truth', 'truth.json'), JSON.stringify(truth));
const cnt = Object.values(truth.clients); const byClass = {};
for (const c of cnt) for (const i of c.issues) byClass[i.class] = (byClass[i.class] || 0) + 1;
console.log(JSON.stringify({ clients: cnt.length, clean: cnt.filter((c) => c.kind === 'clean').length, decoyOnly: cnt.filter((c) => c.kind === 'decoy').length, withIssues: cnt.filter((c) => c.kind === 'issues').length, issues: byClass, decoys: cnt.reduce((a, c) => a + c.decoys.length, 0), twoMarket: cnt.filter((c) => c.markets.length > 1).length }));
