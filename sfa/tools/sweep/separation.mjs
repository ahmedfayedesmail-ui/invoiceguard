#!/usr/bin/env node
// The separation rule's sweep. It exists to answer one question with a table: does the rule's verdict depend on how many
// cases the customer has? A planted group of a fixed share at a fixed multiple must be found at 240, 1,000, 10,000 and
// 100,000 cases, and a log with nothing planted must produce no group at any of those sizes.
//
// Usage: node tools/sweep/separation.mjs [--sizes 240,1000,10000,100000] [--spreads 0.8,1.0,1.2] [--multiple 10]
//                                       [--share 0.143] [--seeds 1,2,3] [--candidates current,quantile,gapspread,countscaled]
// Every log is generated here from a seeded RNG, so a row can be reproduced from the arguments printed above the table.
import { analyseProcess } from '../../web/app/model/finding.js';
import { discoverProcess } from '../../web/app/model/process-graph.js';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SIZES = arg('sizes', '240,1000,10000,100000').split(',').map(Number);
const SPREADS = arg('spreads', '0.8,1.0,1.2').split(',').map(Number);
const MULTIPLE = Number(arg('multiple', '10'));
const SHARE = Number(arg('share', '0.143'));
const SEEDS = arg('seeds', '1,2,3').split(',').map(Number);
const CANDIDATES = arg('candidates', 'current,quantile,gapspread,countscaled').split(',');

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const H = 3600000;

/** A log with one step A to B. `planted` cases carry a wait multiplied by `multiple`; the rest are lognormal. */
function makeLog({ cases, spread, multiple, share, seed, planted }) {
  const r = rng(seed);
  const median = 6 * H;
  const nPlanted = planted ? Math.round(cases * share) : 0;
  const events = [];
  for (let i = 0; i < cases; i += 1) {
    const base = median * Math.exp(spread * normal(r));
    const slow = i < nPlanted;
    // The planted group is a narrow band at a fixed multiple, the shape a real fault takes: a share of cases held at one
    // stage for about the same time, not the body's own distribution shifted. A wide planted group overlaps the body by
    // construction and no boundary rule could find it.
    const wait = Math.round(slow ? median * multiple * Math.exp(0.15 * normal(r)) : base);
    const t0 = 1700000000000 + i * 60000;
    events.push({ caseId: 'C' + i, activity: 'A', timestamp: t0, precision: 'time', actor: 'r' + (i % 7) });
    events.push({ caseId: 'C' + i, activity: 'B', timestamp: t0 + wait, precision: 'time', actor: 'r' + (i % 7) });
  }
  return { meta: { origin: 'sweep', processId: 'sweep', processName: 'sweep' }, events };
}

const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const q = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];

/** Candidate gates over the sorted waits of one step. Each returns the boundary index or null. */
const GATES = {
  // What the code does today: the reference is the body's maximum.
  current(w) { for (let i = 4; i < w.length - 3; i += 1) { const med = medianOf(w.slice(0, i + 1)); if (w[i] > 0 && w[i + 1] / w[i] >= 3 && w[i + 1] / med >= 2) return i; } return null; },
  // A high quantile of the body instead of its maximum.
  quantile(w) { for (let i = 4; i < w.length - 3; i += 1) { const body = w.slice(0, i + 1); const med = medianOf(body); if (q(body, 0.95) > 0 && w[i + 1] / q(body, 0.95) >= 3 && w[i + 1] / med >= 2) return i; } return null; },
  // A genuine gap plus the multiple on the medians, with the gap measured against the body's own spread.
  gapspread(w) { for (let i = 4; i < w.length - 3; i += 1) { const body = w.slice(0, i + 1); const med = medianOf(body); const spread = q(body, 0.9) - q(body, 0.5); if (w[i + 1] > w[i] && w[i + 1] / med >= 3 && (w[i + 1] - w[i]) >= 2 * Math.max(1, spread)) return i; } return null; },
  // A genuine gap, the multiple on the medians, and a group that is a share of the file rather than a handful of cases.
  countscaled(w) { for (let i = 4; i < w.length - 3; i += 1) { const body = w.slice(0, i + 1); const med = medianOf(body); const need = Math.max(3, Math.ceil(0.01 * w.length)); if (w.length - (i + 1) >= need && w[i + 1] > w[i] * 1.2 && w[i + 1] / med >= 3) return i; } return null; },
};

const rows = [];
for (const size of SIZES) for (const spread of SPREADS) for (const seed of SEEDS) for (const planted of [false, true]) {
  const log = makeLog({ cases: size, spread, multiple: MULTIPLE, share: SHARE, seed, planted });
  const graph = discoverProcess(log, { activityCut: 999 });
  const { findings } = analyseProcess(graph, { environment: 'sample', process: 'sweep' });
  const engine = findings.some((f) => f.rule === 'separation' || f.rule === 'median+separation');
  const step = graph.edges.find((e) => e.from === 'A' && e.to === 'B');
  const waits = (step?.waitsMs || []).slice().sort((a, b) => a - b);
  const verdicts = {};
  for (const c of CANDIDATES) verdicts[c] = waits.length ? GATES[c](waits) !== null : false;
  rows.push({ size, spread, seed, planted, engine, ...verdicts, n: waits.length });
}

const col = (k) => k.padEnd(12);
console.log('separation sweep: multiple ' + MULTIPLE + ', planted share ' + SHARE + ', sizes ' + SIZES.join('/') + ', spreads ' + SPREADS.join('/') + ', seeds ' + SEEDS.join('/'));
console.log('size'.padEnd(8) + 'spread'.padEnd(8) + 'planted'.padEnd(9) + col('engine') + CANDIDATES.map((c) => c.padEnd(12)).join(''));
for (const r of rows) console.log(String(r.size).padEnd(8) + String(r.spread).padEnd(8) + String(r.planted).padEnd(9) + col(r.engine ? 'group' : '-') + CANDIDATES.map((c) => (r[c] ? 'group' : '-').padEnd(12)).join(''));
const summary = {};
for (const c of CANDIDATES) {
  const planted = rows.filter((r) => r.planted), control = rows.filter((r) => !r.planted);
  summary[c] = {
    recall: planted.filter((r) => r[c]).length + '/' + planted.length,
    falseGroups: control.filter((r) => r[c]).length + '/' + control.length,
    stableInN: SIZES.map((s) => planted.filter((r) => r.size === s && r[c]).length + '/' + planted.filter((r) => r.size === s).length).join(' '),
  };
}
console.log(JSON.stringify({ engine: { recall: rows.filter((r) => r.planted && r.engine).length + '/' + rows.filter((r) => r.planted).length, falseGroups: rows.filter((r) => !r.planted && r.engine).length + '/' + rows.filter((r) => !r.planted).length }, candidates: summary }, null, 1));
