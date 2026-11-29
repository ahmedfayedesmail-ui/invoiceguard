// Findings-heavy export, in its own process: audit a 'manyFindings' file then build the export bundle (the zip contents). Prints time, findings, bundle bytes and heap.
// Usage: node [--max-old-space-size=MB] bundle-case.mjs <rows> ; bisect the smallest heap with tools/bench/bundle-minheap.sh. Runs on whatever tree it is placed in.
import { synth } from './synth.js'; import { runAudit } from '../../src/index.js'; import * as R from '../../src/report/index.js';
const n = Number(process.argv[2]); const text = synth(n, 'manyFindings'); const t0 = performance.now(); const r = runAudit({ settlements: [text] }); const auditMs = Math.round(performance.now() - t0);
const t1 = performance.now(); const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' }); const bundleMs = Math.round(performance.now() - t1);
const size = b.files.reduce((a, x) => a + x.bytes.length, 0);
console.log(JSON.stringify({ rows: n, fileMb: +(text.length / 1e6).toFixed(1), findings: r.findings.length, auditMs, bundleMs, bundleFiles: b.files.length, bundleMb: +(size / 1e6).toFixed(1), heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1048576), rssMb: Math.round(process.memoryUsage().rss / 1048576) }));
