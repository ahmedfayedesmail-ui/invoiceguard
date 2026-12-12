// Deterministic fingerprint of an export bundle: sha256 per file and overall, for before/after equality checks. Usage: node bundle-hash.mjs <rows|file.json> [profile]
// Inputs: a synth profile (default manyFindings) or a JSON file { settlements:[text...], feePreview?, declared? }. Prints one JSON line.
import { createHash } from 'node:crypto'; import { readFileSync } from 'node:fs';
import { synth } from './synth.js'; import { runAudit } from '../../src/index.js'; import * as R from '../../src/report/index.js';
const arg = process.argv[2], profile = process.argv[3] ?? 'manyFindings';
const input = /^\d+$/.test(arg) ? { settlements: [synth(Number(arg), profile)] } : JSON.parse(readFileSync(arg, 'utf8'));
const r = runAudit(input); const t0 = performance.now();
const b = await R.buildBundle(r, { book: new R.SourceBook(input.settlements.map((text, i) => ({ source: 'settlement', fileName: 'n' + i, text }))), generatedAt: '2026-11-29T05:00:00.000Z' });
const ms = Math.round(performance.now() - t0); const h = (x) => createHash('sha256').update(x).digest('hex');
const files = Object.fromEntries(b.files.map((f) => [f.name, h(f.bytes)])); const all = h(JSON.stringify(Object.entries(files).sort()));
console.log(JSON.stringify({ input: arg, findings: r.findings.length, bundleMs: ms, files: b.files.length, bundleBytes: b.files.reduce((a, f) => a + f.bytes.length, 0), overall: all.slice(0, 16), perFile: process.env.PERFILE ? files : undefined }));
