// One-command gate for SFA. Usage: node tools/gate.mjs [--out DIR] [--only a,b] [--mutations LO HI]
// Stages, in order: tree facts, mutation integrity, money smoke, golden reproducibility, every test directory under test/, the v1 root tests.
// Output: a table on stdout, DIR/summary.json and one DIR/<stage>.log per stage. Exit code 1 if any stage failed. Deferred (todo) tests are counted apart from passes.
// Rule: run it on a clean tree and run nothing else in the same sandbox at the same time; parallel jobs corrupt browser tests.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = opt('--out') || join('/tmp', 'sfa-gate-' + Date.now());
const only = opt('--only')?.split(',');
const mi = args.indexOf('--mutations'); const mrange = mi >= 0 ? [args[mi + 1], args[mi + 2]] : null;
mkdirSync(OUT, { recursive: true });
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (...a) => sh('git', a).stdout.trim();
const facts = { node: process.version, head: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), rulepack: git('rev-parse', 'HEAD:sfa/src/rulepack.js'), dirty: git('status', '--porcelain') !== '' };
const rows = []; let failed = 0;
const record = (stage, r, extra = {}) => { writeFileSync(join(OUT, stage.replace(/\//g, '-') + '.log'), (r.stdout || '') + (r.stderr || '')); const row = { stage, ok: r.status === 0, ...extra }; if (!row.ok) failed++; rows.push(row); console.log((row.ok ? 'ok   ' : 'FAIL ') + stage.padEnd(22) + JSON.stringify(extra)); };
const want = (s) => !only || only.includes(s);
if (want('integrity')) { const r = sh('node', ['tools/mutate.mjs', '--check']); record('integrity', r, { detail: (r.stdout || '').trim().split('\n').pop() }); }
if (want('smoke')) { const r = sh('node', ['tools/money-smoke.mjs']); record('money-smoke', r, { detail: (r.stdout || '').trim().slice(0, 160) }); }
if (want('golden')) { const r = sh('node', ['tools/golden-check.mjs']); record('golden-repro', r, { detail: (r.stdout || '').trim().slice(0, 300) }); }
if (mrange) { const r = sh('node', ['tools/mutate.mjs', mrange[0], mrange[1]], { timeout: 3600e3 }); record('mutations-' + mrange.join('-'), r, { detail: (r.stdout || '').trim().split('\n').slice(-3).join(' | ').slice(0, 300) }); }
const dirs = readdirSync(join(ROOT, 'test')).filter((n) => statSync(join(ROOT, 'test', n)).isDirectory()).sort();
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.test.js') ? [p] : []; }).sort();
for (const d of dirs) { if (!want(d)) continue; const files = walk(join(ROOT, 'test', d)); const r = sh('node', ['--test', '--no-warnings', ...files]); const c = (k) => Number(new RegExp("^# " + k + " (\\d+)", "m").exec(r.stdout || '')?.[1] ?? NaN); record('test/' + d, r, { pass: c('pass'), fail: c('fail'), todo: c('todo') }); }
if (want('v1')) { const files = readdirSync(join(ROOT, 'test')).filter((n) => n.endsWith('.test.js')).map((n) => join(ROOT, 'test', n)); const r = sh('node', ['--test', '--no-warnings', ...files]); const c = (k) => Number((new RegExp('^# ' + k + ' (\\d+)', 'm')).exec(r.stdout || '')?.[1] ?? NaN); record('v1-root', r, { pass: c('pass'), fail: c('fail'), todo: c('todo') }); }
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ facts, rows, failed }, null, 1));
console.log(JSON.stringify(facts)); console.log(failed ? `GATE RED: ${failed} stage(s) failed` : 'GATE GREEN'); if (facts.dirty) console.log('WARNING: working tree is dirty, this result is not a result for the commit');
process.exit(failed ? 1 : 0);
