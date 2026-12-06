#!/usr/bin/env node
// Clean twins of the five sample processes. The sample library plants a slow step, a minority group and a loop in every
// process, so a finding on it may be a planted fault or an artefact and the table alone cannot say which. The twin is the
// same process, the same case count and the same seed with those three plantings removed: any finding on a twin is invented
// by construction, so no judgement call is needed.
//
// Usage: node tools/sweep/clean-twins.mjs [--bodies max,q95,q90]
import { PROCESSES, processById, processLog } from '../../web/app/model/process-library.js';
import { stepWaits, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE } from '../../web/app/model/finding.js';
import { discoverProcess } from '../../web/app/model/process-graph.js';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const BODIES = arg('bodies', 'max,q95,q90').split(',');
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const median = (xs) => { const s = sorted(xs), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const quant = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
const REF = { max: (b) => b[b.length - 1], q95: (b) => quant(b, 0.95), q90: (b) => quant(b, 0.90) };

function findingsFor(log) {
  const graph = discoverProcess(log, { activityCut: 999 });
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = stepWaits(log, allowed);
  const out = {};
  for (const name of BODIES) out[name] = [];
  for (const [, st] of steps) {
    if (st.waits.length < MIN_BODY + MIN_ABOVE) continue;
    const w = sorted(st.waits.map((x) => x.ms));
    for (const name of BODIES) {
      for (let i = MIN_BODY - 1; i < w.length - MIN_ABOVE; i += 1) {
        const below = w.slice(0, i + 1);
        const r = REF[name](below);
        const med = median(below);
        if (!(r > 0) || !(med > 0)) continue;
        if (w[i + 1] / r >= SEPARATION_G && w[i + 1] / med >= SEPARATION_K) {
          const above = w.filter((ms) => ms >= w[i + 1]).length;
          out[name].push({ step: st.from + ' -> ' + st.to, count: above, of: w.length, separation: Number((w[i + 1] / r).toFixed(2)) });
          break;
        }
      }
    }
  }
  return out;
}

/** The twin: the same spec with the slow step, the minority group and the loop removed, restored afterwards. */
function twinLog(id) {
  const spec = processById(id);
  const saved = { slow: spec.slow, minority: spec.minority, loop: spec.loop };
  delete spec.slow; delete spec.minority; delete spec.loop;
  try { return processLog(id); } finally { Object.assign(spec, saved); }
}

const rows = [];
for (const spec of PROCESSES) {
  const original = findingsFor(processLog(spec.id));
  const twin = findingsFor(twinLog(spec.id));
  for (const name of BODIES) rows.push({ process: spec.id, body: name, original: original[name], twin: twin[name] });
}
const fmt = (xs) => (xs.length ? xs.map((x) => x.step + ' ' + x.count + '/' + x.of + ' sep ' + x.separation).join(' ; ') : '-');
console.log('process'.padEnd(20) + 'body'.padEnd(6) + 'on the sample (planted faults present)'.padEnd(60) + 'on the clean twin (anything here is invented)');
for (const r of rows) console.log(r.process.padEnd(20) + r.body.padEnd(6) + fmt(r.original).padEnd(60) + fmt(r.twin));
const invented = (body) => rows.filter((r) => r.body === body).reduce((n, r) => n + r.twin.length, 0);
console.log(JSON.stringify({ inventedOnCleanTwins: Object.fromEntries(BODIES.map((b) => [b, invented(b)])), findingsOnSamples: Object.fromEntries(BODIES.map((b) => [b, rows.filter((r) => r.body === b).reduce((n, r) => n + r.original.length, 0)])) }));
