#!/usr/bin/env node
// The real fixtures, under each candidate body, before any mechanism is built. The question it answers: does a quantile
// body fix the 10,000-case fixture on its own, without a rework rule? If it does, one mechanism beats two.
// A step passes a candidate when the scan finds a boundary whose lowest wait above is at least G times the candidate
// reference of the body below and at least k times that body's median, with at least MIN_ABOVE waits above it.
// Usage: node tools/sweep/fixture-candidates.mjs <fixtures-dir> [--process-library]
import fs from 'node:fs';
import { stepWaits, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE } from '../../web/app/model/finding.js';
import { discoverProcess } from '../../web/app/model/process-graph.js';

const DIR = process.argv[2];
const withLibrary = process.argv.includes('--process-library');
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const median = (xs) => { const s = sorted(xs), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const quant = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];

/** A body candidate turns the waits at or below a boundary into the reference value the gate divides by. */
const BODIES = {
  max: (below) => below[below.length - 1],
  q95: (below) => quant(below, 0.95),
  q90: (below) => quant(below, 0.90),
};
/** A case went back when it has the same activity twice. Used only to build a body, never to drop a case from the finding. */
function reworkCases(log) {
  const seen = new Map();
  for (const e of log.events) { const k = e.caseId + '\u0000' + e.activity; seen.set(k, (seen.get(k) || 0) + 1); }
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k.split('\u0000')[0]));
}
function gate(waits, bodyName, cleanIds) {
  const all = sorted(waits.map((w) => w.ms));
  const ref = sorted(waits.filter((w) => !cleanIds || !cleanIds.has(w.caseId)).map((w) => w.ms));
  if (ref.length < MIN_BODY + MIN_ABOVE) return null;
  for (let i = MIN_BODY - 1; i < ref.length - MIN_ABOVE; i += 1) {
    const below = ref.slice(0, i + 1);
    const r = BODIES[bodyName](below);
    const med = median(below);
    if (!(r > 0) || !(med > 0)) continue;
    if (ref[i + 1] / r >= SEPARATION_G && ref[i + 1] / med >= SEPARATION_K) {
      const above = all.filter((ms) => ms >= ref[i + 1]);
      return { boundary: ref[i + 1], count: above.length, of: all.length, separation: Number((ref[i + 1] / r).toFixed(2)) };
    }
  }
  return null;
}
function report(label, log, { withCleanBody = false } = {}) {
  const graph = discoverProcess(log, { activityCut: 999 });
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = stepWaits(log, allowed);
  const clean = withCleanBody ? reworkCases(log) : null;
  const rows = [];
  for (const [, st] of steps) {
    if (st.waits.length < MIN_BODY + MIN_ABOVE) continue;
    const line = { step: st.from + ' -> ' + st.to, n: st.waits.length };
    let any = false;
    for (const b of Object.keys(BODIES)) { line[b] = gate(st.waits, b, null); if (line[b]) any = true; }
    if (clean) { line.maxCleanBody = gate(st.waits, 'max', clean); line.q95CleanBody = gate(st.waits, 'q95', clean); if (line.q95CleanBody) any = true; }
    if (any) rows.push(line);
  }
  return { label, rows };
}
const out = [];
if (DIR) {
  for (const tf of fs.readdirSync(DIR).filter((f) => f.includes('.truth-')).sort()) {
    const base = tf.replace(/\.truth-.*\.json$/, '');
    const name = base.replace(/^\d+-/, '');
    const evFile = fs.readdirSync(DIR).find((f) => f.includes(name + '.events') && f.endsWith('.csv'));
    const [head, ...rows] = fs.readFileSync(DIR + '/' + evFile, 'utf8').trim().split(/\r?\n/);
    const cols = head.split(',');
    const events = rows.map((r, i) => { const c = r.split(','); const o = {}; cols.forEach((k, j) => { o[k] = c[j]; }); return { caseId: o.case_id, activity: o.activity, timestamp: Date.parse(o.timestamp), precision: 'time', actor: o.resource || null, source: { file: 0, line: i + 2 } }; });
    out.push(report(base, { meta: { processId: name }, events }, { withCleanBody: true }));
  }
}
if (withLibrary) {
  const { PROCESSES, processLog } = await import('../../web/app/model/process-library.js');
  for (const p of PROCESSES) out.push(report('sample:' + p.id, processLog(p.id), { withCleanBody: true }));
}
for (const r of out) {
  const hits = r.rows.map((x) => x.step + ' n=' + x.n + ' ' + ['max', 'q95', 'q90', 'maxCleanBody', 'q95CleanBody'].filter((k) => x[k]).map((k) => k + ':' + x[k].count + '/' + x[k].of + ' sep ' + x[k].separation).join('  '));
  console.log(r.label.padEnd(42) + (hits.length ? hits.join(' | ') : 'no step passes any candidate'));
}
