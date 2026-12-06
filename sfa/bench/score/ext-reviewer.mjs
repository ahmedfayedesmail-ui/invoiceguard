// Scores the external repo prathamk11/amazon-settlement-reviewer from its cached findings (bench/ext/run_settlement_reviewer.py).
// It is a single-settlement overview tool with no per-SKU fee-change, referral, duplicate-amount or multi-period logic, so it is NOT force-fitted into
// T1/T3/T4. Scored only where its own output speaks to the task: T6 (arithmetic check / parse problems) and T8 (does it raise review-grade flags on clients with nothing seeded).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../lib/common.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SET = arg('set', 'bench/out/shared'); const T6 = arg('t6', 'bench/out/t6'); const cache = JSON.parse(readFileSync(arg('cache', 'bench/out/ext-reviewer.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(SET, 'truth/truth.json'), 'utf8')); const t6 = JSON.parse(readFileSync(join(T6, 'truth/t6.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(SET, 'inputs/manifest.json'), 'utf8'));
const get = (p) => cache.files[sha256(readFileSync(p, 'latin1' === 'x' ? 'latin1' : 'utf8'))] ?? cache.files[require_hash(p)];
import { createHash } from 'node:crypto';
function require_hash(p) { return createHash('sha256').update(readFileSync(p)).digest('hex'); }
const warns = (r) => !r.ok || r.problems.length > 0 || r.findings.some((f) => f.category === 'Settlement Arithmetic');
// T6
let harmful = 0, warned = 0, benign = 0, falseAlarm = 0; const t6rows = [];
for (const c of t6.cases) { const r = cache.files[require_hash(join(T6, 'inputs', c.id, 'p4.tsv'))]; const w = r ? warns(r) : null; t6rows.push([c.id, c.harmful, w]); if (c.harmful) { harmful++; if (w) warned++; } else { benign++; if (w) falseAlarm++; } }
// T8: clients with nothing seeded
const g = { clean: { n: 0, flagged: 0, files: 0, flaggedFiles: 0 }, decoy: { n: 0, flagged: 0, files: 0, flaggedFiles: 0 } };
for (const c of manifest.clients) { const k = truth.clients[c.id].kind; if (k === 'issues') continue; g[k].n++; let any = false; for (const m of c.markets) for (const f of m.files) { const r = cache.files[require_hash(join(SET, 'inputs', f))]; g[k].files++; const flag = r.findings.some((x) => x.category === 'Unusual Transaction'); if (flag) { g[k].flaggedFiles++; any = true; } } if (any) g[k].flagged++; }
const cats = {}; for (const r of Object.values(cache.files)) for (const f of r.findings) cats[f.category] = (cats[f.category] || 0) + 1;
console.log(JSON.stringify({ arm: 'ext:amazon-settlement-reviewer', repoCommit: cache.commit, T1_T3_T4: 'NOT RUN (tool has no per-SKU/periodic logic; not force-fitted)', T6: { harmful, warned, benign, falseAlarm, rows: t6rows }, T8: g, findingsByCategory: cats }, null, 1));
