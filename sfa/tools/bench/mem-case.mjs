// Memory per phase in one process. Usage: node --expose-gc tools/bench/mem-case.mjs <rows> <profile> <phase>
// phase: text (synthesised file only) | parse (+ parseSettlement) | audit (+ full runAudit, report kept) | job (runJob from bytes, as the Worker does)
// Prints one JSON line: retained heap after GC (MB) and the process peak RSS (MB). Peak RSS includes the synthesis cost, which `text` isolates.
import { synth } from './synth.js';
import { parseSettlement, runAudit } from '../../src/index.js';
import { runJob } from '../../src/runtime/worker-core.js';
const [rows, profile, phase] = [Number(process.argv[2]), process.argv[3] ?? 'mixed', process.argv[4] ?? 'audit'];
const mb = (b) => Math.round(b / 1048576); const heap = () => { globalThis.gc(); return mb(process.memoryUsage().heapUsed); };
let text = synth(rows, profile); const fileMb = Math.round(text.length / 1e6); const h0 = heap(); let h1 = null, h2 = null, keep;
if (phase === 'job') { const bytes = Buffer.from(text); text = null; globalThis.gc(); const base = heap(); let peak = 0, report; const t = performance.now();
  await runJob(1, { settlements: [{ name: 'a', bytes }] }, (m) => { if (m.type === 'result') report = m.report; peak = Math.max(peak, mb(process.memoryUsage().heapUsed)); });
  console.log(JSON.stringify({ rows, profile, phase, fileMb, heapBeforeMb: base, heapAfterMb: heap(), heapSampledPeakMb: peak, peakRssMb: mb(process.resourceUsage().maxRSS * 1024), ms: Math.round(performance.now() - t), ok: !!report })); process.exit(0); }
if (phase !== 'text') { keep = parseSettlement(text, { maxRows: 5e6 }); h1 = heap(); }
if (phase === 'audit') { text = null; keep = null; globalThis.gc(); const hb = heap(); const r = runAudit({ settlements: [synth(rows, profile)] }, { maxRows: 5e6 }); h2 = heap(); keep = r; void hb; }
console.log(JSON.stringify({ rows, profile, phase, fileMb, heapTextMb: h0, heapAfterParseMb: h1, heapAfterAuditMb: h2, peakRssMb: mb(process.resourceUsage().maxRSS * 1024) }));
