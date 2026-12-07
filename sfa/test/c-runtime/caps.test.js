// Every declared ingest cap is tested for real, in a clean process each: a valid file AT the row cap parses (time and heap bounded), one data line past it is refused
// TOO_MANY_ROWS, and a file 1 character over the byte cap is refused TOO_LARGE. Measured on the 1 vCPU / 2 GB box (docs/ws/c/BENCH.md); bounds are about 5x the measurement,
// wide enough for a shared runner, tight enough to catch a quadratic regression (a 10x slowdown at 500k rows would be minutes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const CASE = fileURLToPath(new URL('../../tools/bench/caps-case.mjs', import.meta.url));
const run = (kind, mode) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', '--max-old-space-size=1500', CASE, kind, mode], { encoding: 'utf8', maxBuffer: 1e6, timeout: 100000 }).trim().split('\n').pop());
const CAPS = { fee: { rows: 100_000, atMs: 6000, heapMb: 700 }, declared: { rows: 50_000, atMs: 3000, heapMb: 300 }, reimbursements: { rows: 100_000, atMs: 8000, heapMb: 900 }, customer_returns: { rows: 100_000, atMs: 4000, heapMb: 500 }, inventory_ledger: { rows: 500_000, atMs: 30000, heapMb: 1400 } };
for (const [kind, c] of Object.entries(CAPS)) {
  test(`cap ${kind}: ${c.rows.toLocaleString('en-US')} rows parse inside the time and heap bound; one more is refused TOO_MANY_ROWS; one char past the byte cap is TOO_LARGE`, { timeout: 120000 }, () => {
    const at = run(kind, 'at'); assert.equal(at.ok, true, JSON.stringify(at)); assert.equal(at.rowsParsed, c.rows); assert.ok(at.ms < c.atMs, `${kind} at the cap took ${at.ms} ms (bound ${c.atMs})`); assert.ok(at.heapUsedMb < c.heapMb, `${kind} at the cap used ${at.heapUsedMb} MB heap (bound ${c.heapMb})`);
    const over = run(kind, 'over'); assert.equal(over.ok, false); assert.equal(over.error, 'TOO_MANY_ROWS'); assert.equal(over.rowsParsed, null);
    const big = run(kind, 'bytes-over'); assert.equal(big.ok, false); assert.equal(big.error, 'TOO_LARGE');
  });
}
test('settlement: the 60 MB limit refuses a file at the 500,000-row backstop first (rows are at least about 140 bytes, so the row backstop is not reachable with ordinary data)', () => {
  const at = run('settlement', 'at'); assert.equal(at.error, 'TOO_LARGE'); assert.ok(at.textMb > 60, 'a 500,000-row settlement file is ' + at.textMb + ' MB, over the 60 MB limit');
});
