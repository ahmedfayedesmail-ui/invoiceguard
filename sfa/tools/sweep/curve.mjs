#!/usr/bin/env node
// The detection curve. Three axes, because the evidence says all three move the verdict: the spread of the body (sigma),
// how far the planted group has moved (multiple), and which cases make up the body (pooled across paths, per path, or
// per path with the small paths merged). Every cell reports recall and invented groups, and a false-positive number is
// never printed without the recall on the same logs beside it.
//
// Usage: node tools/sweep/curve.mjs [--sizes 240,1000] [--sigmas 0.5,1.0] [--multiples 2,8,20] [--seeds 3]
//                                   [--paths 24] [--share 0.12] [--json out.json]
// The generators here are ours. A candidate statistic is a function over the sorted waits of one step plus the case each
// wait belongs to, so a per-path body can be built from the same waits without re-reading the log.
import fs from 'node:fs';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SIZES = arg('sizes', '240,1000').split(',').map(Number);
const SIGMAS = arg('sigmas', '0.5,1.0').split(',').map(Number);
const MULTIPLES = arg('multiples', '2,8,20').split(',').map(Number);
const SEEDS = Number(arg('seeds', '3'));
const PATHS = Number(arg('paths', '24'));
const SHARE = Number(arg('share', '0.12'));
const H = 3600000;

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const median = (xs) => { const s = sorted(xs), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const quant = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];

/**
 * A log of `paths` uneven parallel routes, each a chain of steps, with one step ('Review' -> 'Approve') that every path
 * crosses. Waits are lognormal around 4h with the given sigma; the planted share has that step multiplied. No rework, no
 * concentration, nothing else planted, so a group found here is invented.
 */
function makeLog({ cases, sigma, multiple, share, seed, planted }) {
  const r = rng(seed);
  const weights = Array.from({ length: PATHS }, () => 0.5 + r());
  const total = weights.reduce((a, b) => a + b, 0);
  const pathOf = [];
  for (let p = 0; p < PATHS; p += 1) for (let i = 0; i < Math.round((weights[p] / total) * cases); i += 1) pathOf.push(p);
  while (pathOf.length < cases) pathOf.push(0);
  const nPlanted = planted ? Math.round(cases * share) : 0;
  const waits = [];
  for (let i = 0; i < cases; i += 1) {
    const base = 4 * H * Math.exp(sigma * normal(r));
    waits.push({ caseId: 'C' + i, path: pathOf[i], planted: i < nPlanted, ms: Math.round(i < nPlanted ? 4 * H * multiple * Math.exp(0.25 * sigma * normal(r)) : base) });
  }
  return waits;
}

/** A body is a function from all waits to the reference set: pooled, per path, or per path with small paths merged. */
const BODIES = {
  pooled: (waits) => [waits],
  // Every path its own body, however small: the fragmentation case, kept so the table shows what it costs.
  perPath: (waits) => {
    const by = new Map();
    for (const w of waits) { if (!by.has(w.path)) by.set(w.path, []); by.get(w.path).push(w); }
    return [...by.values()];
  },
  // Paths at or above the floor are their own body; the smaller paths are pooled into one body. This is the variant the
  // peer's sweep says matters: it keeps between-path variance out of a large path's body without leaving a small path to be
  // tested against ten cases.
  bucketed: (waits, floor = 30) => {
    const by = new Map();
    for (const w of waits) { if (!by.has(w.path)) by.set(w.path, []); by.get(w.path).push(w); }
    const big = [...by.values()].filter((g) => g.length >= floor);
    const small = [...by.values()].filter((g) => g.length < floor).flat();
    return small.length ? [...big, small] : big;
  },
  // A borrowed neighbour: each path's body is its own waits plus those of the next larger path. Recorded because it was
  // proposed and because the peer's numbers say it is the worst of the four, so the table has to carry it.
  neighbour: (waits) => {
    const by = new Map();
    for (const w of waits) { if (!by.has(w.path)) by.set(w.path, []); by.get(w.path).push(w); }
    const paths = [...by.entries()].sort((a, b) => a[1].length - b[1].length);
    return paths.map(([, g], i) => (i + 1 < paths.length ? g.concat(paths[i + 1][1]) : g));
  },
};

/**
 * Candidate statistics. Each takes the waits of one step and a body, and returns the group (count, boundary) or null.
 * `minGroup` is a floor that may scale with n, so a rule cannot hide a real group by needing more cases than exist.
 */
