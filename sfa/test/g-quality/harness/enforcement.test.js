// The runner must fail loudly on a skipped test, a todo test, a file that runs nothing, a timeout, an unexecuted mutation and a surviving mutation.
// This test builds a scratch copy of sfa/, plants each defect, runs the real runner on it, and requires failure with the right message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
function scratch() {
  const d = mkdtempSync(tmpdir() + '/sfa-enf-'); for (const x of ['src', 'gen', 'corpus', 'tools', 'package.json']) cpSync(ROOT + x, d + '/' + x, { recursive: true });
  mkdirSync(d + '/test/g-quality', { recursive: true }); cpSync(ROOT + 'test/g-quality/harness', d + '/test/g-quality/harness', { recursive: true, filter: (s) => !/fixtures|enforcement\.test/.test(s) }); return d;
}
const cleanEnv = (extra = {}) => { const e = { ...process.env, ...extra }; delete e.NODE_TEST_CONTEXT; return e; }; // a nested node --test must not inherit the outer test context
const run = (d, args, env = {}) => spawnSync('node', [d + '/test/g-quality/harness/run.mjs', ...args], { cwd: d, encoding: 'utf8', timeout: 100000, env: cleanEnv(env) });
const ok = "import test from 'node:test'; import assert from 'node:assert/strict'; test('fine', () => { assert.equal(1 + 1, 2); });\n";

test('ENF-1 a skipped test, a todo test, an empty file and a timeout each fail the run, and a clean file passes', () => {
  const d = scratch(); try {
    writeFileSync(d + '/test/zz-skip.test.js', ok.replace("test('fine'", "test('x', { skip: 'because' }, () => {}); test('fine'"));
    writeFileSync(d + '/test/zz-todo.test.js', ok.replace("test('fine'", "test('x', { todo: true }, () => {}); test('fine'"));
    writeFileSync(d + '/test/zz-empty.test.js', "import test from 'node:test';\n");
    writeFileSync(d + '/test/zz-hang.test.js', "import test from 'node:test'; test('hang', () => { for (;;) {} });\n");
    writeFileSync(d + '/test/zz-clean.test.js', ok);
    const r = run(d, ['--fast', '--only', 'zz-'], { SFA_FILE_TIMEOUT_MS: '8000' }); const out = r.stdout;
    assert.equal(r.status, 1, out); assert.match(out, /zz-skip\.test\.js skipped 1/); assert.match(out, /zz-todo\.test\.js has 1 todo/); assert.match(out, /zz-empty\.test\.js ran zero tests/); assert.match(out, /zz-hang\.test\.js timed out/);
    assert.ok(!/zz-clean\.test\.js (skipped|ran zero|timed out)/.test(out), 'the clean file must not be flagged');
    const only = run(d, ['--fast', '--only', 'zz-clean']); assert.equal(only.status, 0, only.stdout);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('ENF-2 the policy fails on a skip in source, a vacuous assertion, and a test with no assertion', () => {
  const d = scratch(); try {
    writeFileSync(d + '/test/zz-bad.test.js', "import test from 'node:test'; import assert from 'node:assert/strict';\ntest.skip('a', () => {});\ntest('b', () => { assert.ok(1 === 1 || true); });\ntest('c', () => { const x = 1; });\n");
    const r = spawnSync('node', [d + '/test/g-quality/harness/policy.mjs'], { cwd: d, encoding: 'utf8', env: cleanEnv() }); const out = r.stdout;
    assert.equal(r.status, 1, out); assert.match(out, /VIOLATION P1 .*zz-bad\.test\.js:2/); assert.match(out, /VIOLATION P2 .*zz-bad\.test\.js:3 vacuous/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('ENF-3 an unexecuted mutation (bad anchor), a surviving mutation, and a timeout-free clean mutation are told apart, and the exit code is 1 for the first two', () => {
  const d = scratch(); try {
    cpSync(ROOT, d, { recursive: true, filter: (s) => !/node_modules|\.git|e2e|enforcement\.test/.test(s) })
    const man = d + '/m.json'; writeFileSync(man, JSON.stringify([
      ['E1 anchor that does not exist', 'src/engine.js', 'THIS TEXT IS NOT IN THE ENGINE', 'x'],
      ['E2 harmless whitespace change survives', 'src/engine.js', 'import { parseSettlement, parseFeePreview }', 'import {  parseSettlement,  parseFeePreview }'],
      ['E3 real break is caught', 'src/engine.js', 'if (f.claimable && f.money) totalsByCurrency', 'if (f.money) totalsByCurrency'],
    ]));
    const r = spawnSync('node', [d + '/test/g-quality/harness/mutations-ext.mjs', '--manifest', man, '--runs', '14'], { cwd: d, encoding: 'utf8', timeout: 110000, env: cleanEnv() }); const out = r.stdout;
    assert.equal(r.status, 1, out); assert.match(out, /NOT RUN\s+E1/); assert.match(out, /SURVIVED E2/); assert.match(out, /caught\s+E3/); assert.match(out, /"caught":1,"survived":1,"notRun":1/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
