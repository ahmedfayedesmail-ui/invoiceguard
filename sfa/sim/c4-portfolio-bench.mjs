// C4 bench: 200-client portfolio timing and memory (SYNTHETIC, Level 1 measurement, no wall-clock assertion).
// Prints one JSON line: seconds and heap delta for portfolioView (clientTrend + repeatProblems + marketWideSteps + persistence with compare).
// Findings are seeded synthetic data in the gated shape (estimates carry extraMoney, money null). No engine runs: this measures the office layer only.
// Run: node sim/c4-portfolio-bench.mjs [clients] [periods] [findingsPerPeriod]
import { portfolioView } from '../src/office/portfolio.js';

const N = Number(process.argv[2] ?? 200), P = Number(process.argv[3] ?? 6), F = Number(process.argv[4] ?? 25);
const RULES = ['D1', 'D1', 'D4', 'D5', 'D6', 'D7', 'D9'];
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; };

function mkClient(ci) {
  const R = rnd(ci * 2654435761);
  const periods = [];
  for (let pi = 0; pi < P; pi++) {
    const findings = [];
    for (let fi = 0; fi < F; fi++) {
      const rule = RULES[Math.floor(R() * RULES.length)];
      const estimate = rule === 'D4' || rule === 'D6' || rule === 'D9' || rule === 'D7';
      const currency = R() < 0.7 ? 'EUR' : 'GBP';
      findings.push({
        id: `${rule}:S${fi % 7}:${pi}:c${ci}`, rule, sku: 'SKU-' + (fi % 7), marketplace: 'm' + (ci % 3), currency,
        feeLine: 'FBA', firstDay: `2026-0${1 + pi}-0${1 + (fi % 9)}`, refsTotal: 3 + Math.floor(R() * 40),
        money: estimate ? null : Math.round(R() * 9000) / 100, extraMoney: estimate ? Math.round(R() * 9000) / 100 : undefined,
        claimState: estimate ? 'estimate_only' : R() < 0.55 ? 'claimable' : 'needs_review',
        newPerUnit: 3 + Math.floor(R() * 400) / 100, confidence: R() < 0.8 ? 'consistent' : 'limited',
      });
    }
    periods.push({ periodId: 'p' + pi, order: pi, findings, state: R() < 0.05 ? 'unreliable_file' : 'clean' });
  }
  return { clientId: 'C' + String(ci).padStart(3, '0'), periods };
}

globalThis.gc?.();
const heap0 = process.memoryUsage().heapUsed;
const clients = Array.from({ length: N }, (_, i) => mkClient(i));
const heapAfterBuild = process.memoryUsage().heapUsed;
const t0 = process.hrtime.bigint();
const view = portfolioView(clients, (await import('../src/office/compare.js')).compare);
const t1 = process.hrtime.bigint();
globalThis.gc?.();
const heap1 = process.memoryUsage().heapUsed;
console.log(JSON.stringify({
  clients: N, periodsPerClient: P, findingsPerPeriod: F, totalFindings: N * P * F,
  buildHeapMB: Math.round((heapAfterBuild - heap0) / 1048576), retainedHeapDeltaMB: Math.round((heap1 - heap0) / 1048576),
  portfolioViewSeconds: Number(t1 - t0) / 1e9,
  out: { unusualPeriods: view.unusualPeriods.length, repeatProblems: view.repeatProblems.length, marketWide: view.marketWide.length, persistentClients: view.persistent.length, clientsWithoutHistory: view.clientsWithoutHistory.length },
}, null, 1));
