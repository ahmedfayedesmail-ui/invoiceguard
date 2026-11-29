// F: mutation runner integrity. A code move or a bad manifest entry must stop the run, never turn a mutation into a silent no-op.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ROOT } from './helpers.js';

const run = (entries, raw) => {
  const dir = mkdtempSync(tmpdir() + '/sfa-manifest-'); if (entries !== null) writeFileSync(dir + '/t.mjs', raw ?? 'export default ' + JSON.stringify(entries) + ';');
  const r = spawnSync('node', ['tools/mutate.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, SFA_MUTATIONS_DIR: dir } }); rmSync(dir, { recursive: true, force: true }); return r;
};
// a real line of a real file, used as a known-good anchor
const FILE = 'src/rulepack.js'; const ANCHOR = 'const e = 1e-6;'; const good = { id: 1, m: ['ok', FILE, ANCHOR, 'const e = 0;'] };

test('F-M1 the real manifests pass integrity: every anchor is found exactly once, every replacement differs, every mutated file parses', () => {
  const r = spawnSync('node', ['tools/mutate.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Integrity OK: \d+ mutations/);
});
test('F-M2 a known-good entry passes (so the negative cases below fail for the right reason)', () => { const r = run([good]); assert.equal(r.status, 0, r.stdout); });
test('F-M3 an anchor that matches zero times (code moved) stops the run', () => { const r = run([{ id: 1, m: ['moved', FILE, 'this text is not in the file at all', 'x'] }]); assert.equal(r.status, 1); assert.match(r.stdout, /found 0 times/); });
test('F-M4 an anchor that matches more than once stops the run', () => { const r = run([{ id: 1, m: ['ambiguous', FILE, 'const ', 'let ']  }]); assert.equal(r.status, 1); assert.match(r.stdout, /found (?!1 times)\d+ times/); });
test('F-M5 a replacement equal to the anchor (silent no-op) stops the run', () => { const r = run([{ id: 1, m: ['noop', FILE, ANCHOR, ANCHOR] }]); assert.equal(r.status, 1); assert.match(r.stdout, /does nothing/); });
test('F-M6 a missing target file stops the run', () => { const r = run([{ id: 1, m: ['gone', 'src/does-not-exist.js', 'x', 'y'] }]); assert.equal(r.status, 1); assert.match(r.stdout, /target file not found/); });
test('F-M7 a path that leaves sfa/ stops the run', () => { for (const f of ['../package.json', '/etc/hostname']) { const r = run([{ id: 1, m: ['escape', f, 'x', 'y'] }]); assert.equal(r.status, 1, f); assert.match(r.stdout, /leaves sfa\//); } });
test('F-M8 duplicate ids, non-integer ids, malformed tuples, empty names and anchors stop the run', () => {
  for (const e of [[good, { ...good, m: ['again', ...good.m.slice(1)] }], [{ id: 'a', m: good.m }], [{ id: 1.5, m: good.m }], [{ id: 1, m: ['only', 'three', 'items'] }], [{ id: 1, m: ['', FILE, ANCHOR, 'x'] }], [{ id: 1, m: ['n', FILE, '', 'x'] }], [{ id: 1, m: ['n', FILE, ANCHOR, 5] }]]) assert.equal(run(e).status, 1, JSON.stringify(e).slice(0, 80));
});
test('F-M9 a mutation that only breaks the syntax stops the run (it would look caught for the wrong reason)', () => { const r = run([{ id: 1, m: ['syntax', FILE, ANCHOR, 'const e = ;;; )'] }]); assert.equal(r.status, 1); assert.match(r.stdout, /does not parse/); });
test('F-M10 an empty manifest set, a manifest that does not load, and a non-array export stop the run', () => {
  assert.equal(run([]).status, 1); assert.equal(run(null).status, 1);
  assert.equal(run(null, 'export default {;').status, 1); assert.equal(run(null, 'export default {a:1};').status, 1);
});
test('F-M11 every problem is listed in one run, not just the first', () => { const r = run([{ id: 1, m: ['a', FILE, 'nope-1', 'x'] }, { id: 2, m: ['b', FILE, 'nope-2', 'x'] }]); assert.equal((r.stdout.match(/^ERROR/gm) || []).length, 2); });
