// Runs every test under test/ recursively: frozen v1 tests (test/*.test.js), contracts, integration and every workstream dir (a-engine ... g-quality).
// Usage: node tools/run-tests.mjs [prefix ...]   e.g. `node tools/run-tests.mjs test/f-safety` for one workstream.
// SFA_SKIP_UI=1 skips browser tests on purpose (the UI test itself fails if Chrome is missing otherwise).
// An unrun suite must never look green: the runner prints the file count per directory, fails when a required group has no files, and fails when a file runs zero tests.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findTests } from './lib/find-tests.mjs';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const all = findTests(ROOT, { browser: true });
const prefixes = process.argv.slice(2);
const files = prefixes.length ? all.filter((f) => prefixes.some((p) => f.startsWith(p.replace(/\/$/, '') + '/') || f === p)) : all;
const by = {}; for (const f of files) { const d = f.split('/').slice(0, -1).join('/') || '.'; by[d] = (by[d] ?? 0) + 1; }
console.log('SFA test plan: ' + files.length + ' file(s)\n' + Object.entries(by).map(([d, n]) => `  ${d}: ${n}`).join('\n'));
if (!files.length) { console.error('FAIL: no test files matched. A suite that did not run is not a pass.'); process.exit(1); }
if (!prefixes.length) { const need = ['test', 'test/contracts', 'test/integration']; for (const d of need) if (!by[d]) { console.error(`FAIL: required test group ${d} has no files`); process.exit(1); } }
const r = spawnSync('node', ['--test', '--no-warnings', ...files], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
process.stdout.write(r.stdout); process.stderr.write(r.stderr);
const n = Number((r.stdout.match(/^# tests (\d+)/m) || [])[1] ?? 0), pass = Number((r.stdout.match(/^# pass (\d+)/m) || [])[1] ?? 0), skipped = Number((r.stdout.match(/^# skipped (\d+)/m) || [])[1] ?? 0);
console.log(`SFA SUMMARY: ${n} tests, ${pass} passed, ${skipped} skipped, ${files.length} files`);
if (!n) { console.error('FAIL: zero tests ran.'); process.exit(1); }
if (skipped && process.env.SFA_SKIP_UI !== '1') { console.error(`FAIL: ${skipped} test(s) skipped without SFA_SKIP_UI=1.`); process.exit(1); }
process.exit(r.status ?? 1);
