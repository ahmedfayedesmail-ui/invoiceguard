// Workspace benchmark on generated .sfaws files. Usage: node tools/b2/bench-workspace.mjs file.sfaws [file2 ...]
// Reports counts first (entries read, snapshots parsed: deterministic) and times second (informational, one machine, not asserted as absolute).
import { readFileSync } from 'node:fs';
import { openWorkspace } from '../../src/workspace/workspace.js';
for (const f of process.argv.slice(2)) {
  const bytes = new Uint8Array(readFileSync(f)); global.gc?.(); const h0 = process.memoryUsage().heapUsed;
  const t0 = performance.now(); const ws = await openWorkspace(bytes); const tOpen = performance.now() - t0;
  const t1 = performance.now(); const recs = ws.list(); const q = recs.flatMap((r) => r.open.filter((i) => i.cur === 'EUR' && i.st !== 'estimate_only')).sort((a, b) => (b.minor ?? -1) - (a.minor ?? -1)).slice(0, 3); const tQueue = performance.now() - t1;
  const afterOpen = { ...ws.stats };
  const t2 = performance.now(); await ws.periods(recs[7 % recs.length].id); const tClient = performance.now() - t2;
  const t3 = performance.now(); const pr = await ws.periods(recs[3].id); await ws.period(recs[3].id, pr[pr.length - 1].id); const tPeriod = performance.now() - t3;
  const t4 = performance.now(); const v = await ws.verify(); const tVerify = performance.now() - t4;
  const s = ws.sizeReport(); const per = s.perClient.map((x) => x.bytes).sort((a, b) => a - b);
  console.log(JSON.stringify({ file: f.split('/').pop(), clients: recs.length, fileBytes: bytes.length, entries: s.entries, perClientBytes: { min: per[0], median: per[per.length >> 1], max: per[per.length - 1] }, statsAfterOpen: afterOpen, openMs: +tOpen.toFixed(1), queueTop3Ms: +tQueue.toFixed(2), firstClientMs: +tClient.toFixed(1), firstPeriodMs: +tPeriod.toFixed(1), verifyAllMs: +tVerify.toFixed(0), verifyOk: v.ok, heapMBAfterOpen: +((process.memoryUsage().heapUsed - h0) / 1e6).toFixed(1), top3: q.length }));
}
