// One declared ingest cap, tested for real in its own process: a valid file AT the cap must parse (time, heap), one data line past it must be refused TOO_MANY_ROWS
// and a file 1 char over the byte cap must be refused TOO_LARGE. Usage: node caps-case.mjs <fee|declared|reimbursements|inventory_ledger|customer_returns|settlement> [at|over|bytes-over]
import os from 'node:os';
import { FEE_PREVIEW_COLUMNS, FEE_LIMITS, parseFeePreview } from '../../src/ingest/feepreview.js';
import { DECLARED_LIMITS, validateDeclared } from '../../src/ingest/declared.js';
import { REPORT_SPECS, parseReport } from '../../src/ingest/reports.js';
import { LIMITS, parseSettlement } from '../../src/ingest/settlement.js';
import { synth } from './synth.js';
const [kind, mode = 'at'] = process.argv.slice(2);
const val = (k, i) => ({ date: '2026-03-0' + (1 + i % 9), amount: String((i % 500) / 10 + 1), sint: String(i % 7 - 3), uint: String(1 + i % 5), str: 'V' + (i % 997) })[k] ?? 'V' + (i % 997);
let cap, parse, make;
if (kind === 'fee') { cap = FEE_LIMITS; parse = (t) => parseFeePreview(t); make = (n) => [FEE_PREVIEW_COLUMNS.join('\t'), ...Array.from({ length: n }, (_, i) => FEE_PREVIEW_COLUMNS.map((c) => /price|fee|side|weight/.test(c) ? String(1 + (i % 50) / 10) : /unit/.test(c) ? 'cm' : 'S' + (i % 100000)).join('\t'))].join('\n'); }
else if (kind === 'declared') { cap = DECLARED_LIMITS; parse = (t) => validateDeclared(t); make = (n) => ['sku\tlongest\tmedian\tshortest\tdimUnit\tweight\tweightUnit', ...Array.from({ length: n }, (_, i) => `SKU-${i}\t30\t20\t10\tcm\t0.5\tkg`)].join('\n'); }
else if (kind === 'settlement') { cap = LIMITS; parse = (t) => parseSettlement(t); make = (n) => synth(n, 'mixed'); }
else if (REPORT_SPECS[kind]) { const spec = REPORT_SPECS[kind]; cap = spec.limits; parse = (t) => parseReport(kind, t); const cols = Object.entries(spec.cols); make = (n) => [cols.map(([h]) => h).join('\t'), ...Array.from({ length: n }, (_, i) => cols.map(([, d]) => val(d.kind, i)).join('\t'))].join('\n'); }
else { console.error('unknown kind'); process.exit(2); }
const rows = mode === 'over' ? cap.maxRows + 1 : mode === 'at' ? cap.maxRows : 2;
let text = make(rows); if (mode === 'bytes-over') text = text + ' '.repeat(Math.max(0, cap.maxBytes + 1 - text.length));
const textMb = +(text.length / 1e6).toFixed(1), t0 = performance.now(); const r = parse(text); const ms = Math.round(performance.now() - t0);
const m = process.memoryUsage();
console.log(JSON.stringify({ kind, mode, capRows: cap.maxRows, capMb: cap.maxBytes / 1e6, dataLines: rows, textMb, ok: r.ok ?? !!r, error: r.error ?? null, rowsParsed: r.rows?.length ?? null, ms, heapUsedMb: Math.round(m.heapUsed / 1048576), rssMb: Math.round(m.rss / 1048576), message: r.ok ? undefined : String(r.message).slice(0, 110), machine: os.cpus()[0].model + ' x' + os.cpus().length + ', ' + Math.round(os.totalmem() / 1048576) + ' MB, node ' + process.version }));
