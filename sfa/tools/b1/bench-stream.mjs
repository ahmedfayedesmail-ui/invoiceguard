// Wall time and peak RSS of one run, in its own process. SYNTHETIC files only. Prints one JSON line.
// Usage: node [--max-old-space-size=N] tools/b1/bench-stream.mjs <file> <mode: stream-parse|stream-audit|ref-audit> [chunkBytes] [--json-out path]
import { openSync, readSync, fstatSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runAuditStream, runAudit, decodeBytes } from '../../src/index.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
const [file, mode, chunkArg] = [process.argv[2], process.argv[3], Number(process.argv[4]) || (1 << 20)];
const jo = process.argv.indexOf('--json-out'); const jsonOut = jo > 0 ? process.argv[jo + 1] : null;
const fileSource = (path, chunk) => { const size = fstatSync(openSync(path, 'r')).size; return { kind: 'bytes', byteLength: size, chunks: function* () { const fd = openSync(path, 'r'); const buf = Buffer.allocUnsafe(chunk); let n; while ((n = readSync(fd, buf, 0, chunk, null)) > 0) yield new Uint8Array(buf.subarray(0, n)); } }; };
const mb = (b) => Math.round(b / 1048576); const t0 = performance.now(); const out = { file, mode, chunkBytes: chunkArg };
let report = null;
try {
  if (mode === 'stream-parse') { const r = await parseSettlementStream(fileSource(file, chunkArg)); out.ok = r.ok; out.rows = r.rows?.length; out.error = r.error; out.accounting = r.streaming?.accounting; }
  else if (mode === 'stream-audit') { report = await runAuditStream({ settlementSources: [{ name: 'a', source: fileSource(file, chunkArg) }] }, {}, {}, process.env.B1_NO_BUDGET ? { heapBudget: Infinity } : {}); out.ok = report.ok; out.error = report.error; out.rows = report.coverage?.rowsUsed; out.findings = report.findings?.length; }
  else if (mode === 'ref-audit') { const d = decodeBytes(readFileSync(file)); report = runAudit({ settlements: [d.text] }, {}); out.ok = report.ok; out.error = report.error; out.message = report.message?.slice(0, 160); out.rows = report.coverage?.rowsUsed; out.findings = report.findings?.length; }
} catch (e) { out.crash = String(e?.message ?? e).slice(0, 200); }
out.wallMs = Math.round(performance.now() - t0); out.peakRssMb = mb(process.resourceUsage().maxRSS * 1024); out.node = process.version;
if (report && jsonOut) { const j = JSON.stringify(report); writeFileSync(jsonOut, j); out.reportSha256 = createHash('sha256').update(j).digest('hex').slice(0, 16); out.reportBytes = j.length; }
console.log(JSON.stringify(out));
