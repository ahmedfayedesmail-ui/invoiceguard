// Smallest V8 old-generation heap (MB) in which the whole job (bytes in, report out) completes. Real peak-heap measure and a memory-cap emulation:
// the job runs in a worker_thread with resourceLimits.maxOldGenerationSizeMb = X and X is bisected. Usage: node tools/bench/min-heap.mjs <rows> [profile] [loMB] [hiMB]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { synth } from './synth.js';
if (isMainThread) {
  const [rows, profile = 'mixed', lo0 = 24, hi0 = 4096] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4] ?? 24), Number(process.argv[5] ?? 4096)];
  const bytes = Buffer.from(synth(rows, profile));
  const trial = (mb) => new Promise((resolve) => { const t = performance.now(); const w = new Worker(new URL(import.meta.url), { workerData: { bytes }, resourceLimits: { maxOldGenerationSizeMb: mb, maxYoungGenerationSizeMb: 32 } });
    let ok = false; w.on('message', (m) => { if (m === 'ok') ok = true; }); w.on('error', () => {}); w.on('exit', () => resolve({ ok, ms: Math.round(performance.now() - t) })); });
  let lo = lo0, hi = hi0; const top = await trial(hi); if (!top.ok) { console.log(JSON.stringify({ rows, profile, minOldHeapMb: null, note: 'does not finish even at ' + hi + ' MB' })); process.exit(0); }
  while (hi - lo > Math.max(8, hi * 0.04)) { const mid = Math.round((lo + hi) / 2); (await trial(mid)).ok ? (hi = mid) : (lo = mid); }
  console.log(JSON.stringify({ rows, profile, fileMb: Math.round(bytes.length / 1e6), minOldHeapMb: hi, resolutionMb: hi - lo }));
} else {
  const { runJob } = await import('../../src/runtime/worker-core.js'); let r = false;
  await runJob(1, { settlements: [{ name: 'a', bytes: workerData.bytes }] }, (m) => { if (m.type === 'result') r = true; }); parentPort.postMessage(r ? 'ok' : 'fail');
}
