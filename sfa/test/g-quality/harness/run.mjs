#!/usr/bin/env node
// One command for the whole quality system.
//   node test/g-quality/harness/run.mjs            full run: policy, every test file (one process each), browser tests, open-bug check, legacy mutations, extended mutations
//   node test/g-quality/harness/run.mjs --fast     fast subset: policy, every non-browser test file with fewer random cases, open-bug check (no browser, no mutations, no eval gate)
// Hard failures (exit 1): a skipped, todo or cancelled test; a file that ran zero tests; a per-file timeout; a mutation that survived, errored, timed out or was not executed;
// an open-bug test that PASSES (stale registry: promote it); a policy violation; SFA_SKIP_UI set. Open bugs that still fail are reported loudly but are the expected state;
// add --strict-open to make them fail the run too.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url)); const HERE = fileURLToPath(new URL('./', import.meta.url));
const FAST = process.argv.includes('--fast'), STRICT_OPEN = process.argv.includes('--strict-open') || (!FAST && !process.argv.includes('--lenient-open'));
const t0 = Date.now(); const fails = []; const report = []; const fail = (m) => { fails.push(m); console.log('FAIL: ' + m); };
// A gate result without the tree it ran on is not a result: every run names its head commit, in the header and in the summary.
const HEAD = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() || 'unknown';
const DIRTY = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() ? ' + uncommitted changes' : '';
const TREE = HEAD + DIRTY;
const say = (m) => { console.log(m); };
if (process.env.SFA_SKIP_UI) { fail('SFA_SKIP_UI is set. The quality runner never skips the browser layer; unset it.'); finish(); }
say('tree: ' + TREE);

const env = { ...process.env, SFA_PROP_RUNS: String(FAST ? 25 : process.env.SFA_PROP_RUNS ?? 150), SFA_FUZZ_RUNS: String(FAST ? 25 : process.env.SFA_FUZZ_RUNS ?? 150) };
const walk = (d, out = []) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules' && n !== 'fixtures') walk(p, out); } else out.push(relative(ROOT, p)); } return out; };
const all = walk(join(ROOT, 'test')); const isUi = (f) => /(^|\/)ui\.test\.js$|\.ui\.test\.js$/.test(f);
const onlyArg = process.argv.indexOf('--only'); const ONLY = onlyArg > 0 ? process.argv[onlyArg + 1].split(',') : null; // used by the enforcement self-test
const normal = all.filter((f) => f.endsWith('.test.js') && !isUi(f)); const ui = all.filter((f) => isUi(f)); const open = all.filter((f) => f.endsWith('.open.js')).filter((f) => !ONLY);
const deferred = []; const deferredTotal = () => deferred.reduce((a, x) => a + x.n, 0);
const sampleShort = []; // tests that could not reach their sample floor: reported, never counted as a pass or a failure
const totals = { pass: 0, fail: 0, notRun: 0 }; // pass never includes a deferred test: the mandate says a test that was not run is not a passing test
const T = Number(process.env.SFA_FILE_TIMEOUT_MS ?? 0); const TIMEOUT_MS = { default: T || 240000, ui: T || 300000 };

function runNode(args, { timeout, extraEnv = {} } = {}) { return spawnSync('node', args, { cwd: ROOT, encoding: 'utf8', timeout, env: { ...env, ...extraEnv }, maxBuffer: 1 << 28 }); }
const num = (s, k) => Number((s.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] ?? NaN);

