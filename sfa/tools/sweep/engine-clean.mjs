#!/usr/bin/env node
// Runs OUR ENGINE (web/app/model) over clean logs drawn from the same generator parameters as tools/sweep/curve.mjs,
// so the group rule is exercised as it ships rather than as a re-implementation. A clean log has nothing planted, so any
// group reported on it is invented. For the named seeds it also dumps every candidate boundary the scan considered.
//
// Usage: node tools/sweep/engine-clean.mjs [--size 240] [--sigma 1.25] [--seeds 300] [--dump 1087,1111]
import { discoverProcess } from '../../web/app/model/process-graph.js';
import { stepWaits, separationAt, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE } from '../../web/app/model/finding.js';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SIZE = Number(arg('size', 240));
const SIGMA = Number(arg('sigma', 1.25));
const SEEDS = Number(arg('seeds', 300));
const DUMP = arg('dump', '').split(',').filter(Boolean).map(Number);
const H = 3600000, PATHS = 24, SHARE = 0.12;

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

/** Same draws as curve.mjs makeLog, with planted=false, emitted as an event log our engine can read. */
function cleanLog(seed, cases) {
  const r = rng(seed);
  const weights = Array.from({ length: PATHS }, () => 0.5 + r());
  const total = weights.reduce((a, b) => a + b, 0);
  const pathOf = [];
  for (let p = 0; p < PATHS; p += 1) for (let i = 0; i < Math.round((weights[p] / total) * cases); i += 1) pathOf.push(p);
  while (pathOf.length < cases) pathOf.push(0);
  const events = [];
  const start = Date.UTC(2026, 8, 1, 8, 0, 0);
  let line = 0;
  for (let i = 0; i < cases; i += 1) {
    const caseId = 'C' + i;
    const ms = Math.round(4 * H * Math.exp(SIGMA * normal(r)));
    let t = start + Math.floor(r() * 45 * 24 * H);
    const push = (activity) => events.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: ++line, settlementId: 'GEN-' + seed }, synthetic: true });
    push('Intake'); t += H;
    push('Review'); t += ms;
    push('Approve'); t += H;
    push('Close');
  }
  return { meta: { origin: 'synthetic', label: 'generated clean', processId: 'gen', processName: 'generated' }, events };
}

function groupsOn(log) {
  const graph = discoverProcess(log, { activityCut: 999 });
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = stepWaits(log, allowed);
  const out = [];
  for (const [, st] of steps) {
    if (st.waits.length < MIN_BODY + MIN_ABOVE) continue;
    const w = st.waits.map((x) => x.ms).sort((a, b) => a - b);
    const g = separationAt(w);
    if (g) out.push({ step: st.from + ' -> ' + st.to, count: g.aboveCount, of: w.length, separation: Number(g.separation.toFixed(2)), materiality: Number(g.materiality.toFixed(2)) });
  }
  return out;
}

/** Every boundary the scan considers at a step, with the two ratios that decide it. */
function candidatesOn(log) {
  const graph = discoverProcess(log, { activityCut: 999 });
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = stepWaits(log, allowed);
  const rows = [];
  const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
  for (const [, st] of steps) {
    if (st.waits.length < MIN_BODY + MIN_ABOVE) continue;
    const w = st.waits.map((x) => x.ms).sort((a, b) => a - b);
    for (let i = MIN_BODY - 1; i < w.length - MIN_ABOVE; i += 1) {
      const med = medianOf(w.slice(0, i + 1));
      rows.push({ step: st.from + ' -> ' + st.to, below: i + 1, above: w.length - (i + 1), highestBelowMs: w[i], lowestAboveMs: w[i + 1], separation: Number((w[i + 1] / w[i]).toFixed(3)), materiality: Number((w[i + 1] / med).toFixed(3)) });
    }
  }
  return rows;
}

const hits = [];
let withGroup = 0;
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const g = groupsOn(cleanLog(seed, SIZE));
  if (g.length) { withGroup += 1; hits.push({ seed, groups: g }); }
}
console.log(JSON.stringify({ size: SIZE, sigma: SIGMA, seeds: SEEDS, generator: 'curve.mjs makeLog, planted=false, our draws', engine: 'separation rule as shipped (G=3, k=2, MIN_BODY=5, MIN_ABOVE=3, reference=body max)', logsWithAGroup: withGroup, of: SEEDS, hits }));
for (const seed of DUMP) {
  const log = cleanLog(seed, SIZE);
  console.log('--- seed ' + seed + ' groups: ' + JSON.stringify(groupsOn(log)));
  for (const c of candidatesOn(log)) console.log('    cand ' + JSON.stringify(c));
}
