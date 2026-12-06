// Mutation runner (owner: workstream F). Loads every manifest in tools/mutations/ (or SFA_MUTATIONS_DIR), orders by id, applies each mutation
// to a temporary copy of sfa/, and requires the non-browser tests to fail.
// Integrity rules, all checked BEFORE any test runs, every problem listed, any problem exits 1:
//   - every entry is { id: integer, m: [name, file, anchor, replacement] } with non-empty strings; ids are unique
//   - the target file exists inside sfa/ and the anchor occurs EXACTLY ONCE in it (zero = the code moved, many = ambiguous)
//   - the replacement differs from the anchor (an identical replacement is a silent no-op)
//   - the mutated file still parses (a mutation that only breaks the syntax is not proof of a guard)
//   - at least one mutation is loaded, and the unmutated copy passes the same tests (otherwise every mutation would look caught)
// A mutation counts as caught only when the mutated run exits non-zero with at least one failing test.
// Usage: node tools/mutate.mjs [lo hi]   (range over the sorted list)   |   node tools/mutate.mjs --check   (integrity checks only, fast)
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, relative, isAbsolute, join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findTests } from './lib/find-tests.mjs';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const dirM = process.env.SFA_MUTATIONS_DIR ? new URL('file://' + resolve(process.env.SFA_MUTATIONS_DIR) + '/') : new URL('./mutations/', import.meta.url);
const args = process.argv.slice(2); const checkOnly = args.includes('--check'); const nums = args.filter((a) => /^\d+$/.test(a)).map(Number);
const problems = [];
const bad = (m) => problems.push(m);
const all = [];
for (const f of readdirSync(dirM).filter((x) => x.endsWith('.mjs')).sort()) {
  let list; try { ({ default: list } = await import(new URL(f, dirM))); } catch (e) { bad(`${f}: manifest does not load (${String(e.message).slice(0, 120)})`); continue; }
  if (!Array.isArray(list)) { bad(`${f}: default export is not an array`); continue; }
  for (const e of list) all.push({ ...e, manifest: f });
}
all.sort((a, b) => a.id - b.id);
const seen = new Set();
for (const e of all) {
  const tag = `${e.manifest} id ${e.id}`;
  if (!Number.isInteger(e.id) || e.id < 0) { bad(`${tag}: id is not a non-negative integer`); continue; }
  if (seen.has(e.id)) bad(`${tag}: duplicate mutation id`); seen.add(e.id);
  if (!Array.isArray(e.m) || e.m.length !== 4 || e.m.some((x) => typeof x !== 'string')) { bad(`${tag}: m must be [name, file, anchor, replacement] of strings`); continue; }
  const [name, file, from, to] = e.m;
  if (!name.trim() || !from) { bad(`${tag}: empty name or anchor`); continue; }
  if (isAbsolute(file) || relative(ROOT, resolve(ROOT, file)).startsWith('..')) { bad(`${tag} (${name}): file path leaves sfa/: ${file}`); continue; }
  const p = resolve(ROOT, file);
  if (!existsSync(p)) { bad(`${tag} (${name}): target file not found: ${file}`); continue; }
  const src = readFileSync(p, 'utf8'); const n = src.split(from).length - 1;
  if (n !== 1) { bad(`${tag} (${name}): anchor found ${n} times in ${file}, must be exactly 1`); continue; }
  if (from === to) { bad(`${tag} (${name}): replacement equals the anchor, the mutation does nothing`); continue; }
  e.src = src;
  const tmp = mkdtempSync(tmpdir() + '/sfa-mut-parse-'); const tf = tmp + '/m.mjs'; writeFileSync(tf, src.replace(from, () => to)); // always .mjs: node --check on a .js file with import/export silently passes broken syntax (module auto-detection)
  const chk = spawnSync('node', ['--check', tf], { encoding: 'utf8' }); rmSync(tmp, { recursive: true, force: true });
  if (chk.status !== 0 && !/\.html$/.test(file)) bad(`${tag} (${name}): the mutated file does not parse, so it proves nothing`);
}
if (!all.length) bad('no mutations loaded: an empty manifest set must not look green');
if (problems.length) { for (const p of problems) console.log('ERROR  ' + p); console.log(`\n${problems.length} mutation integrity problem(s). Fix the manifests before running mutations.`); process.exit(1); }
console.log(`Integrity OK: ${all.length} mutations, every anchor found exactly once, every replacement differs, every mutated file parses.`);
if (checkOnly) process.exit(0);

