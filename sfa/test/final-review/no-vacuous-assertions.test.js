// META-TEST. An assertion that cannot fail is a defect, not a test (owner's rule, 5 December).
// It scans every test file and fails on three shapes that pass whatever the product does:
//   1. `... || true` inside an assertion: the assertion is always true.
//   2. a no-op replace, `.replace(x, x)`: the "sanitised" text is the input, so the check after it tests nothing it was meant to.
//   3. `assert.equal(obj.key, undefined)` with no positive assertion on the same object earlier in the same test: if the object has another
//      shape, or is itself undefined-like, the key is "absent" for the wrong reason and the line passes. A positive assertion on the object
//      first pins the shape the absence is read from.
// A line that is correct as written goes on the allowlist at the bottom, with a reason. An entry that no longer matches anything fails too,
// so the list cannot grow stale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SELF = 'test/final-review/no-vacuous-assertions.test.js';
const files = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); if (n === 'node_modules' || n === 'fixtures') return []; return statSync(p).isDirectory() ? files(p) : /\.(test\.)?(js|mjs)$/.test(n) && /test\.m?js$/.test(n) ? [p] : []; });

import { scan } from '../support/vacuous-scan.js';

// Allowlist: `file :: rule :: text`, with the reason it is correct as written.
const ALLOW = new Map([
  ['test/g-quality/harness/enforcement.test.js :: or-true :: ' + 'writeFileSync(d + \'/test/zz-bad.test.js\', "import test from \'node:test\'; import assert from \'node:assert/strict\';\\ntest.skip(\'a\', () => {});\\ntest(\'b\'', 'a fixture string written to a scratch file to prove the runner rejects bad tests; it is not an assertion of this suite'],
]);

const sources = () => files(join(ROOT, 'test')).map((p) => ({ rel: relative(ROOT, p), src: readFileSync(p, 'utf8') })).filter((f) => f.rel !== SELF);

test('META-1 no test file holds an assertion that cannot fail', () => {
  const bad = []; const used = new Set();
  for (const { rel, src } of sources()) for (const f of scan(src)) {
    const key = [...ALLOW.keys()].find((k) => { const [file, rule, text] = k.split(' :: '); return file === rel && rule === f.rule && (f.text.startsWith(text.slice(0, 60)) || text.startsWith(f.text.slice(0, 60))); });
    if (key) { used.add(key); continue; }
    bad.push(`${rel}:${f.line} [${f.rule}] ${f.text}`);
  }
  assert.deepEqual(bad, [], 'an assertion that cannot fail is a defect, not a test:\n' + bad.join('\n'));
  assert.deepEqual([...ALLOW.keys()].filter((k) => !used.has(k)), [], 'allowlist entries that match nothing');
});

test('META-2 the scanner itself bites: it reports each shape on a seeded bad file and passes a good one', () => {
  const bad = [
    "test('a', () => { assert.ok(isFrozen(r) || true); });",
    "test('b', () => { assert.ok(!/x/.test(md.replace('evil', 'evil'))); });",
    "test('c', () => { assert.ok(!/x/.test(md.replace(/evil/g, 'evil'))); });",
    "test('d', () => { const r = f(); assert.equal(r.typoKey, undefined); });",
  ].join('\n');
  assert.deepEqual(scan(bad).map((x) => x.rule).sort(), ['noop-replace', 'noop-replace', 'or-true', 'undefined-without-shape']);
  const good = [
    "test('a', () => { assert.ok(Object.isFrozen(r)); });",
    "test('b', () => { assert.ok(!/x/.test(md.replace('evil', 'X'))); });",
    "test('d', () => { const r = f(); assert.equal(r.ok, true); assert.equal(r.typoKey, undefined); });",
    "test('e', () => { assert.equal({}.polluted, undefined); });",
  ].join('\n');
  assert.deepEqual(scan(good), []);
});
