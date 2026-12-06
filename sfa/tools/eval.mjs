// Seeded evaluation over many synthetic configurations. Usage: node tools/eval.mjs [runs] [--write docs/EVAL-RESULTS.md]
import { generate, rng } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { score, merge, summarize } from './eval-lib.js';
import { writeFileSync } from 'node:fs';

export function makeConfig(seed) {
  const R = rng(seed * 7919 + 13); const pick = (a) => a[Math.floor(R() * a.length)]; const skuN = (n) => `SYN-SKU-${String(n).padStart(3, '0')}`;
  const faults = []; const used = new Set(); const take = () => { for (let i = 0; i < 20; i++) { const n = 1 + Math.floor(R() * 6); if (!used.has(n)) { used.add(n); return skuN(n); } } return null; };
  const o = { seed, feeRowQty: R() < 0.5, locale: R() < 0.3 ? 'comma' : 'dot', dateFormat: R() < 0.3 ? 'dotted' : 'iso', refundRate: pick([0, 0.05, 0.15]), promo: R() < 0.4, ordersPerDay: pick([0.6, 0.9, 1.4]), days: pick([42, 56, 84]), bom: R() < 0.2, crlf: R() < 0.2, previewFresh: R() < 0.8, baseRate: pick([8, 15]) };
  const nSteps = pick([0, 1, 1, 2]); for (let i = 0; i < nSteps; i++) { const sku = take(); if (!sku) break; const idx = Number(sku.slice(-3)) - 1; const fees = [310, 395, 428, 515, 672, 837]; const base = fees[idx]; const pct = pick([3, 4.5, 8, 15, 40, 120, 220]); faults.push({ kind: 'fee_step', sku, day: Math.floor(o.days * pick([0.3, 0.5, 0.7, 0.85])), newFee: Math.round(base * (1 + pct / 100)) }); }
  if (R() < 0.4) { const sku = take(); if (sku) faults.push({ kind: 'referral_step', sku, day: Math.floor(o.days * pick([0.4, 0.6])), rate: o.baseRate + pick([0.5, 2, 6, 12]) }); }
  if (R() < 0.3) faults.push({ kind: 'other_lump', day: Math.floor(o.days * 0.5), cents: pick([1500, 4250, 12000]) });
  if (R() < 0.3) { const sku = take(); if (sku) faults.push({ kind: 'dup_line', sku, day: Math.floor(o.days * 0.4) }); }
  if (R() < 0.3) faults.push({ kind: 'surcharge', day: Math.floor(o.days * 0.3), inputRatePct: 3.5, chargedRatePct: pick([3.5, 4.1, 5]) });
  if (R() < 0.3) { const sku = take(); if (sku) faults.push({ kind: 'dim_inflate', sku, factor: pick([1.02, 1.5, 2]) }); }
  if (R() < 0.12 && !faults.some((f) => f.kind === 'fee_step')) faults.push({ kind: 'global_step', day: Math.floor(o.days * 0.5), pct: pick([6, 12, 25]) });
  if (R() < 0.15) { const sku = take(); if (sku) faults.push({ kind: 'legit_band', sku, day: Math.floor(o.days * 0.5), newPrice: 3990, rate: 8 }); }
  return { ...o, faults };
}
/** Which ledger faults a reasonable detector must catch. Defined here from generator facts, independent of the engine's own thresholds' code. */
export function eligible(l, g) {
  if (l.kind === 'fee_step') return l.rowCount >= 3 && (l.baseRows ?? 0) >= 3 && l.pct >= 4 && l.deltaAbs >= 0.10;
  if (l.kind === 'referral_step') return l.rowCount >= 3 && (l.baseRows ?? 0) >= 3 && l.ratePts >= 0.5;
  if (l.kind === 'dim_inflate') return l.factor >= 1.1 && g.opts.previewFresh;
  if (l.kind === 'surcharge') return l.rowCount >= 1;
  return true;
}
export function runEval(n = 300, noise = null) {
  const per = [], perAll = []; let controls = 0, excludedFaults = 0; const mismatchCases = [];
  for (let seed = 1; seed <= n; seed++) {
    const cfg = makeConfig(seed); if (noise) cfg.noise = noise; const g = generate(cfg);
    // restrict the ledger to eligible faults; below-threshold ones are controls: the engine may stay silent, and if it speaks, that is checked as a possible false positive
    const full = g.ledger; excludedFaults += full.filter((l) => !eligible(l, g)).length;
    const gs = { ...g, ledger: full.filter((l) => eligible(l, g)) };
    const sur = cfg.faults.find((f) => f.kind === 'surcharge');
    const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : undefined });
    const s = score(r, gs, noise ? 20 : 1, noise ? 0.5 : 0.02, noise ? 3 : 0, !!noise); controls += full.length - gs.ledger.length; per.push(s); perAll.push(score(r, g, noise ? 20 : 1, noise ? 0.5 : 0.02, noise ? 3 : 0, !!noise));
    if (Object.keys(s.fp).length || Object.keys(s.fn).length) mismatchCases.push({ seed, fp: s.fpList, fn: s.fnList });
  }
  const t = merge(per); const tAll = merge(perAll); return { t, tAll, summaryAll: summarize(tAll), summary: summarize(t), controls, excludedFaults, mismatchCases, n };
}
/** Healthy files: same random shapes as the eval but with NO injected fault. Any finding here is a false alarm for a seller who has nothing wrong. */
export function runHealthy(n = 300, noise = null) {
  let withAny = 0, withClaimable = 0, withConfident = 0; const byRule = {}; const examples = [];
  for (let seed = 1; seed <= n; seed++) {
    const cfg = makeConfig(seed); cfg.faults = []; if (noise) cfg.noise = noise; const g = generate(cfg);
    const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
    const fs = r.findings; if (fs.length) withAny++; if (fs.some((f) => f.claimable && f.money)) withClaimable++; if (fs.some((f) => f.confidence === 'consistent')) withConfident++;
    for (const f of fs) { byRule[f.rule] = (byRule[f.rule] || 0) + 1; if (examples.length < 8) examples.push(`seed ${seed}: ${f.id} ${f.confidence}`); }
  }
  return { n, withAny, withClaimable, withConfident, byRule, examples };
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const n = Number(process.argv[2]) || 300; const ni = process.argv.indexOf('--noise'); const noise = ni > 0 ? { alt: Number(process.argv[ni + 1]) } : null; const res = runEval(n, noise);
  const pct = (x) => (x == null ? 'n/a' : (x * 100).toFixed(1) + '%');
  const lines = ['# Evaluation on SYNTHETIC seeded data' + (noise ? ` (NOISY profile: ${noise.alt * 100}% of orders at a +30% fee for no reason, 30% with +-1 cent jitter; money must be at least 80% of the injected amount and at most 4x plus 1, and the first date within 3 days, because the random +30% rows add real extra charges and blur the first date)` : ''), '', `Runs: ${n} seeded configurations. Ground truth: the generator's own fault ledger (no engine code in it).`, 'This measures whether the engine finds what the generator injected. It does NOT measure how well the engine does on real Amazon files, which has not been tested.', '', '| Rule | True positives | False positives | Missed | Precision | Recall |', '|---|---|---|---|---|---|'];
  const allTp = res.summaryAll.reduce((a, r) => a + r.tp, 0), allDen = res.summaryAll.reduce((a, r) => a + r.tp + r.fn, 0);
  lines.splice(1, 0, '', `HEADLINE: scored against EVERY injected fault the generator made (no eligibility filter), the engine found ${(allTp / allDen * 100).toFixed(1)}% (${allTp}/${allDen}). SYNTHETIC data only, never run on a real Amazon file.`, `The per-rule table below counts only faults at or above the detector's own thresholds (rows and size of the step). The ${res.controls} faults below those thresholds are controls: they are listed in the second table and are NOT dropped from the story. A 100% in the first table does not mean the engine finds everything.`);
  for (const r of res.summary) lines.push(`| ${r.rule} | ${r.tp} | ${r.fp} | ${r.fn} | ${pct(r.precision)} (${r.tp}/${r.precisionDen}) | ${pct(r.recall)} (${r.tp}/${r.recallDen}) |`);
  lines.push('', '## Same runs, scored against ALL injected faults (including those below the detector thresholds)', '', '| Rule | TP | FP | FN | Precision | Recall |', '|---|---|---|---|---|---|');
  for (const r of res.summaryAll) lines.push(`| ${r.rule} | ${r.tp} | ${r.fp} | ${r.fn} | ${pct(r.precision)} (${r.tp}/${r.precisionDen}) | ${pct(r.recall)} (${r.tp}/${r.recallDen}) |`);
  lines.push('', `False-confident: ${res.t.confidentFp} wrong findings labelled "consistent" out of ${res.t.confident} findings labelled "consistent".`, `Below-threshold faults injected as controls (not counted as misses): ${res.controls}.`, `Runs with any mismatch: ${res.mismatchCases.length} of ${n}.`);
  if (res.mismatchCases.length) { lines.push('', 'Mismatches (first 15):'); for (const m of res.mismatchCases.slice(0, 15)) lines.push(`- seed ${m.seed}: false positives ${JSON.stringify(m.fp)}, missed ${JSON.stringify(m.fn)}`); }
  const out = lines.join('\n') + '\n'; console.log(out);
  const hh = runHealthy(n, noise); lines.push('', '## Healthy files (no fault injected)', '', `${hh.n} synthetic healthy files. Files with any finding: ${hh.withAny} of ${hh.n}. Files with a claimable money finding: ${hh.withClaimable} of ${hh.n}. Files with a "consistent" finding: ${hh.withConfident} of ${hh.n}. Findings by rule: ${JSON.stringify(hh.byRule)}.`, ...(hh.examples.length ? ['Examples:', ...hh.examples.map((x) => '- ' + x)] : []));
  const out2 = lines.join('\n') + '\n'; console.log(out2.slice(out.length));
  const wi = process.argv.indexOf('--write'); if (wi > 0) writeFileSync(process.argv[wi + 1], out2);
}
