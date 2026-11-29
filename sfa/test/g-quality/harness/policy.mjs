// Regression policy enforcement and test-theatre scan. Exit 1 on any violation. SYNTHETIC repo content only, no network.
//  P1 no skipped or only tests in source (the single allowed form is the SFA_SKIP_UI gate in browser tests, which the runner refuses to honour).
//     A todo test is NOT a violation here: it is a counted, printed deferral (see the deferred block below), because a gate that can never be green is ignored,
//     and an ignored gate is how a real regression gets through. The count must reach zero before the product is complete, and run.mjs fails any todo test that
//     starts passing (that is the stale-registry case: a deferral that is no longer needed must be promoted, not left behind).
//  P2 no vacuous assertions (|| true, assert.ok(true), equal(x, x) with literals) except the listed known theatre
//  P3 every test() block in the new quality layers contains an assertion
//  P4 bugs.json: open bug => its test exists in the open file; fixed bug => its test is in a normal test file and not in the open file
//  P5 historical fixes (S1.., P1-1..) each still have a test whose title mentions them
//  P6 a commit whose subject says fix/bug/regression (since the v1 base) must touch a file under test/
//  P7 every mutation anchor is unique (the legacy runner checks this at run time; here it fails early)
//  P8 a test body never returns early: a test that cannot run calls defer(reason) (harness/defer.mjs) and is reported as deferred. An early return falls
//     through to a PASS that asserts nothing, which reports coverage the suite does not have - seven tests in test/f-safety/gate-invariants.test.js did it.
//  P9 the registry is checked in both directions: an open entry's test must fail (the runner fails the run when one passes) and a
//     fixed entry must name a test that exists in the file it names, and the runner fails the run when that test does not pass.
//     A registry checked one way stays true for about a day.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url)); const HERE = fileURLToPath(new URL('./', import.meta.url));
const Q = join(ROOT, 'test/g-quality');
const walk = (d, out = []) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'fixtures' && n !== 'node_modules') walk(p, out); } else if (/\.(test\.js|open\.js)$/.test(n)) out.push(p); } return out; };
const files = walk(join(ROOT, 'test')); const bad = []; const notes = []; const deferred = new Map();
const theatre = JSON.parse(readFileSync(HERE + 'known-theatre.json', 'utf8')).entries;
const isKnown = (file, pat) => theatre.some((t) => t.file === file && t.pattern === pat);

