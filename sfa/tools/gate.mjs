// One-command gate for SFA. Usage: node tools/gate.mjs [--out DIR] [--only a,b] [--mutations LO HI]
// Stages, in order: artifact scan (with --artifact), tree facts, mutation integrity, money smoke, golden reproducibility, every test directory under test/, the v1 root tests.
// Output: a table on stdout, DIR/summary.json and one DIR/<stage>.log per stage. Exit code 1 if any stage failed. Deferred (todo) tests are counted apart from passes.
// Rule: run it on a clean tree and run nothing else in the same sandbox at the same time; parallel jobs corrupt browser tests.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const rel = (p) => String(p).replace(ROOT, '');
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = opt('--out') || join('/tmp', 'sfa-gate-' + Date.now());
const only = opt('--only')?.split(',');
const mi = args.indexOf('--mutations'); const mrange = mi >= 0 ? [args[mi + 1], args[mi + 2]] : null;
mkdirSync(OUT, { recursive: true });
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (...a) => sh('git', a).stdout.trim();
const facts = { node: process.version, head: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), rulepack: git('rev-parse', 'HEAD:sfa/src/rulepack.js'), dirty: git('status', '--porcelain') !== '' };
const rows = []; let failed = 0;
// A skipped test is not a passed test. A UI suite that skips itself (SFA_SKIP_UI=1) can never make a stage green: the stage
// records the skip count and any skip fails it, so an optional assertion cannot go quietly missing.
const record = (stage, r, extra = {}) => { writeFileSync(join(OUT, stage.replace(/\//g, '-') + '.log'), (r.stdout || '') + (r.stderr || '')); const skipped = Number((/^# skipped (\d+)/m.exec(r.stdout || '') || [])[1] ?? 0); const row = { stage, ok: r.status === 0 && skipped === 0, skipped, ...extra }; if (!row.ok) failed++; rows.push(row); console.log((row.ok ? 'ok   ' : 'FAIL ') + stage.padEnd(22) + JSON.stringify({ ...extra, skipped }) + (skipped ? '  a skipped test is not a passed test' : '')); };
const want = (s) => !only || only.includes(s);
// The artifact scan. A tree test can only see tracked sources; this runs the same scanner over what a reader receives.
// It is not optional in spirit: with no --artifact the stage is recorded as NOT RUN in the summary, never as a pass.
const ARTIFACT = opt('--artifact');
if (want('artifact')) {
  if (!ARTIFACT) { rows.push({ stage: 'artifact-scan', ok: false, detail: 'NOT RUN: pass --artifact DIR to scan a built artifact' }); failed += 1; console.log('FAIL artifact-scan        NOT RUN: pass --artifact DIR to scan a built artifact'); }
  else { const r = sh('node', ['tools/scan-artifact.mjs', ARTIFACT]); record('artifact-scan', r, { detail: (r.stdout || r.stderr || '').trim().slice(0, 200) }); }
}
if (want('integrity')) { const r = sh('node', ['tools/mutate.mjs', '--check']); record('integrity', r, { detail: (r.stdout || '').trim().split('\n').pop() }); }
if (want('smoke')) { const r = sh('node', ['tools/money-smoke.mjs']); record('money-smoke', r, { detail: (r.stdout || '').trim().slice(0, 160) }); }
if (want('golden')) { const r = sh('node', ['tools/golden-check.mjs']); record('golden-repro', r, { detail: (r.stdout || '').trim().slice(0, 300) }); }
if (mrange) { const r = sh('node', ['tools/mutate.mjs', mrange[0], mrange[1]], { timeout: 3600e3 }); record('mutations-' + mrange.join('-'), r, { detail: (r.stdout || '').trim().split('\n').slice(-3).join(' | ').slice(0, 300) }); }
const dirs = readdirSync(join(ROOT, 'test')).filter((n) => statSync(join(ROOT, 'test', n)).isDirectory()).sort();
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.test.js') ? [p] : []; }).sort();
// A directory whose files are minutes each cannot be run in one invocation: node runs the files together, the whole thing passes any
// sane window, and the stage records 0 tests, which is a number that proves nothing. Those directories run one file at a time with a
// per-file window, the counts are summed, and a file that times out is recorded as a timeout, never as a pass.
const SLOW_DIRS = new Set(['test/g-quality']);
const count = (out, k) => Number(new RegExp('^# ' + k + ' (\\d+)', 'm').exec(out || '')?.[1] ?? NaN);
for (const d of dirs) {
  if (!want(d)) continue;
  const files = walk(join(ROOT, 'test', d));
  if (SLOW_DIRS.has(d)) {
    let pass = 0, fail = 0, todo = 0, skip = 0; const per = []; let timedOut = 0; let log = '';
    for (const f of files) {
      const r = sh('node', ['--test', '--no-warnings', f], { timeout: 300e3 });
      const timed = r.error?.code === 'ETIMEDOUT' || r.signal != null;
      const p = count(r.stdout, 'pass'), fl = count(r.stdout, 'fail'), td = count(r.stdout, 'todo');
      log += '== ' + f + '\n' + (r.stdout || '') + (r.stderr || '') + '\n';
      if (timed) { timedOut++; per.push(rel(f) + ': TIMEOUT'); continue; }
      const sk = Number((/^# skipped (\d+)/m.exec(r.stdout || '') || [])[1] ?? 0); pass += p || 0; fail += fl || 0; todo += td || 0; skip += sk; per.push(rel(f) + ': ' + (p || 0) + ' pass, ' + (fl || 0) + ' fail, ' + sk + ' skipped');
    }
    const row = { pass, fail, todo, skip, files: files.length, timedOut };
    const ok = fail === 0 && skip === 0 && timedOut === 0 && files.length > 0;
    writeFileSync(join(OUT, d.replace(/\//g, '-') + '.log'), log);
    rows.push({ stage: 'test/' + d, ok, ...row }); if (!ok) failed++;
    console.log((ok ? 'ok   ' : 'FAIL ') + ('test/' + d).padEnd(22) + JSON.stringify(row) + ' ' + per.join(' | ').slice(0, 400));
    continue;
  }
  const r = sh('node', ['--test', '--no-warnings', ...files], { timeout: 900e3 });
  record('test/' + d, r, { pass: count(r.stdout, 'pass'), fail: count(r.stdout, 'fail'), todo: count(r.stdout, 'todo') });
}
if (want('v1')) { const files = readdirSync(join(ROOT, 'test')).filter((n) => n.endsWith('.test.js')).map((n) => join(ROOT, 'test', n)); const r = sh('node', ['--test', '--no-warnings', ...files]); const c = (k) => Number((new RegExp('^# ' + k + ' (\\d+)', 'm')).exec(r.stdout || '')?.[1] ?? NaN); record('v1-root', r, { pass: c('pass'), fail: c('fail'), todo: c('todo') }); }
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ facts, rows, failed }, null, 1));
console.log(JSON.stringify(facts)); console.log(failed ? `GATE RED: ${failed} stage(s) failed` : 'GATE GREEN'); if (facts.dirty) console.log('WARNING: working tree is dirty, this result is not a result for the commit');
process.exit(failed ? 1 : 0);
