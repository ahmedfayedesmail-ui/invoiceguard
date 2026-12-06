// usage: node diff-compare.mjs base.json head.json  -> exits 1 if anything outside the allowed wording paths moved
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const a = JSON.parse(readFileSync(process.argv[2])), b = JSON.parse(readFileSync(process.argv[3]));
const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 12);
const paths = new Map();
function walk(x, y, p, name) { if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === 'object' && typeof y === 'object' && Array.isArray(x) === Array.isArray(y) && (!Array.isArray(x) || x.length === y.length)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p + '.' + (Array.isArray(x) ? '[]' : k), name); return; }
  const e = paths.get(p) ?? { n: 0, cases: new Set() }; e.n++; e.cases.add(name); paths.set(p, e); }
const stat = { cases: 0, same: 0, mdChanged: 0, csvChanged: 0, evChanged: 0, reportChanged: 0, onlyKeys: new Set() };
for (const k of Object.keys(a)) { stat.cases++; const x = a[k], y = b[k]; if (!y) { console.log('MISSING', k); process.exitCode = 1; continue; }
  if (x.kind) { if (JSON.stringify(x) !== JSON.stringify(y)) { console.log('REFUSAL CHANGED', k); process.exitCode = 1; } continue; }
  if (x.csv !== y.csv) { stat.csvChanged++; console.log('CSV CHANGED', k); process.exitCode = 1; }
  if (x.evidence !== y.evidence) { stat.evChanged++; console.log('EVIDENCE CHANGED', k); process.exitCode = 1; }
  if (x.md !== y.md) stat.mdChanged++;
  if (JSON.stringify(x.report) !== JSON.stringify(y.report)) { stat.reportChanged++; walk(x.report, y.report, '', k); } else stat.same++; }
const ALLOWED = [/^(\.health)?\.coverage\.perRule\.\[\]\.limits(\.\[\])?$/, /^(\.health)?\.unchecked\.\[\]\.reason$/, /^\.unchecked\.\[\]\.reason$/];
console.log(JSON.stringify({ ...stat, onlyKeys: undefined }));
for (const [p, e] of [...paths].sort()) { const ok = ALLOWED.some((r) => r.test(p)); console.log((ok ? 'wording ' : 'OTHER   ') + p, e.n, 'diffs in', e.cases.size, 'cases'); if (!ok) process.exitCode = 1; }
