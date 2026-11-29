// One benchmark case in its own process (clean memory). Usage: node bench-case.mjs <rows> <profile> [mode]
// Prints one JSON line. mode is recorded only (runAudit is the one engine entry point today).
import { synth } from './synth.js';
import { parseSettlement } from '../../src/parse.js';
import * as engine from '../../src/engine.js';
const [rows, profile, mode = 'sync'] = [Number(process.argv[2]), process.argv[3], process.argv[4]];
const text = synth(rows, profile);
const mb = text.length / 1e6;
const t0 = performance.now(); const pr = parseSettlement(text, { maxRows: 5_000_000 }); const parseMs = performance.now() - t0;
const parsedRows = pr.ok ? pr.rows.length : 0;
// event-loop lag monitor: how late does a 10 ms timer fire?
let maxLag = 0, last = performance.now(); const mon = setInterval(() => { const n = performance.now(); maxLag = Math.max(maxLag, n - last - 10); last = n; }, 10);
await new Promise((r) => setTimeout(r, 30)); maxLag = 0; last = performance.now();
const t1 = performance.now(); let r, progress = 0;
r = engine.runAudit({ settlements: [text] }, { maxRows: 5_000_000 });
const auditMs = performance.now() - t1; await new Promise((r) => setTimeout(r, 20)); clearInterval(mon);
const ru = process.resourceUsage();
console.log(JSON.stringify({ rows, profile, mode, mb: +mb.toFixed(1), parsedRows, parseMs: Math.round(parseMs), auditMs: Math.round(auditMs), maxLagMs: Math.round(maxLag), peakRssMb: Math.round(ru.maxRSS / 1024), findings: r.findings?.length, ok: r.ok, progressEvents: progress }));