for (const f of files) { if (f.endsWith("enforcement.test.js")) continue; // plants defects on purpose, in scratch copies
  const rel = relative(ROOT, f); const src = readFileSync(f, 'utf8');
  // P1
  for (const [i, line] of src.split('\n').entries()) {
    if (/\b(?:test|it|describe)\.(?:skip|only)\b|\b(?:xit|xdescribe)\b|\{\s*(?:skip|only)\s*:/.test(line.replace(/skip: process\.env\.SFA_SKIP_UI === '1' && '[^']*'/g, ''))) bad.push(`P1 ${rel}:${i + 1} skip/only: ${line.trim().slice(0, 100)}`);
    if (/\b(?:test|it|describe)\.todo\b|\{\s*todo\s*:/.test(line)) deferred.set(rel, (deferred.get(rel) ?? 0) + 1);
    if (/skip: process\.env\.SFA_SKIP_UI/.test(line)) notes.push(`${rel}:${i + 1} browser test has the SFA_SKIP_UI gate (the quality runner refuses to run with it set)`);
    // P2
    for (const pat of ['|| true', 'assert.ok(true', 'assert(true', 'assert.equal(1, 1)', 'assert.ok(1)']) if (line.includes(pat)) { if (isKnown(rel, pat)) notes.push(`KNOWN THEATRE ${rel}:${i + 1} (${pat})`); else bad.push(`P2 ${rel}:${i + 1} vacuous assertion "${pat}"`); }
  }
  // P8 the FIRST statement of a test body is never an early return. That is the shape that reports a pass it did not earn (`if (!HAVE) return;`,
  // `if (WAIT) return;`). A return deeper in the body is usually inside a callback and is not this bug, so it is not flagged.
  for (const part of src.split(/^(?:test|it)\(/m).slice(1)) {
    const body = part.split(/^(?:test|it)\(/m)[0];
    const stmts = body.replace(/^\s*(?:'[^']*'|"[^"]*"|`[^`]*`)\s*,/, '').replace(/^\s*\{[\s\S]*?\}\s*,/, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'))
      .filter((l, i) => !(i === 0 && /^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{?$/.test(l))); // the arrow-function line is not a statement
    if (stmts.length && /^if\s*\(.*\)\s*return\b/.test(stmts[0])) bad.push(`P8 ${rel}: a test body starts with an early return ("${stmts[0].slice(0, 70)}") instead of calling defer(reason), so it can report a pass that asserts nothing`);
  }
  // P3 in the quality layers
  if (rel.startsWith('test/g-quality/') && /\.test\.js$/.test(rel)) {
    const parts = src.split(/^(?:test|it)\(/m).slice(1); for (const [i, b] of parts.entries()) { const body = b.split(/^(?:test|it)\(/m)[0]; if (!/assert|throws|evaluate\(|invariants\(/.test(body)) bad.push(`P3 ${rel} test #${i + 1} has no assertion: ${body.slice(0, 60).replace(/\n/g, ' ')}`); }
  }
}
// P4
const reg = JSON.parse(readFileSync(HERE + 'bugs.json', 'utf8')); const openFile = join(Q, 'property/open-bugs.open.js'); const openSrc = existsSync(openFile) ? readFileSync(openFile, 'utf8') : '';
const titles = (src) => [...src.matchAll(/^test\((['"`])(.*?)\1/gm)].map((m) => m[2]);
const openTitles = titles(openSrc); const normal = files.filter((f) => !/\.open\.js$/.test(f)).map((f) => ({ f, t: titles(readFileSync(f, 'utf8')) }));
for (const b of reg.bugs) {
  const inOpen = openTitles.some((t) => t.startsWith(b.test.name)); const inNormal = normal.some((n) => n.t.some((t) => t.startsWith(b.test.name)));
  if (b.status === 'open' && !inOpen) bad.push(`P4 bug ${b.id} is open but has no test starting "${b.test.name}" in the open file`);
  if (b.status === 'fixed' && (!inNormal || inOpen)) bad.push(`P4 bug ${b.id} is fixed: its test must be in a normal test file and gone from the open file`);
}
for (const t of openTitles) if (!reg.bugs.some((b) => b.status === 'open' && t.startsWith(b.test.name))) bad.push(`P4 open-file test "${t.slice(0, 40)}" is not registered as an open bug in bugs.json`);
// P9 a fixed entry must name a file that exists and contains a test with its prefix - the runner checks that it also passes
for (const b of reg.bugs.filter((x) => x.status === 'fixed')) {
  const f = join(Q, b.test.file);
  if (!existsSync(f)) { bad.push(`P9 bug ${b.id} is fixed but names a test file that does not exist: ${b.test.file}`); continue; }
  if (!titles(readFileSync(f, 'utf8')).some((t) => t.startsWith(b.test.name))) bad.push(`P9 bug ${b.id} is fixed but ${b.test.file} has no test starting "${b.test.name}"`);
}
// P5
for (const h of reg.historical) if (!normal.some((n) => n.t.some((t) => t.includes(h.match)))) bad.push(`P5 historical fix ${h.id} (${h.note}) has no test title containing "${h.match}"`);
// P6
const base = spawnSync('git', ['rev-parse', '--verify', '-q', '0d12bfc'], { cwd: ROOT, encoding: 'utf8' });
if (base.status === 0) { const log = spawnSync('git', ['log', '--format=%H%x09%s', '0d12bfc..HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  for (const l of log) { const [sha, subj] = l.split('\t'); if (!/\b(fix(?:ed|es)?|bug|regression|hotfix)\b/i.test(subj)) continue; const names = spawnSync('git', ['diff-tree', '-r', '--no-commit-id', '--name-only', '-m', sha], { cwd: ROOT, encoding: 'utf8' }).stdout; // -m so a merge commit is inspected too: git show prints no files for a merge, which made every merge with 'fix' in its subject a false P6 violation
    if (!/(^|\n)sfa\/test\//.test(names)) bad.push(`P6 commit ${sha.slice(0, 7)} "${subj.slice(0, 70)}" says fix/bug but changes no test file`); } }
else notes.push('P6 skipped: base commit 0d12bfc not in this clone (this is reported, not silent)');
// P7
try { const { M } = await import(new URL('./mutations-ext.mjs', import.meta.url)); for (const [n, f, from, to] of M) { const c = readFileSync(join(ROOT, f), 'utf8').split(from).length - 1; if (c !== 1 || from === to) bad.push(`P7 mutation "${n}" anchor found ${c} times`); } } catch (e) { bad.push('P7 cannot load mutations-ext.mjs: ' + e.message); }
notes.forEach((n) => console.log('note: ' + n));
const deferredTotal = [...deferred.values()].reduce((a, b) => a + b, 0);
if (deferredTotal) { console.log(`deferred: ${deferredTotal} todo test(s) in ${deferred.size} file(s) - counted, not blocking, must reach zero before the product is complete`); for (const [f, n] of [...deferred.entries()].sort()) console.log(`  DEFERRED ${n}  ${f}`); }
console.log(`policy: ${files.length} test files scanned, ${reg.bugs.length} registered bugs (${reg.bugs.filter((b) => b.status === 'open').length} open), ${bad.length} violation(s)`);
bad.forEach((b) => console.log('VIOLATION ' + b));
process.exit(bad.length ? 1 : 0);
