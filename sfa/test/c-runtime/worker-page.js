// Test page script (served under the same CSP as web/index.html). Drives the runtime client the way the page will.
import { createRunner } from '../../src/runtime/client.js';
import { synth } from '../../tools/bench/synth.js';
const runner = createRunner({ workerUrl: new URL('../../web/worker/audit.worker.js', import.meta.url) });
const enc = new TextEncoder();
const lagMonitor = () => { let max = 0, last = performance.now(); const id = setInterval(() => { const n = performance.now(); max = Math.max(max, n - last - 20); last = n; }, 20); return () => { clearInterval(id); return Math.round(max); }; };
const cache = {}; window.__prep = (rows, profile) => { cache[rows + profile] = enc.encode(synth(rows, profile)); return cache[rows + profile].length; };
window.__ready = true;
window.__run = async (rows, profile, { cancelAfterMs, forceInline } = {}) => {
  const bytes = (cache[rows + profile] ? cache[rows + profile].slice() : enc.encode(synth(rows, profile))).buffer; const stages = []; const stop = lagMonitor();
  const t0 = performance.now(); const h = runner.start({ settlements: [{ name: 'synthetic.txt', bytes }] }, { onProgress: (p) => stages.push(p.stage), forceInline });
  if (cancelAfterMs != null) setTimeout(() => { window.__cancelAt = performance.now(); h.cancel(); }, cancelAfterMs);
  const r = await h.promise; const done = performance.now();
  return { ok: r.ok, via: r.via, code: r.code, message: r.message, findings: r.report?.findings.length, ms: Math.round(done - t0), cancelMs: window.__cancelAt ? Math.round(done - window.__cancelAt) : null, maxLagMs: stop(), stages: [...new Set(stages)] };
};
