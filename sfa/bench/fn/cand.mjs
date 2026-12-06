// Candidate parameter sets via runAudit's second argument (product code untouched). Measures on the pinned shared set:
//  FP  = fee-step (D1/D2/D4) or referral (D5) finding on a client+market+SKU that truth does NOT list as an issue of that class.
//        Reported separately for the 30 clean + 20 decoy clients and for the 50 issue clients' other SKUs.
//  TP  = truth fee/referral issues with a matching finding (T3 = all six files; T1 = findings per single period file counted once per issue).
// Plus a generator-noise clean panel (noise profile of gen/generate.js, 40 clean runs) for FP under cent-jitter and outliers.
import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { generate } from '../../gen/generate.js'; import { runAudit } from '../../src/index.js';
const SET = 'bench/out/shared'; const truth = JSON.parse(readFileSync(join(SET, 'truth/truth.json'))); const man = JSON.parse(readFileSync(join(SET, 'inputs/manifest.json')));
const CAND = { base: {}, 'stepPct4': { stepPct: 4 }, 'stepPct3': { stepPct: 3 }, 'stepPct2': { stepPct: 2 }, 'ref0.75': { refStepPts: 0.75 }, 'ref0.5': { refStepPts: 0.5 }, 'ref0.25': { refStepPts: 0.25 },
  'minBase2': { minBase: 2 }, 'minBase1': { minBase: 1 }, 'minRun2': { minRun: 2 }, 'minBase2+minRun2': { minBase: 2, minRun: 2 }, 'stepPct3+ref0.5': { stepPct: 3, refStepPts: 0.5 } };
const FEE = ['D1', 'D2', 'D4'], REF = ['D5']; const cls = (r) => (FEE.includes(r) ? 'unit_fee_step' : REF.includes(r) ? 'referral_rate' : null);
const rd = (p) => readFileSync(join(SET, 'inputs', p), 'utf8');
const pre = man.clients.flatMap((c) => c.markets.map((m) => ({ c, m, files: m.files.map(rd), prev: rd(m.feePreview) })));
const only = process.argv[2]; const out = [];
for (const [name, P] of Object.entries(CAND)) { if (only && name !== only) continue;
  const r = { name, P, fpCleanDecoy: 0, fpIssueClientsOtherSku: 0, fpT1: 0, tp: 0, tpOf: 0, tpT1: 0, tpByClass: {}, fpWhich: [] };
  for (const u of pre) { const t = truth.clients[u.c.id]; const real = new Set(t.issues.filter((i) => i.market === u.m.market).map((i) => i.class + '|' + i.sku));
    const f3 = runAudit({ settlements: u.files, feePreview: u.prev }, P).findings.filter((f) => cls(f.rule));
    const seen = new Set(); for (const f of f3) { const k = cls(f.rule) + '|' + f.sku; if (seen.has(k)) continue; seen.add(k); if (!real.has(k)) { if (t.kind === 'issues') r.fpIssueClientsOtherSku++; else r.fpCleanDecoy++; r.fpWhich.push(`${u.c.id}:${u.m.market}:${k}:${t.kind}`); } }
    for (const k of real) { if (!['unit_fee_step|', 'referral_rate|'].some((x) => k.startsWith(x))) continue; r.tpOf++; const c = k.split('|')[0]; r.tpByClass[c] ??= { n: 0, hit: 0 }; r.tpByClass[c].n++; if (seen.has(k)) { r.tp++; r.tpByClass[c].hit++; } }
    const s1 = new Set(); for (const f of u.files) for (const x of runAudit({ settlements: [f], feePreview: u.prev }, P).findings) { const c = cls(x.rule); if (!c) continue; const k = c + '|' + x.sku; if (!real.has(k)) { const kk = u.c.id + u.m.market + k; if (!s1.has(kk) && t.kind !== 'issues') r.fpT1++; s1.add(kk); } else s1.add('tp' + u.c.id + u.m.market + k); }
    for (const k of real) if (s1.has('tp' + u.c.id + u.m.market + k)) r.tpT1++; }
  // generator-noise clean panel
  r.noisyFp = 0; r.noisyRuns = Number(process.env.NOISYN ?? 40); for (let s = 0; s < r.noisyRuns; s++) { const g = generate({ seed: 9000 + s, skus: 5, days: 84, periodDays: 14, startDate: '2026-01-05', faults: [], promo: true, noise: { alt: 0.08 }, ordersPerDay: [0.6, 0.9, 1.4][s % 3] });
    const f = runAudit({ settlements: g.files, feePreview: g.feePreview }, P).findings.filter((x) => cls(x.rule)); if (f.length) r.noisyFp++; }
  delete r.fpWhich; r.fpWhichN = undefined; console.log(JSON.stringify(r)); }