// Files that cannot tell a mutation from a broken tree and are excluded from the KILL set, in the baseline and in every mutated run:
//  - test/f-safety/mutation-runner.test.js (F-M1) re-runs the manifest integrity check inside the mutated copy; the mutated anchor is gone there, so it fails for EVERY mutation (false kill, found by QA). The integrity check runs once, outside the copy, as the first gate stage.
//  - test/h-deadlines/data-sync.test.js reads docs outside sfa/, which an isolated copy does not have.
const NEVER_KILL = ['test/f-safety/mutation-runner.test.js', 'test/h-deadlines/data-sync.test.js',
  // Imports the v1 parser and the v1 fixtures from OUTSIDE sfa/ (../../../src/vidr.js, the monorepo root), so an isolated copy of
  // sfa/ cannot load it: it fails on the unmutated copy for a missing module, which would make every mutation look caught. It is a
  // real parity test and it runs in the gate, in the real tree, where those files exist.
  'test/b-ingest/vidr-parity.test.js'];
const run = (dir) => { const prev = process.env.SFA_TEST_EXCLUDE; process.env.SFA_TEST_EXCLUDE = [...NEVER_KILL, ...(prev ? prev.split(',') : [])].join(','); try { return spawnSync('node', ['--test', '--no-warnings', ...findTests(dir, { browser: false })], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 }); } finally { if (prev === undefined) delete process.env.SFA_TEST_EXCLUDE; else process.env.SFA_TEST_EXCLUDE = prev; } };
// A few tests read a file that sits at the monorepo root, outside sfa/ (test/d-report/settlement-check.test.js reads
// ../../../docs/product/forbidden-claims.json, which resolves to the PARENT of the copied tree). Without it the unmutated copy fails
// that test, the runner's own baseline check stops the run, and every mutation would look caught. It is copied to the same relative
// place the test expects, so the test keeps running inside the mutation copy instead of being excluded from it.
const OUTSIDE = ['docs/product/forbidden-claims.json'];
const copy = () => {
  // Diff review of c90be08c, finding 4: one mkdtemp parent holds the copy AND the outside files, so removing the parent removes
  // everything. The copy is <parent>/sfa, so a test reading ../../../docs/... from inside it still resolves to <parent>/docs/...
  // Before this, the outside file was written to $TMPDIR/docs/... (a shared, never-removed path outside the copy).
  const parent = mkdtempSync(tmpdir() + '/sfa-mut-');
  const dir = join(parent, 'sfa');
  cpSync(ROOT, dir, { recursive: true, filter: (s) => !/node_modules|\.git/.test(s) });
  for (const rel of OUTSIDE) {
    const from = resolve(ROOT, '..', rel); if (!existsSync(from)) continue;
    const to = join(parent, rel); mkdirSync(dirname(to), { recursive: true }); cpSync(from, to);
  }
  return { dir, parent };
};
{ const { dir, parent } = copy(); const r = run(dir); rmSync(parent, { recursive: true, force: true });
  const n = Number((r.stdout.match(/^# tests (\d+)/m) || [])[1] ?? 0);
  if (r.status !== 0 || !n) { console.log(`ERROR  the unmutated code does not pass the tests (exit ${r.status}, ${n} tests). Every mutation would look caught. Fix the suite first.`); process.exit(1); }
  console.log(`Baseline OK: ${n} tests pass on unmutated code.`); }

let survived = 0; const [lo, hi] = [nums[0] ?? 0, nums[1] ?? all.length]; const slice = all.slice(lo, hi);
for (const e of slice) {
  const [name, file, from, to] = e.m; const { dir, parent } = copy(); const p = dir + '/' + file;
  writeFileSync(p, e.src.replace(from, () => to));
  const r = run(dir); const failed = Number((r.stdout.match(/^# fail (\d+)/m) || [])[1] ?? 0);
  const caught = r.status !== 0 && failed > 0; if (!caught) survived++;
  console.log(`${caught ? 'caught  ' : 'SURVIVED'} #${e.id} ${name} (${failed} test(s) failed)`);
  rmSync(parent, { recursive: true, force: true });
}
console.log(`\n${slice.length - survived} of ${slice.length} mutations caught in this range.`); process.exit(survived || !slice.length ? 1 : 0);
