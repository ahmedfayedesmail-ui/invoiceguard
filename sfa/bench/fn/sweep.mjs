// FN-hunter targeted sweeps. Synthetic only. Drives gen/generate.js + runAudit(public API). Params may be overridden to test candidates
// WITHOUT touching product code (runAudit's second argument). Usage: node bench/fn/sweep.mjs <family> [paramsJson] > out.jsonl
import { generate } from '../../gen/generate.js'; import { runAudit } from '../../src/index.js';
const fam = process.argv[2]; const PARAMS = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const REPS = Number(process.env.REPS ?? 25); const START = '2026-01-05'; const DAYS = 84;
const FEES = [310, 395, 428, 515, 672, 837]; const PRICES = [1299, 1999, 2450, 3990, 5900, 8900];
const sku = (i) => `SYN-SKU-${String(i + 1).padStart(3, '0')}`;
function countRows(g, s, desc, day0, key) { // fee/commission item rows for sku before / on-after day0 (iso date compare)
  let b = 0, a = 0; const d0 = new Date(START + 'T00:00:00Z').getTime() + day0 * 86400000;
  for (const t of g.files) for (const l of t.split('\n').slice(2)) { const c = l.split('\t'); if (c[21] !== s || c[13] !== desc || c[6] !== 'Order') continue; const dt = Date.parse(c[16] + 'T00:00:00Z'); if (dt < d0) b++; else a++; }
  return { b, a };
}
function trial(kind, i, change, day, seed, extra = {}) {
  const s = sku(i); const f = kind === 'fee' ? { kind: 'fee_step', sku: s, day, newFee: change } : { kind: 'referral_step', sku: s, day, rate: change };
  const g = generate({ seed, skus: 6, days: extra.days ?? DAYS, periodDays: 14, startDate: START, faults: [f], refundRate: 0.05, promo: true, ordersPerDay: extra.opd ?? 0.9, noise: extra.noise, previewFresh: extra.preview ?? true });
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview ?? undefined }, PARAMS);
  const rule = kind === 'fee' ? ['D1'] : ['D5']; const anyR = kind === 'fee' ? ['D1', 'D2', 'D4'] : ['D5'];
  const mine = r.findings.filter((x) => x.sku === s);
  const cnt = countRows(g, s, kind === 'fee' ? 'FBAPerUnitFulfillmentFee' : 'Commission', day);
  const un = (r.unchecked ?? []).some((u) => u.sku === s);
  const uncR = (r.unchecked ?? []).filter((u) => u.sku === s && (kind === 'fee' ? ['D1', 'D4'] : ['D5']).includes(u.rule)).map((u) => (/unconfirmed change/.test(u.reason) ? 'unconfirmed' : /earlier/i.test(u.reason) ? 'short-earlier' : /latest/i.test(u.reason) ? 'short-latest' : 'other'));
  const led = g.ledger.find((x) => x.sku === s);
  return { kind, i, change, day, seed, ...cnt, hitRule: mine.some((x) => rule.includes(x.rule)), hitAny: mine.some((x) => anyR.includes(x.rule)), unchecked: un, uncR, ledgerMoney: led?.money ?? null, found: mine.filter((x) => anyR.includes(x.rule)).map((x) => ({ rule: x.rule, money: x.money, st: x.claimState })) };
}
const out = (o) => console.log(JSON.stringify({ fam, ...o }));
if (fam === 'fee-pct') { // delta % sweep, three baselines; plenty of rows either side
  for (const i of [2, 0, 5]) for (const pct of [1, 2, 3, 4, 4.5, 5, 5.5, 6, 7, 8, 10, 12, 15, 20, 30, 50]) for (let k = 0; k < REPS; k++) { const b = FEES[i]; const nf = b + Math.round(b * pct / 100); out({ pct, abs: (nf - b) / 100, base: b / 100, ...trial('fee', i, nf, 28, 7000 + k * 13 + i, { noise: process.env.NOISE ? { alt: Number(process.env.NOISE) } : undefined }) }); }
} else if (fam === 'fee-abs') { // 1..20 cent absolute steps on the cheapest and priciest fee
  for (const i of [0, 5]) for (const c of [1, 2, 3, 5, 8, 10, 12, 15, 20, 30]) for (let k = 0; k < REPS; k++) { const b = FEES[i]; out({ pct: c / b * 100, abs: c / 100, base: b / 100, ...trial('fee', i, b + c, 28, 7100 + k * 13 + i) }); }
} else if (fam === 'fee-nb') { // baseline length: onset day varies at fixed +30%, low volume so counts are small
  for (const day of [0, 1, 2, 3, 4, 6, 9, 14, 21]) for (const opd of [0.6, 0.9]) for (let k = 0; k < REPS; k++) for (const i of [0, 2]) { const b = FEES[i]; out({ pct: 30, base: b / 100, opd, ...trial('fee', i, b + Math.round(b * 0.3), day, 7200 + k * 17 + i, { opd }) }); }
} else if (fam === 'fee-na') { // run length after: onset near the end at +30%
  for (const back of [1, 2, 3, 4, 6, 9, 14, 21]) for (const opd of [0.6, 0.9, 1.4]) for (let k = 0; k < REPS; k++) for (const i of [0, 2]) { const b = FEES[i]; out({ pct: 30, base: b / 100, opd, ...trial('fee', i, b + Math.round(b * 0.3), DAYS - back, 7300 + k * 17 + i, { opd }) }); }
} else if (fam === 'ref-pts') { // referral rate step in percentage points, low/high price
  for (const i of [0, 3, 5]) for (const pts of [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5, 8]) for (let k = 0; k < REPS; k++) out({ pts, price: PRICES[i] / 100, ...trial('ref', i, 15 + pts, 28, 7400 + k * 13 + i) });
} else if (fam === 'ref-nb') {
  for (const day of [0, 1, 2, 3, 4, 6, 9, 14, 21]) for (const opd of [0.6, 0.9]) for (let k = 0; k < REPS; k++) for (const i of [0, 3]) out({ pts: 5, opd, price: PRICES[i] / 100, ...trial('ref', i, 20, day, 7500 + k * 17 + i, { opd }) });
} else if (fam === 'ref-na') {
  for (const back of [1, 2, 3, 4, 6, 9, 14, 21]) for (const opd of [0.6, 0.9, 1.4]) for (let k = 0; k < REPS; k++) for (const i of [0, 3]) out({ pts: 5, opd, price: PRICES[i] / 100, ...trial('ref', i, 20, DAYS - back, 7600 + k * 17 + i, { opd }) });
} else if (fam === 'fee-ee' || fam === 'ref-ee') { // lines either side: short file (days 4..16), step at mid, low volume, +30% fee / +5 pts. Bucket by (b,a) afterwards.
  const kind = fam === 'fee-ee' ? 'fee' : 'ref';
  for (const days of [4, 5, 6, 7, 8, 10, 12, 14, 16]) for (const opd of [0.5, 0.7, 0.9]) for (let k = 0; k < REPS; k++) for (const i of [0, 2]) { const b = FEES[i]; for (const day of [Math.floor(days / 2), Math.floor(days * 0.4), Math.floor(days * 0.6)]) out({ days, opd, ...trial(kind, i, kind === 'fee' ? b + Math.round(b * 0.3) : 20, day, 7700 + k * 17 + i + days, { opd, days }) }); }
} else { console.error('unknown family'); process.exit(2); }
