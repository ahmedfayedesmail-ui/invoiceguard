// Mutation runner. Loads every manifest in tools/mutations/, orders by id, applies each mutation to a temporary copy of sfa/,
// and requires the non-browser tests to fail. An anchor not found exactly once is an ERROR and counts as a survivor.
// Usage: node tools/mutate.mjs [lo hi]     (range over ids)
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findTests } from './lib/find-tests.mjs';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const dirM = new URL('./mutations/', import.meta.url);
const all = [];
for (const f of readdirSync(dirM).filter((x) => x.endsWith('.mjs')).sort()) { const { default: list } = await import(new URL(f, dirM)); for (const e of list) all.push({ ...e, manifest: f }); }
all.sort((a, b) => a.id - b.id);
const ids = new Set(); for (const e of all) { if (ids.has(e.id)) { console.log(`ERROR duplicate mutation id ${e.id}`); process.exit(1); } ids.add(e.id); }
const M = all.map((e) => e.m);
let survived = 0; const [lo, hi] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? M.length)];
for (const [name, file, from, to] of M.slice(lo, hi)) {
  const dir = mkdtempSync(tmpdir() + '/sfa-mut-'); cpSync(ROOT, dir, { recursive: true, filter: (s) => !/node_modules|\.git/.test(s) });
  const p = dir + '/' + file; const src = readFileSync(p, 'utf8'); const n = src.split(from).length - 1;
  if (n !== 1) { console.log(`ERROR  ${name}: pattern found ${n} times`); survived++; rmSync(dir, { recursive: true, force: true }); continue; }
  writeFileSync(p, src.replace(from, () => to));
  const tests = findTests(dir, { browser: false });
  const r = spawnSync('node', ['--test', '--no-warnings', ...tests], { cwd: dir, encoding: 'utf8' });
  const failed = (r.stdout.match(/^# fail (\d+)/m) || [])[1];
  const caught = r.status !== 0; if (!caught) survived++;
  console.log(`${caught ? 'caught  ' : 'SURVIVED'} ${name} (${failed ?? '?'} test(s) failed)`);
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${Math.min(hi, M.length) - lo - survived} of ${Math.min(hi, M.length) - lo} mutations caught in this range.`); process.exit(survived ? 1 : 0);
