// B4 portfolio simulation (SYNTHETIC, Level 2 synthetic technical). N clients x 4 monthly files.
// POSITIVE: K clients share a fee step on the same fee line within +-1 day (truth set), others have independent steps/noise.
// NULL: no shared step; every client has its own independent step days. Measures cluster recall, false clusters, and boundary-step recovery.
import { generate } from '../gen/generate.js';
import { parseSettlement } from '../src/parse.js';
import { runAudit } from '../src/engine.js';
import { feeLevelDigest, feeTimeline } from '../src/office/fee-history.js';
import { compare } from '../src/office/compare.js';
import { stepEvents, marketWideSteps } from '../src/office/portfolio.js';
const N = Number(process.argv[2] ?? 30), K = Number(process.argv[3] ?? 6), TRIALS = Number(process.argv[4] ?? 5);
function build(seed, faults) {
  const g = generate({ seed, skus: 3, days: 56, periodDays: 14, ordersPerDay: 1.3, faults, noise: seed % 3 === 0 ? { alt: 0.04 } : undefined });
  const periods = g.files.map((f, i) => { const rows = parseSettlement(f).rows.map((r) => ({ ...r, file: i })); return { periodId: 'p' + i, order: i, rows, findings: runAudit({ settlements: [f] }).findings, digest: feeLevelDigest(rows, { fileSha256: 'h' + i }) }; });
  return { g, periods };
}
let tp = 0, fn = 0, fp = 0, clusters = 0, boundaryTruth = 0, boundaryFound = 0, perPeriodFound = 0, nullClusters = 0;
for (let tr = 0; tr < TRIALS; tr++) {
  for (const mode of ['positive', 'null']) {
    const evs = []; const shared = new Set(); const sharedDay = 12 + (tr * 7) % 30;
    for (let c = 0; c < N; c++) {
      const faults = []; const isShared = mode === 'positive' && c < K;
      const day = isShared ? sharedDay + ((c % 3) - 1) : 3 + Math.floor(((c * 37 + tr * 11 + 5) % 49));
      // shared: +8% on SKU-001's FBA fee (fee 310 -> 335); independent: random SKU, random new fee
      faults.push(isShared ? { kind: 'fee_step', sku: 'SYN-SKU-001', day, newFee: 335 } : { kind: 'fee_step', sku: 'SYN-SKU-00' + (1 + (c % 3)), day, newFee: 420 + ((c * 53 + tr * 17) % 240) });
      const { periods } = build(1000 * tr + c + 1, faults);
      const client = { clientId: 'C' + c, periods };
      if (isShared) shared.add(client.clientId);
      const tl = feeTimeline(periods);
      // boundary truth: a step exactly at a period start day (14, 28, 42) is invisible per period
      if (day % 14 === 0 && day > 0 && !isShared) boundaryTruth++;
      evs.push(...stepEvents(client, tl.boundaryChanges));
    }
    const cl = marketWideSteps(evs);
    if (mode === 'positive') { const hit = new Set(cl.flatMap((x) => x.clients)); for (const c of shared) hit.has(c) ? tp++ : fn++; for (const c of hit) if (!shared.has(c)) fp++; clusters += cl.length; }
    else nullClusters += cl.length;
  }
}
// boundary-step recovery: step exactly on period starts, per-period audit vs timeline
for (const day of [14, 28, 42]) for (let s = 1; s <= 10; s++) {
  const { periods } = build(7000 + s + day, [{ kind: 'fee_step', sku: 'SYN-SKU-002', day, newFee: 640 }]);
  boundaryTruth++; if (periods.some((p) => p.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002'))) perPeriodFound++;
  if (feeTimeline(periods).boundaryChanges.some((b) => b.sku === 'SYN-SKU-002')) boundaryFound++;
}
// false boundary changes: no fault at all, noisy and refund-heavy files
let falseBoundary = 0, nullSeries = 0;
for (let s = 1; s <= 40; s++) { const { periods } = build(9000 + s, []); nullSeries++; falseBoundary += feeTimeline(periods).boundaryChanges.length; }
console.log(JSON.stringify({ falseBoundaryChangesInNullSeries: { series: nullSeries, reported: falseBoundary }, clients: N, sharedPerPositiveTrial: K, trials: TRIALS, positive: { sharedClientsFound: tp, sharedClientsMissed: fn, unrelatedClientsInClusters: fp, clusters }, nullTrials: { clustersReported: nullClusters }, boundarySteps: { cases: 30, perPeriodAuditFound: perPeriodFound, timelineFound: boundaryFound } }, null, 1));
