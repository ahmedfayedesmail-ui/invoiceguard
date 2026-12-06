// Run every test directory the gate runs, one file at a time inside each directory, with a per-directory timeout, and print a table.
// Concurrency defaults to 1 because parallel files are not always safe: contracts passes sequentially and fails 2 tests at concurrency 8.
// This exists because several suites take longer than one shell window; it makes the whole inventory runnable in a few calls.
// Usage: node tools/gate-fast.mjs [--dirs a,b,c] [--timeout 240] [--concurrency 6] [--out DIR]
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const only = opt('--dirs')?.split(',');
const timeout = Number(opt('--timeout', '240'));
const concurrency = String(opt('--concurrency', '1')); // 1 by default: some suites are not parallel-safe (contracts fails 2 tests under concurrency 8, passes sequentially)
const out = opt('--out', join('/tmp', 'gate-fast-' + Date.now()));
mkdirSync(out, { recursive: true });
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.test.js') ? [p] : []; }).sort();
const dirs = readdirSync(join(ROOT, 'test')).filter((n) => statSync(join(ROOT, 'test', n)).isDirectory()).sort().filter((d) => !only || only.includes(d));
const rows = []; let failed = 0;
for (const d of dirs) {
  const files = walk(join(ROOT, 'test', d));
  const r = spawnSync(process.execPath, ['--test', '--no-warnings', '--test-concurrency=' + concurrency, ...files], { cwd: ROOT, encoding: 'utf8', timeout: timeout * 1000, maxBuffer: 1 << 28 });
  const num = (k) => Number(new RegExp('^# ' + k + ' (\\d+)', 'm').exec(r.stdout || '')?.[1] ?? NaN);
  const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM';
  const row = { dir: d, ok: r.status === 0 && !timedOut, pass: num('pass'), fail: num('fail'), todo: num('todo'), timedOut };
  writeFileSync(join(out, d + '.log'), (r.stdout || '') + (r.stderr || ''));
  if (!row.ok) failed++;
  rows.push(row);
  console.log((row.ok ? 'ok   ' : 'FAIL ') + d.padEnd(22) + JSON.stringify({ pass: row.pass, fail: row.fail, todo: row.todo, ...(timedOut ? { timedOut: true } : {}) }));
}
writeFileSync(join(out, 'summary.json'), JSON.stringify({ rows, failed, timeout, concurrency }, null, 1));
console.log(failed ? `RED: ${failed} of ${rows.length} directories` : `GREEN: ${rows.length} directories`);
process.exit(failed ? 1 : 0);
