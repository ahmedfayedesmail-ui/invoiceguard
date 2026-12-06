#!/usr/bin/env node
// SAME-STREAM TWINS. The defect this removes: every earlier twin changed the fault at generation time, so the clean log
// and the faulted log were different draws and a difference between them could be the draw rather than the fault.
// Here the base waits are drawn once from the seed, and the fault layer is applied to a copy afterwards. The clean log
// and the faulted log are the same cases with the same waits except for the multiplied step, so any difference between
// the two rows is the fault and nothing else.
//
// A row reports, on the same 30 seeds: FOUND (a group on the planted step holding at least half the planted cases and
// at most a fifth unplanted), EXACT (of those, the ones with no unplanted case at all) and INVENTED (any group on the
// clean log, which is invented by construction). Recall is never printed without the invented count beside it.
//
// Usage: node tools/sweep/same-stream.mjs [--sizes 240,1000] [--sigmas 1.0,1.25] [--paths 1,24] [--share 0.12]
//                                        [--multiples 8,40] [--seeds 30] [--fault-step common|path] [--json out.json]
import { discoverProcess } from '../../web/app/model/process-graph.js';
import { stepWaits, MIN_BODY, MIN_ABOVE } from '../../web/app/model/finding.js';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SIZES = arg('sizes', '240,1000').split(',').map(Number);
const SIGMAS = arg('sigmas', '1.0,1.25').split(',').map(Number);
const PATHS = arg('paths', '1,24').split(',').map(Number);
const SHARE = Number(arg('share', 0.12));
const MULTIPLES = arg('multiples', '8,40').split(',').map(Number);
const SEEDS = Number(arg('seeds', 30));
const H = 3600000;

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

/**
 * The base stream. Nothing about the fault is known here: no planted flag, no multiple, no share. Every case gets a
 * path and a wait at the common step; with paths > 1 it also gets a wait at its own path's step.
 */
function baseStream({ seed, cases, sigma, paths }) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < cases; i += 1) {
    const path = paths > 1 ? Math.floor(r() * paths) : 0;
    out.push({
      caseId: 'C' + i,
      path,
      start: Math.floor(r() * 45 * 24 * H),
      commonMs: Math.round(4 * H * Math.exp(sigma * normal(r))),
      pathMs: paths > 1 ? Math.round(4 * H * Math.exp(sigma * normal(r))) : null,
    });
  }
  return out;
}

/**
 * The fault layer: a copy of the base with ONE step multiplied for a share of the cases that cross that step.
 * For a path fault the step is a single path's own step, not every path's, because a fault on one stage of one route is
 * the case the product exists for; spreading it over every thin step would be a different question.
 */
function applyFault(base, { share, multiple, faultSeed, step, paths }) {
  const r = rng(faultSeed);
  const targetPath = step === 'path' ? faultSeed % paths : null;
  const eligible = [];
  for (let i = 0; i < base.length; i += 1) if (step === 'common' || base[i].path === targetPath) eligible.push(i);
  const n = Math.max(1, Math.round(eligible.length * share));
  const flagged = new Set();
  let guard = 0;
  while (flagged.size < n && guard < n * 1000) { flagged.add(eligible[Math.floor(r() * eligible.length)]); guard += 1; }
  const copy = base.map((c) => ({ ...c }));
  for (const i of flagged) {
    if (step === 'common') copy[i].commonMs = Math.round(copy[i].commonMs * multiple);
    else copy[i].pathMs = Math.round(copy[i].pathMs * multiple);
  }
  const plantedIds = new Set([...flagged].map((i) => 'C' + i));
  return { log: copy, plantedIds, stepKey: step === 'common' ? 'Review\u0000Approve' : 'P' + targetPath + 'a\u0000P' + targetPath + 'b' };
}

