// Period-edge family: +30% fee step / +5pt referral step starting on day 12 or 13 of period k (periods are 14 days, 6 periods).
// T3 = all six period files in one run; T1 = only the period file where the step starts (what a one-file-at-a-time user sees).
import { generate } from '../../gen/generate.js'; import { runAudit } from '../../src/index.js';
const PARAMS = process.argv[2] ? JSON.parse(process.argv[2]) : {}; const REPS = Number(process.env.REPS ?? 20); const FEES = [310, 395, 428, 515, 672, 837];
const res = {};
for (const kind of ['fee', 'ref']) for (const off of [10, 11, 12, 13]) for (let per = 1; per <= 5; per++) for (let k = 0; k < REPS; k++) for (const i of [0, 2]) {
  const day = per * 14 + off, s = `SYN-SKU-00${i + 1}`; const b = FEES[i];
  const f = kind === 'fee' ? { kind: 'fee_step', sku: s, day, newFee: b + Math.round(b * 0.3) } : { kind: 'referral_step', sku: s, day, rate: 20 };
  const g = generate({ seed: (Number(process.env.SEED0 ?? 8000)) + k * 31 + i + per, skus: 6, days: 84, periodDays: 14, startDate: '2026-01-05', faults: [f], promo: true, ordersPerDay: 0.9 });
  const want = kind === 'fee' ? ['D1', 'D2', 'D4'] : ['D5'];
  const hit = (files) => runAudit({ settlements: files, feePreview: g.feePreview }, PARAMS).findings.some((x) => x.sku === s && want.includes(x.rule));
  const key = process.env.BYPER ? `${kind} per=${per} off>=12:${off >= 12}` : `${kind} off=${off}${off >= 12 ? " (last 2 days)" : ""}`; const o = (res[key] ??= { n: 0, T3: 0, T1: 0, T1rule: 0 });
  o.n++; o.T3 += hit(g.files); o.T1 += hit([g.files[per]]); 
}
for (const [k, o] of Object.entries(res)) console.log(k.padEnd(28), `n=${o.n}`, `T3 ${(o.T3 / o.n * 100).toFixed(0)}%`, `T1(single file) ${(o.T1 / o.n * 100).toFixed(0)}%`);
