// CI floor check. Reads the gate's summary.json and the committed floor file (tools/gate-floor.json) and fails when the gate result is weaker than the floor:
// a stage is missing, failed, ran fewer passing tests than its floor, or has more deferred (todo) tests than allowed; a test directory exists that the floor does not list;
// the tree was dirty; or a count is not a number. Raising a floor is a normal commit. Lowering one is visible in review as a changed number.
// Usage: node tools/gate-floor.mjs SUMMARY_JSON [FLOOR_JSON]
import { readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
export function checkFloor(summary, floor, testDirs = null) {
  const problems = [];
  const rows = new Map((summary.rows || []).map((r) => [r.stage, r]));
  if (summary.facts?.dirty) problems.push('working tree was dirty');
  if (summary.failed !== 0) problems.push('gate reports ' + summary.failed + ' failed stage(s)');
  for (const s of floor.mustPass || []) { const r = rows.get(s); if (!r) problems.push('stage missing: ' + s); else if (!r.ok) problems.push('stage failed: ' + s); }
  for (const [s, f] of Object.entries(floor.tests || {})) {
    const r = rows.get(s);
    if (!r) { problems.push('stage missing: ' + s); continue; }
    if (!r.ok) problems.push('stage failed: ' + s);
    if (!Number.isInteger(r.pass) || !Number.isInteger(r.fail) || !Number.isInteger(r.todo)) { problems.push('counts are not numbers: ' + s); continue; }
    if (r.fail !== 0) problems.push(s + ': ' + r.fail + ' failing');
    if (r.pass < f.minPass) problems.push(s + ': ' + r.pass + ' passing, floor is ' + f.minPass);
    if (r.todo > f.maxTodo) problems.push(s + ': ' + r.todo + ' deferred, at most ' + f.maxTodo + ' allowed');
  }
  if (testDirs) for (const d of testDirs) if (!(floor.tests || {})['test/' + d]) problems.push('test directory has no floor: test/' + d);
  return problems;
}
// Run as a program when invoked directly, also through a symlink or a relative path (a comparison of raw paths would skip the check silently and exit 0).
// It must never fail open: if realpath throws (missing path, permissions, odd argv) the old code returned false and exited 0 without checking anything.
export function isDirectRun(argv1, selfPath) {
  if (!argv1) return false;
  try { return realpathSync(argv1) === realpathSync(selfPath); }
  catch { const a = String(argv1); return a === 'gate-floor.mjs' || a.endsWith('/gate-floor.mjs'); }
}
const direct = isDirectRun(process.argv[1], fileURLToPath(import.meta.url));
if (direct) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  if (!process.argv[2]) { console.error('GATE FLOOR RED: no summary file given'); process.exit(2); }
  const summary = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const floor = JSON.parse(readFileSync(process.argv[3] || join(root, 'tools/gate-floor.json'), 'utf8'));
  const dirs = readdirSync(join(root, 'test')).filter((n) => statSync(join(root, 'test', n)).isDirectory()).sort();
  const p = checkFloor(summary, floor, dirs);
  if (p.length) { console.error('GATE FLOOR RED:\n - ' + p.join('\n - ')); process.exit(1); }
  console.log('GATE FLOOR OK: ' + Object.keys(floor.tests).length + ' test stages at or above their floors');
}