const CANDIDATES = {
  // What runs today: complete separation between the group's fastest case and the body's slowest, plus the k ratio.
  current: (waits, bodyOf) => {
    for (const grp of bodyOf(waits)) {
      const body = sorted(grp.map((w) => w.ms));
      for (let i = 4; i < body.length - 2; i += 1) {
        const med = median(body.slice(0, i + 1));
        if (body[i] > 0 && body[i + 1] / body[i] >= 3 && body[i + 1] / med >= 2) {
          const above = waits.filter((w) => w.ms >= body[i + 1]);
          if (above.length >= 3) return { count: above.length, boundary: body[i + 1], ids: above.map((w) => w.caseId) };
        }
      }
    }
    return null;
  },
  // A body quantile instead of its maximum, so the body's own tail cannot set the reference.
  quantile: (waits, bodyOf) => {
    for (const grp of bodyOf(waits)) {
      const body = sorted(grp.map((w) => w.ms));
      for (let i = 4; i < body.length - 2; i += 1) {
        const ref = quant(body.slice(0, i + 1), 0.95);
        if (ref > 0 && body[i + 1] / ref >= 3) {
          const above = waits.filter((w) => w.ms >= body[i + 1]);
          if (above.length >= 3) return { count: above.length, boundary: body[i + 1], ids: above.map((w) => w.caseId) };
        }
      }
    }
    return null;
  },
  // The group's central tendency against the body's robust centre: a shifted bulk is found even when its fastest case is
  // not above the body's slowest. This is the statistic the evidence points at, and it is a candidate, not a decision.
  centre: (waits, bodyOf) => {
    for (const grp of bodyOf(waits)) {
      const body = sorted(grp.map((w) => w.ms));
      for (let i = 4; i < body.length - 2; i += 1) {
        const med = median(body.slice(0, i + 1));
        if (!(med > 0)) continue;
        const above = waits.filter((w) => w.ms >= body[i + 1]);
        if (above.length < 3) continue;
        const aboveMed = median(above.map((w) => w.ms));
        if (aboveMed / med >= 2 && body[i + 1] / med >= 1.5) return { count: above.length, boundary: body[i + 1], aboveMed, med, ids: above.map((w) => w.caseId) };
      }
    }
    return null;
  },
  // The k ratio alone: a single order statistic against the body's median. Included to show why it cannot stand alone.
  kOnly: (waits, bodyOf) => {
    for (const grp of bodyOf(waits)) {
      const body = sorted(grp.map((w) => w.ms));
      for (let i = 4; i < body.length - 2; i += 1) {
        const med = median(body.slice(0, i + 1));
        if (med > 0 && body[i + 1] / med >= 3) {
          const above = waits.filter((w) => w.ms >= body[i + 1]);
          if (above.length >= 3) return { count: above.length, boundary: body[i + 1], ids: above.map((w) => w.caseId) };
        }
      }
    }
    return null;
  },
};

// A group only counts as found when it is the planted group: at least half of the planted cases are in it, and at most a
// fifth of it is unplanted. Counting "a group was found" would credit a rule that fragments the body into many small
// groups, which is exactly what a per-path body does when the paths are small.
const cell = (cand, bodyName, size, sigma, multiple) => {
  let found = 0, invented = 0, other = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const plantedWaits = makeLog({ cases: size, sigma, multiple, share: SHARE, seed, planted: true });
    const plantedIds = new Set(plantedWaits.filter((w) => w.planted).map((w) => w.caseId));
    const clean = makeLog({ cases: size, sigma, multiple, share: SHARE, seed: seed + 1000, planted: false });
    const hit = CANDIDATES[cand](plantedWaits, BODIES[bodyName]);
    if (hit) {
      const inGroup = hit.ids.filter((id) => plantedIds.has(id)).length;
      if (inGroup >= 0.5 * plantedIds.size && inGroup >= 0.8 * hit.ids.length) found += 1; else other += 1;
    }
    if (CANDIDATES[cand](clean, BODIES[bodyName])) invented += 1;
  }
  return { recall: found / SEEDS, invented: invented / SEEDS, otherGroup: other / SEEDS };
};

const rows = [];
for (const cand of Object.keys(CANDIDATES)) for (const bodyName of Object.keys(BODIES)) for (const size of SIZES) for (const sigma of SIGMAS) for (const multiple of MULTIPLES) {
  const c = cell(cand, bodyName, size, sigma, multiple);
  rows.push({ candidate: cand, body: bodyName, size, sigma, multiple, ...c });
}
console.log('candidate'.padEnd(10) + 'body'.padEnd(12) + 'size'.padEnd(7) + 'sigma'.padEnd(7) + 'x'.padEnd(5) + 'recall'.padEnd(8) + 'invented'.padEnd(10) + 'wrongGroup');
for (const r of rows) console.log(r.candidate.padEnd(10) + r.body.padEnd(12) + String(r.size).padEnd(7) + String(r.sigma).padEnd(7) + String(r.multiple).padEnd(5) + r.recall.toFixed(3).padEnd(8) + r.invented.toFixed(3).padEnd(10) + r.otherGroup.toFixed(3));
const j = arg('json'); if (j) fs.writeFileSync(j, JSON.stringify({ sizes: SIZES, sigmas: SIGMAS, multiples: MULTIPLES, seeds: SEEDS, paths: PATHS, share: SHARE, rows }, null, 1));