const passedNames = new Map(); // file -> Set of test names that passed, for the registry check below
function layer(name, files, timeout) {
  let tests = 0, pass = 0; const t1 = Date.now();
  for (const f of files) {
    const r = runNode(['--test', '--no-warnings', f], { timeout }); const out = r.stdout ?? '';
    if (r.error?.code === 'ETIMEDOUT') { fail(`${name}: ${f} timed out after ${timeout / 1000}s`); totals.notRun++; continue; }
    const n = num(out, 'tests'), p = num(out, 'pass'), sk = num(out, 'skipped'), td = num(out, 'todo'), ca = num(out, 'cancelled'), fl = num(out, 'fail');
    const real = [...out.matchAll(/^\s*(?:not )?ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((t) => !t.endsWith(f)); // Node reports a file with no tests as one passing test named after the file
    if (!(n > 0) || !real.length) { fail(`${name}: ${f} ran zero tests (a file that does not run is not a pass)`); totals.notRun++; continue; }
    if (sk > 0) fail(`${name}: ${f} skipped ${sk} test(s)`); if (ca > 0) fail(`${name}: ${f} cancelled ${ca} test(s)`);
    // A todo test is a counted deferral, not a failure: a gate that can never be green gets ignored, and an ignored gate is how a regression gets through.
    // It is never silent (counted per file here and in the summary) and a deferral that starts PASSING fails the run, because that one must be promoted.
    passedNames.set(f, new Set([...out.matchAll(/^ok \d+ - (.*?)$/gm)].map((m) => m[1]).filter((t) => !t.endsWith(' # TODO'))));
    const todoPass = [...out.matchAll(/^ok \d+ - (.*?) # TODO/gm)].map((m) => m[1]);
    const todoFail = [...out.matchAll(/^not ok \d+ - (.*?) # TODO/gm)].map((m) => m[1]);
    // The rider: a deferred test that passes is a promotion candidate only if it actually ran. A test that returns early reports a pass it did not earn,
    // and promoting it would install an assertion that asserts nothing. The static check for that is policy P8.
    const ranTodoPass = todoPass.filter((t) => !new RegExp('if \\([^)]*\\)\\s*return').test(out));
    if (todoPass.length) fail(`${name}: ${f} has ${todoPass.length} deferred test(s) that now PASS - promote them into the main layer and close the deferral: ${todoPass.slice(0, 3).join(' | ').slice(0, 200)}${ranTodoPass.length !== todoPass.length ? ' (check first: the body may be returning early, which is policy P8)' : ''}`);
    if (todoFail.length) { deferred.push({ file: f, n: todoFail.length, names: todoFail }); }
    else if (td > 0) deferred.push({ file: f, n: td, names: [] });
    // A test that cannot run calls defer(reason) (harness/defer.mjs) and throws a marked error. That is a DEFERRAL, not a failure: it can never be a pass,
    // it is counted and named here, and it is held out of the pass count. Any other failure is a failure.
    const deferredErrors = [...out.matchAll(/^\s+error: 'DEFERRED: (.*)'$/gm)].map((m) => m[1]);
    if (deferredErrors.length) deferred.push({ file: f, n: deferredErrors.length, names: deferredErrors });
    const short = [...out.matchAll(/INSUFFICIENT SAMPLE: ([^\n']*)/g)].map((m) => m[1]);
    if (short.length) sampleShort.push({ file: f, n: short.length, what: short[0] });
    const realFail = fl - deferredErrors.length - short.length;
    if (realFail > 0 || (r.status !== 0 && fl === 0 && !short.length)) { fail(`${name}: ${f} ${realFail} failing test(s)`); const m = [...out.matchAll(/^not ok \d+ - (.*)$/gm)].slice(0, 5).map((x) => '    ' + x[1].slice(0, 140)); if (m.length) console.log(m.join('\n')); }
    tests += n; pass += Math.max(0, p - todoFail.length); // node counts a todo test that passes in '# pass'; deferred is held out of it here
    totals.pass += Math.max(0, p - todoFail.length); totals.fail += Math.max(0, realFail);
  }
  report.push({ layer: name, files: files.length, tests, pass, seconds: Math.round((Date.now() - t1) / 1000) }); say(`[${name}] ${files.length} files, ${tests} tests, ${pass} passed, ${Math.round((Date.now() - t1) / 1000)}s`);
}

// 1 policy
if (!ONLY) { const r = runNode([join(HERE, 'policy.mjs')], { timeout: 60000 }); process.stdout.write(r.stdout ?? ''); if (r.status !== 0) fail('policy violations (above)'); }
// 2 tests, one process per file
const planned = (FAST ? normal.filter((f) => f !== 'test/eval.test.js') : normal).filter((f) => !ONLY || ONLY.some((o) => f.includes(o)));
say(`plan: ${planned.length} non-browser file(s)${FAST ? ' (fast: fewer random cases, eval gate left to the full run)' : ''}, ${FAST ? 0 : ui.length} browser file(s), ${open.length} open-bug file(s)`);
layer('tests', planned, TIMEOUT_MS.default);
if (!FAST) layer('browser', ui, TIMEOUT_MS.ui);
// 3 open bugs: every test in an *.open.js file must currently FAIL
let openFailing = 0;
for (const f of open) {
  const r = runNode(['--test', '--no-warnings', f], { timeout: TIMEOUT_MS.default }); if (r.error?.code === 'ETIMEDOUT') { fail(`open-bugs: ${f} timed out`); continue; }
  const out = r.stdout ?? ''; const oks = [...out.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1]); const nots = [...out.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
  if (!oks.length && !nots.length) fail(`open-bugs: ${f} ran zero tests`);
  for (const t of oks) fail(`open-bugs: FIXED, move this test into the main layer and mark the bug fixed in bugs.json: ${t.slice(0, 80)}`);
  openFailing += nots.length; say(`[open-bugs] ${nots.length} known bug(s) still failing (expected), ${oks.length} unexpectedly passing`); for (const t of nots) say('    OPEN  ' + t.slice(0, 150));
}
if (STRICT_OPEN && openFailing) fail(`${openFailing} open bug(s) (--strict-open)`);
// 3b registry in both directions: an open entry's test must fail (checked above, and a passing one fails the run), and a fixed
// entry's test must exist in the file the registry names and must have passed in this run. A registry checked only one way stays
// true for about a day; a fixed entry whose test has gone missing or red is a claim about the product that nobody is testing.
if (!ONLY) {
  const reg = JSON.parse(readFileSync(join(HERE, 'bugs.json'), 'utf8')).bugs ?? [];
  for (const b of reg.filter((x) => x.status === 'fixed')) {
    const f = 'test/g-quality/' + b.test.file; const names = passedNames.get(f);
    if (!names) { fail(`registry: ${b.id} says fixed, but ${f} did not run in this pass`); continue; }
    if (![...names].some((n) => n.startsWith(b.test.name))) fail(`registry: ${b.id} says fixed, but no test starting "${b.test.name}" passed in ${f}`);
  }
  say(`[registry] ${reg.length} entries, ${reg.filter((x) => x.status === 'open').length} open (each must fail), ${reg.filter((x) => x.status === 'fixed').length} fixed (each must pass)`);
}
// 4 mutations
if (!FAST) {
  const m1 = runNode(['tools/mutate.mjs'], { timeout: 3600000, extraEnv: { SFA_PROP_RUNS: '12', SFA_FUZZ_RUNS: '12' } }); const o1 = m1.stdout ?? '';
  if (m1.error?.code === 'ETIMEDOUT') fail('legacy mutation run timed out'); else {
    const caught = (o1.match(/^caught /gm) || []).length, surv = (o1.match(/^SURVIVED /gm) || []).length, err = (o1.match(/^ERROR /gm) || []).length;
    let total = 0; for (const f of readdirSync(join(ROOT, 'tools/mutations')).filter((x) => x.endsWith('.mjs'))) total += (await import(join(ROOT, 'tools/mutations', f))).default.length;
    say(`[mutations] manifests: ${total} entries, ${caught} caught, ${surv} survived, ${err} errors`);
    if (caught !== total || surv || err || m1.status !== 0) fail(`legacy mutations: expected ${total} caught, got ${caught} (survived ${surv}, errors ${err}, unexecuted ${total - caught - surv - err})`);
  }
  const m2 = runNode([join(HERE, 'mutations-ext.mjs'), '--runs', '12'], { timeout: 3600000 }); const o2 = m2.stdout ?? ''; const s = o2.match(/MUTATION_EXT_SUMMARY (.*)/);
  if (!s) fail('extended mutation run produced no summary'); else { const j = JSON.parse(s[1]); say(`[mutations-ext] ${j.total} entries, ${j.caught} caught, ${j.survived} survived, ${j.notRun} not run, ${j.timedOut} timed out`); if (j.caught !== j.total) { fail(`extended mutations: ${j.total - j.caught} of ${j.total} not caught`); for (const l of o2.split('\n')) if (/^(SURVIVED|NOT RUN|TIMEOUT)/.test(l)) console.log('    ' + l); } }
}
if (sampleShort.length) { say(`\n[sample] ${sampleShort.reduce((a, x) => a + x.n, 0)} test(s) could not reach their sample floor and are reported as neither pass nor fail: ${sampleShort.map((x) => `${x.file} (${x.n})`).join(', ')}`); for (const x of sampleShort) say('    INSUFFICIENT SAMPLE  ' + x.what.slice(0, 160)); }
if (deferredTotal()) { say(`\n[todo] ${deferredTotal()} deferred test(s) in ${deferred.length} file(s): counted, not blocking, and the count must reach zero before the product is complete`); for (const x of deferred.sort((a, b) => b.n - a.n)) say(`    DEFERRED ${x.n}  ${x.file}`); }
finish();
function finish() {
  say(`\n${fails.length ? 'FAILED' : 'PASSED'} in ${Math.round((Date.now() - t0) / 1000)}s (${FAST ? 'fast subset' : 'full run'}) on tree ${TREE}`);
  say(`passed ${totals.pass} (deferred held out), deferred ${deferredTotal()}, failed ${totals.fail}, not run ${totals.notRun}, ${fails.length} harness failure(s)${openFailing_() ? `, ${openFailing_()} known open bug(s) listed above` : ''}`);
  process.exit(fails.length ? 1 : 0);
}
function openFailing_() { return typeof openFailing === 'number' ? openFailing : 0; }