/** A stream as an event log our engine reads: Intake, the path step, the common step, Close. */
function toLog(stream, seed, paths) {
  const events = [];
  const start = Date.UTC(2026, 8, 1, 8, 0, 0);
  let line = 0;
  for (const c of stream) {
    let t = start + c.start;
    const push = (activity) => events.push({ caseId: c.caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: ++line, settlementId: 'SS-' + seed }, synthetic: true });
    push('Intake'); t += H;
    if (paths > 1) { push('P' + c.path + 'a'); t += c.pathMs; push('P' + c.path + 'b'); t += H; }
    push('Review'); t += c.commonMs;
    push('Approve'); t += H;
    push('Close');
  }
  return { meta: { origin: 'synthetic', label: 'same-stream', processId: 'ss', processName: 'same-stream' }, events };
}

/** Every group the engine reports, with the step key and the ids at or above the boundary. */
function groupsOn(log) {
  const graph = discoverProcess(log, { activityCut: 999 });
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = stepWaits(log, allowed);
  const out = [];
  const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
  for (const [key, st] of steps) {
    if (st.waits.length < MIN_BODY + MIN_ABOVE) continue;
    const sortedW = [...st.waits].sort((a, b) => a.ms - b.ms);
    let best = null;
    for (let i = MIN_BODY - 1; i < sortedW.length - MIN_ABOVE; i += 1) {
      const med = medianOf(sortedW.slice(0, i + 1).map((w) => w.ms));
      const sep = sortedW[i + 1].ms / sortedW[i].ms;
      const mat = sortedW[i + 1].ms / med;
      if (sep >= 3 && mat >= 2) {
        const c = { key, ids: sortedW.slice(i + 1).map((w) => w.caseId), size: sortedW.length, separation: Number(sep.toFixed(2)) };
        if (!best || c.separation > best.separation) best = c;
      }
    }
    if (best) out.push(best);
  }
  return out;
}

const rows = [];
for (const size of SIZES) for (const sigma of SIGMAS) for (const paths of PATHS) for (const multiple of MULTIPLES) for (const step of ['common', 'path']) {
  if (paths === 1 && step === 'path') continue;
  let found = 0, exact = 0, invented = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const base = baseStream({ seed: seed * 101 + 7, cases: size, sigma, paths });
    const cleanLog = toLog(base, seed, paths);
    const f = applyFault(base, { share: SHARE, multiple, faultSeed: seed * 7919 + 13, step, paths });
    const faultedLog = toLog(f.log, seed, paths);
    const fg = groupsOn(faultedLog).filter((g) => g.key === f.stepKey);
    let hit = null;
    for (const g of fg) {
      const inGroup = g.ids.filter((id) => f.plantedIds.has(id)).length;
      if (inGroup >= 0.5 * f.plantedIds.size && inGroup >= 0.8 * g.ids.length) { hit = g; if (inGroup === g.ids.length) exact += 1; break; }
    }
    if (hit) found += 1;
    if (groupsOn(cleanLog).length) invented += 1;
  }
  rows.push({ size, sigma, paths, multiple, step, share: SHARE, seeds: SEEDS, found, exact, invented });
}
console.log('cases'.padEnd(7) + 'sigma'.padEnd(7) + 'paths'.padEnd(7) + 'x'.padEnd(5) + 'fault on'.padEnd(10) + 'FOUND/' + SEEDS + '  EXACT  INVENTED');
for (const r of rows) console.log(String(r.size).padEnd(7) + String(r.sigma).padEnd(7) + String(r.paths).padEnd(7) + String(r.multiple).padEnd(5) + r.step.padEnd(10) + String(r.found).padEnd(9) + String(r.exact).padEnd(7) + String(r.invented));
const j = arg('json'); if (j) (await import('node:fs')).writeFileSync(j, JSON.stringify({ sizes: SIZES, sigmas: SIGMAS, paths: PATHS, share: SHARE, multiples: MULTIPLES, seeds: SEEDS, rows }, null, 1));
