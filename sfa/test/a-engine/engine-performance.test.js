// ENGINE PERFORMANCE GATE. The 10,000-case analysis time existed only as a number in a report, so nothing stopped it
// regressing and nobody could re-run it from a commit. This test measures it from the tree and fails loudly on regression.
// It asserts a ceiling, not a target: the ceiling is generous enough not to flake on a loaded box and tight enough to
// catch an order-of-magnitude regression, which is the failure the separation scan's per-candidate prefix median invites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseLog } from '../../web/app/model/finding.js';

const H = 3600000;
const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const normal = (r) => { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

/** A deterministic 10,000-case log: four activities in a chain, one minority group, nothing else. */
function log10k() {
  const r = rng(20261206), events = [], start = Date.UTC(2026, 8, 1, 8, 0, 0);
  let line = 0;
  for (let i = 0; i < 10000; i += 1) {
    const caseId = 'C' + i;
    let t = start + Math.floor(r() * 45 * 24 * H);
    const slow = i % 20 === 0 ? 12 : 1;
    const push = (activity) => events.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: ++line, settlementId: 'PERF' }, synthetic: true });
    push('Intake'); t += H; push('Review'); t += Math.round(4 * H * slow * Math.exp(1.0 * normal(r))); push('Approve'); t += H; push('Close');
  }
  return { meta: { origin: 'synthetic', label: 'performance gate', processId: 'perf', processName: 'performance gate' }, events };
}

test('analysing 10,000 cases stays under the ceiling', () => {
  const log = log10k();
  const started = Date.now();
  const out = analyseLog(log, { environment: 'sample', process: 'performance gate' });
  const ms = Date.now() - started;
  assert.ok(out && Array.isArray(out.findings), 'analyseLog returns findings');
  assert.ok(ms < 30000, 'analyseLog over 10,000 cases took ' + ms + ' ms, over the 30,000 ms ceiling (measured 8,386 ms on the 245a7a8 base)');
  console.log('# 10,000 cases analysed in ' + ms + ' ms (ceiling 30,000 ms)');
});
