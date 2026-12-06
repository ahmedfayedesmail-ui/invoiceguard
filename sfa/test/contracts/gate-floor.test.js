// The CI floor check must fail whenever the gate result is weaker than the committed floor. Each case builds a summary from the floor itself and weakens one thing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { checkFloor, isDirectRun } from '../../tools/gate-floor.mjs';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const floor = JSON.parse(readFileSync(new URL('../../tools/gate-floor.json', import.meta.url), 'utf8'));
const dirs = readdirSync(new URL('..', import.meta.url)).filter((n) => statSync(new URL('../' + n, import.meta.url)).isDirectory());
const good = () => ({ facts: { dirty: false }, failed: 0, rows: [...floor.mustPass.map((stage) => ({ stage, ok: true })), ...Object.entries(floor.tests).map(([stage, f]) => ({ stage, ok: true, pass: f.minPass, fail: 0, todo: f.maxTodo }))] });
const row = (s, n) => s.rows.find((r) => r.stage === n);
test('floor: a result exactly at the floor passes, and every test directory has a floor', () => { assert.deepEqual(checkFloor(good(), floor, dirs), []); });
test('floor: fewer passing tests than the floor fails', () => { const s = good(); row(s, 'test/d-report').pass -= 1; assert.match(checkFloor(s, floor).join(), new RegExp(`d-report: ${floor.tests['test/d-report'].minPass - 1} passing`)); });
test('floor: more deferred tests than allowed fails', () => { const s = good(); row(s, 'test/a-engine').todo += 1; assert.match(checkFloor(s, floor).join(), /a-engine: 1 deferred, at most 0/); });
test('floor: a failing test, a failed stage, a missing stage, a dirty tree and a NaN count each fail', () => {
  let s = good(); row(s, 'test/e-web').fail = 1; assert.ok(checkFloor(s, floor).length);
  s = good(); row(s, 'integrity').ok = false; assert.match(checkFloor(s, floor).join(), /stage failed: integrity/);
  s = good(); s.rows = s.rows.filter((r) => r.stage !== 'test/e-web'); assert.match(checkFloor(s, floor).join(), /stage missing: test\/e-web/);
  s = good(); s.facts.dirty = true; assert.match(checkFloor(s, floor).join(), /dirty/);
  s = good(); row(s, 'test/oracle').pass = NaN; assert.match(checkFloor(s, floor).join(), /not numbers: test\/oracle/);
  s = good(); s.failed = 1; assert.match(checkFloor(s, floor).join(), /1 failed/);
});
test('floor: a new test directory with no floor fails', () => { assert.match(checkFloor(good(), floor, [...dirs, 'zz-new']).join(), /no floor: test\/zz-new/); });

// The program itself (what CI runs): exit code 1 on a weak summary, 0 on a good one, no summary file is an error, and a symlinked invocation still runs the check.
const TOOL = fileURLToPath(new URL('../../tools/gate-floor.mjs', import.meta.url));
const cli = (summary, path = TOOL) => { const d = mkdtempSync(tmpdir() + '/floor-'); const f = d + '/s.json'; if (summary) writeFileSync(f, JSON.stringify(summary)); return spawnSync('node', [path, ...(summary ? [f] : [])], { encoding: 'utf8' }); };
test('floor CLI: exit 0 on a result at the floor, 1 on a weaker one, nonzero with no file', () => {
  assert.equal(cli(good()).status, 0);
  const w = good(); row(w, 'test/d-report').pass -= 1; const r = cli(w); assert.equal(r.status, 1); assert.match(r.stderr, /GATE FLOOR RED/);
  assert.notEqual(cli(null).status, 0);
});
test('floor CLI: invoked through a symlink it still checks (it must not silently exit 0)', () => {
  const d = mkdtempSync(tmpdir() + '/floor-link-'); const link = d + '/gf.mjs'; symlinkSync(TOOL, link);
  const w = good(); row(w, 'test/d-report').pass -= 1; assert.equal(cli(w, link).status, 1);
});

test('floor guard: when realpath throws it still runs the check for this file and never fails open', () => {
  const self = fileURLToPath(new URL('../../tools/gate-floor.mjs', import.meta.url));
  // A path that does not exist makes realpathSync throw; the guard must still recognise this tool by name and run it.
  assert.equal(isDirectRun('/nonexistent-dir-zz/gate-floor.mjs', self), true);
  assert.equal(isDirectRun('gate-floor.mjs', self), true);
  // Another program, or no argv at all, must not run the check.
  assert.equal(isDirectRun('/nonexistent-dir-zz/other.mjs', self), false);
  assert.equal(isDirectRun(undefined, self), false);
});
