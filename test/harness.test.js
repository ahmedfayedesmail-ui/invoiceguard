import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// --test-force-exit makes node exit while async tests are still in flight. Measured on this tree:
// test/loop.test.js reported 51, 37 and 36 tests across three runs WITH the flag, and 68 in all three
// runs without it, while both modes said fail 0 and cancelled 0. A run that silently executes fewer
// tests and still reports pass is the one thing this project forbids, so the flag is banned in the
// script and the floor below catches the same shape if it ever comes back another way.
test('the test script does not use --test-force-exit', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.doesNotMatch(pkg.scripts.test, /--test-force-exit/, 'the flag drops unfinished tests from the report and the run still looks green');
});

test('test/loop.test.js runs all of its tests in a child run', () => {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  // NODE_TEST_CONTEXT is set for processes the runner starts; a nested `node --test` must not inherit it
  // or it behaves as a worker and prints no summary.
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--no-warnings', 'test/loop.test.js'], { encoding: 'utf8', cwd, env });
  assert.equal(r.status, 0, r.stderr);
  const n = Number((r.stdout.match(/^# tests (\d+)$/m) ?? [])[1]);
  assert.ok(n >= 60, `only ${n} of loop.test.js's tests ran in a child process; the file registers 68`);
});
