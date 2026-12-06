#!/usr/bin/env node
// The false-group rate of the shipped separation rule on clean lognormal waits, at each step size.
// The shipped separationAt recomputes a prefix median by slicing and sorting for every candidate, which is O(n^2 log n)
// and does not finish at 10,000 waits. This file computes the same scan with an incremental prefix median in O(n log n),
// and proves it identical to the shipped function on random arrays before it reports any rate.
//
// Usage: node tools/sweep/false-rate.mjs [--sizes 240,1000,10000] [--sigmas 1.0,1.25] [--trials 500]
import { separationAt, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE } from '../../web/app/model/finding.js';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SIZES = arg('sizes', '240,1000,10000').split(',').map(Number);
const SIGMAS = arg('sigmas', '1.0,1.25').split(',').map(Number);
const TRIALS = Number(arg('trials', 500));
const H = 3600000;

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

/** The shipped scan, with the prefix median maintained instead of recomputed. Same boundaries, same ratios, same order. */
function fastScan(w) {
  const n = w.length;
  if (n < MIN_BODY + MIN_ABOVE) return null;
  const lo = [], hi = []; // lo is a max-heap by value, hi a min-heap; lo holds the lower half
  const push = (heap, v, isMax) => { heap.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; const better = isMax ? heap[i] > heap[p] : heap[i] < heap[p]; if (!better) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
  const pop = (heap, isMax) => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let b = i; if (l < heap.length && (isMax ? heap[l] > heap[b] : heap[l] < heap[b])) b = l; if (r < heap.length && (isMax ? heap[r] > heap[b] : heap[r] < heap[b])) b = r; if (b === i) break; [heap[i], heap[b]] = [heap[b], heap[i]]; i = b; } } return top; };
  const medOf = () => { const nlo = lo.length, nhi = hi.length; if (nlo === nhi) return Math.round((lo[0] + hi[0]) / 2); return nlo > nhi ? lo[0] : hi[0]; };
  const add = (v) => { if (!lo.length || v <= lo[0]) push(lo, v, true); else push(hi, v, false); if (lo.length > hi.length + 1) push(hi, pop(lo, true), false); else if (hi.length > lo.length) push(lo, pop(hi, false), true); };
  let best = null;
  for (let i = 0; i < n - 1; i += 1) {
    add(w[i]);
    if (i < MIN_BODY - 1) continue;
    if (i >= n - MIN_ABOVE) break;
    const med = medOf();
    const sep = w[i] > 0 ? w[i + 1] / w[i] : Infinity;
    const mat = med > 0 ? w[i + 1] / med : Infinity;
    if (sep >= SEPARATION_G && mat >= SEPARATION_K) { const c = { boundary: w[i + 1], separation: sep, aboveCount: n - (i + 1) }; if (!best || sep > best.separation || (sep === best.separation && c.aboveCount > best.aboveCount)) best = c; }
  }
  return best;
}

// Proof that the fast scan is the shipped scan: same verdict and same boundary on random arrays.
const vr = rng(424242);
let agree = 0, checked = 0;
for (let t = 0; t < 300; t += 1) {
  const n = 8 + Math.floor(vr() * 400);
  const sigma = 0.5 + vr() * 1.2;
  const w = Array.from({ length: n }, () => Math.round(4 * H * Math.exp(sigma * normal(vr)))).sort((a, b) => a - b);
  const a = separationAt(w), b = fastScan(w);
  checked += 1;
  if ((a === null && b === null) || (a && b && a.boundary === b.boundary && Math.abs(a.separation - b.separation) < 1e-12)) agree += 1;
}
console.log('instrument check: fast scan agrees with the shipped separationAt on ' + agree + ' of ' + checked + ' random arrays');
if (agree !== checked) { console.log('instrument does not match the shipped rule; no rates reported'); process.exit(1); }

console.log('waits'.padEnd(8) + 'sigma'.padEnd(7) + 'groups'.padEnd(10) + 'rate');
for (const sigma of SIGMAS) for (const n of SIZES) {
  const r = rng(n * 31 + Math.round(sigma * 100));
  let fired = 0;
  for (let t = 0; t < TRIALS; t += 1) {
    const w = Array.from({ length: n }, () => Math.round(4 * H * Math.exp(sigma * normal(r)))).sort((a, b) => a - b);
    if (fastScan(w)) fired += 1;
  }
  console.log(String(n).padEnd(8) + String(sigma).padEnd(7) + (fired + '/' + TRIALS).padEnd(10) + (fired / TRIALS).toFixed(4));
}
