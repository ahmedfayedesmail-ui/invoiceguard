// Resumable, early-exit mutation runner (QA oracle workstream). Same manifests, same anchor/replacement semantics and same "caught = a test fails" rule as tools/mutate.mjs.
// Differences, stated plainly: (1) it runs the test FILES one at a time in a priority order and stops at the first file with a failing test (kill), so a killed mutation costs seconds, not a full suite;
// (2) a mutation SURVIVES only after every non-browser test file has run green on the mutated copy; (3) progress is saved in STATE so a run can be cut at any point and resumed;
// (4) a file that fails on the UNMUTATED copy is excluded from the kill set and listed (baseline red).  It never sets SFA_TEST_DIRS or SFA_TEST_EXCLUDE.
// Usage: node tools/mutate-scoped.mjs baseline [budgetSec]   |   node tools/mutate-scoped.mjs run [budgetSec] [lo hi]   |   node tools/mutate-scoped.mjs report
import { cpSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { findTests } from './lib/find-tests.mjs';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const COPY = process.env.MUT_COPY || '/tmp/mutcopy'; const STATE = process.env.MUT_STATE || '/tmp/mut-state.json';
const [cmd = 'run', budgetArg, lo, hi] = process.argv.slice(2); const BUDGET = Number(budgetArg ?? 100) * 1000; const t0 = Date.now(); const left = () => BUDGET - (Date.now() - t0);
const st = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { baseline: {}, muts: {} }; const save = () => writeFileSync(STATE, JSON.stringify(st));
if (!existsSync(COPY)) cpSync(ROOT, COPY, { recursive: true, filter: (s) => !/node_modules|\.git/.test(s) });
const files = findTests(COPY, { browser: false }).map((f) => f.replace(COPY + '/', '').replace(/^\.\//, ''));
const runFile = (f, ms) => { const r = spawnSync('node', ['--test', '--no-warnings', f], { cwd: COPY, encoding: 'utf8', timeout: ms, env: { ...process.env, SFA_PROP_RUNS: '25', SFA_FUZZ_RUNS: '25' }, maxBuffer: 1 << 28 }); const fail = Number((r.stdout.match(/^# fail (\d+)/m) || [])[1] ?? 0), n = Number((r.stdout.match(/^# tests (\d+)/m) || [])[1] ?? 0); return { timedOut: r.error?.code === 'ETIMEDOUT', status: r.status, fail, n }; };
if (cmd === 'baseline') {
  for (const f of files) { if (st.baseline[f]) continue; if (left() < 25000) break; const r = runFile(f, Math.min(left(), 100000)); if (r.timedOut) break; st.baseline[f] = { ok: r.status === 0 && r.fail === 0 && r.n > 0, n: r.n }; save(); }
  const done = files.filter((f) => st.baseline[f]).length; console.log(`baseline: ${done}/${files.length} files run; red: ${files.filter((f) => st.baseline[f] && !st.baseline[f].ok).join(', ') || 'none'}`); process.exit(0);
}
// priority: the directory named like the manifest first, then oracle, d-report, integration, f-safety, h-deadlines, a-engine, b-ingest, the rest (largest/slowest last)
const prio = (manifestName) => { const own = manifestName.replace(/\.mjs$/, ''); const order = ['test/' + own + '/', 'test/oracle/', 'test/d-report/', 'test/integration/', 'test/h-deadlines/', 'test/a-engine/', 'test/b-ingest/', 'test/contracts/', 'test/h-oversize/', 'test/c-runtime/', 'test/f-safety/'];
  const rank = (f) => { const i = order.findIndex((p) => f.startsWith(p)); return i < 0 ? 99 : i; }; return [...files].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)); };
const dirM = resolve(ROOT, 'tools/mutations'); const all = [];
for (const f of readdirSync(dirM).filter((x) => x.endsWith('.mjs')).sort()) { const { default: list } = await import('file://' + dirM + '/' + f); for (const e of list) all.push({ ...e, manifest: f }); }
all.sort((a, b) => a.id - b.id);
const slice = all.slice(Number(lo ?? 0), Number(hi ?? all.length)); if (process.env.MUT_REVERSE) slice.reverse();
{ const skip = new Set((process.env.MUT_SKIP || '').split(',').filter(Boolean).flatMap((x) => { const m = /^(\d+)-(\d+)$/.exec(x); return m ? Array.from({ length: m[2] - m[1] + 1 }, (_, i) => +m[1] + i) : [+x]; }));
  const first = new Set((process.env.MUT_FIRST || '').split(',').filter(Boolean).flatMap((x) => { const m = /^(\d+)-(\d+)$/.exec(x); return m ? Array.from({ length: m[2] - m[1] + 1 }, (_, i) => +m[1] + i) : [+x]; }));
  const keep = slice.filter((e) => !skip.has(e.id)); slice.length = 0; slice.push(...keep.filter((e) => first.has(e.id)), ...keep.filter((e) => !first.has(e.id))); } // MUT_REVERSE=1: highest id first
const hot = () => { const c = {}; for (const v of Object.values(st.muts)) if (v.by) { const k = v.by.split(' ')[0]; c[k] = (c[k] ?? 0) + 1; } return c; }; // files that already killed other mutations go first
// test/f-safety/mutation-runner.test.js (F-M1) re-runs the manifest integrity check inside the mutated copy; that check fails for ANY mutation because the anchor is gone, so it is a false kill and is excluded from the kill set.
// test/b-ingest/vidr-parity.test.js is excluded for a reason, not because it is flaky: it imports the v1 parser and the v1 fixtures
// from outside sfa/ (../../../src/vidr.js), which an isolated copy of sfa/ does not contain, so it is red on the unmutated copy for a
// missing module. It runs in the gate in the real tree.
const EXCL_REASONS = { 'test/f-safety/mutation-runner.test.js': 're-runs the manifest integrity check, so it goes red for every mutation',
  'test/f-safety/mutation-guard.test.js': 'a guard on the manifests, not on behaviour',
  'test/b-ingest/vidr-parity.test.js': 'imports the v1 parser and fixtures from outside sfa/, which an isolated copy does not have' };
const EXCL = new Set(['test/f-safety/mutation-runner.test.js', 'test/f-safety/mutation-guard.test.js', 'test/b-ingest/vidr-parity.test.js', ...(process.env.MUT_EXCLUDE || '').split(',').filter(Boolean)]); // MUT_EXCLUDE=file,file: test files left out of the kill set for this run (for example a browser file that exceeds the 110 s limit on a loaded machine); say so when reporting
if (cmd === 'report') {
  console.log('EXCLUDED FROM THE KILL SET: ' + Object.entries(EXCL_REASONS).map(([f, why]) => f + ' (' + why + ')').join('; '));
  const ids = Object.keys(st.muts).map(Number).sort((a, b) => a - b); const c = (s) => ids.filter((i) => st.muts[i].status === s);
  console.log(`mutations with a result: ${ids.length}; caught ${c('caught').length}; survived ${c('survived').length}; timeout (not caught) ${c('timeout').length}; in progress ${c('open').length}`); console.log('TIMEOUT: ' + c('timeout').join(', ')); console.log('SURVIVED: ' + c('survived').join(', ')); console.log('WEAK (only a hash guard went red): ' + c('weak').join(', ')); process.exit(0);
}
// Hash-only guards (generated-data / golden digests) go LAST, and a kill by them alone is recorded as 'weak' (no named behaviour test went red), never as caught (Main's mutation rule).
const WEAK = new Set(['test/integration/golden.test.js', 'test/h-oversize/data-module.test.js']);
const okFiles = (m) => { const h = hot(); return prio(m).filter((f) => st.baseline[f]?.ok && !EXCL.has(f)).sort((x, y) => (WEAK.has(x) - WEAK.has(y)) || (h[y] ?? 0) - (h[x] ?? 0)); };
if (files.some((f) => !st.baseline[f])) { console.log('baseline incomplete: run `baseline` first'); process.exit(2); }
let did = 0, nRun = 0;
for (const e of slice) {
  const s = st.muts[e.id] ??= { status: 'open', ran: [], name: e.m[0] }; if (s.status !== 'open') continue;
  const [, file, from, to] = e.m; const p = COPY + '/' + file; const orig = readFileSync(ROOT + file, 'utf8');
  const todo = okFiles(e.manifest).filter((f) => !s.ran.includes(f)); writeFileSync(p, orig.replace(from, () => to));
  try { for (const f of todo) { if (nRun > 0 && left() < 30000) break; const r = runFile(f, nRun === 0 ? 110000 : Math.min(left(), 100000)); nRun++; if (r.timedOut) { if (nRun === 1) { s.status = 'timeout'; s.by = f + ' (no result in 110 s on this file; the file passes the unmutated copy, so the mutation may hang it; NOT counted as caught)'; } break; } s.ran.push(f); if (r.status !== 0 && r.fail > 0) { s.status = WEAK.has(f) ? 'weak' : 'caught'; s.by = f; break; } if (r.status !== 0) { s.status = 'caught'; s.by = f + ' (exit ' + r.status + ', no counted failure)'; s.weak = true; break; } } }
  finally { writeFileSync(p, orig); }
  if (s.status === 'open' && todo.every((f) => s.ran.includes(f))) s.status = 'survived';
  save(); did++; if (nRun > 0 && left() < 30000) break;
}
const ids = slice.map((e) => e.id); const open = ids.filter((i) => (st.muts[i]?.status ?? 'open') === 'open');
console.log(`range ${lo ?? 0}-${hi ?? all.length}: caught ${ids.filter((i) => st.muts[i]?.status === 'caught').length}, survived ${ids.filter((i) => st.muts[i]?.status === 'survived').length}, still open ${open.length}`);
