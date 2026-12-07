// Workstream D: the 300k-unique-SKU case (a 54.7 MB input, just under the 60 MB declared limit).
//
// This case needs more heap than a default Node process has, so it runs in its own process with a declared heap. The old shape
// asserted inside the runner's process, which meant that on a box with a small default heap the engine's own pre-flight estimate
// refused the file and the test failed on "vacuous: only 0 held" - a false alarm that reads like a product defect. What it
// actually proved was that the runner had about 950 MB, not that the product was broken. The refusal itself is good behaviour and
// is quoted in the report; it is not the thing under test here.
//
// Declared requirement, measured on 2026-12-07 (node --max-old-space-size=4096, 54,719,355 bytes of text):
//   peak heap 401 MB (7.3x the text, which matches the 7-8x the page publishes), bundle step +185 MB, 574,308 rows held,
//   bundle 402 kB, whole case 15 s. The engine's pre-flight estimate is deliberately conservative (it asks about 1050 MB for
//   this file), so a process with a default ~950 MB heap refuses the file before reading it. That is why the heap is declared.
// Set SFA_SKIP_HEAVY=1 to skip. A machine that cannot give the child its declared heap is reported as skipped with the reason,
// never as a pass and never as a failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./d-bounds-300k-child.mjs', import.meta.url));
const HEAP_MB = 4096;

test('300k unique SKUs (54.7 MB): the bundle is small, built in bounded heap, and the counts are exact', { timeout: 180000, skip: process.env.SFA_SKIP_HEAVY === '1' && 'SFA_SKIP_HEAVY=1' }, (t) => {
  const r = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, '--expose-gc', CHILD], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
  let out = null;
  try { out = JSON.parse(last); } catch { /* reported below, with the child's exit code and stderr */ }
  assert.ok(out, `the child process printed no result (exit ${r.status}). stderr: ${String(r.stderr ?? '').slice(-400)}`);
  if (out.ok === false && out.refused) {
    // The engine refused the file on its own memory estimate. At the 1200 MB heap this case is known to read (measured), a refusal
    // means the engine's estimate changed and the test says so loudly. Below that, the box could not really give the declared heap,
    // and that is a skip with the numbers, never a pass.
    if ((out.heapLimitMb ?? 0) >= 1200) assert.fail(`the engine refused a 54.7 MB file it reads at a 1200 MB heap: it asked ${out.estimateMb} MB against a ${out.budgetMb} MB budget with a ${out.heapLimitMb} MB heap (${out.error})`);
    t.skip(`this machine gave the child a ${out.heapLimitMb} MB heap, under the 1200 MB this case needs (the engine's pre-flight estimate for the file is what refuses it); measured need is about 400 MB peak. The engine said: ${out.message || out.error}`);
    return;
  }
  if (out.ok === false) {
    if (out.allocation) {
      // Not a product failure: this machine could not give the case the heap it declares. Say so, with the number, and count it
      // as skipped so it is never read as a pass.
      t.skip(`this machine could not give the case its declared ${HEAP_MB} MB heap (${out.name}: ${out.message}); the measured need is about 400 MB peak for a 54.7 MB input`);
      return;
    }
    assert.fail(`the case failed for a reason other than memory: ${out.name}: ${out.message}`);
  }
  assert.ok(out.bytes > 50_000_000, `vacuous: the input is ${out.bytes} bytes`);
  assert.ok(out.unchecked > 500_000, `vacuous: only ${out.unchecked} held`);
  assert.ok(out.bundleBytes < 2_000_000, `bundle is ${out.bundleBytes} bytes`);
  assert.equal(out.uncheckedSummaryTotal, out.unchecked, 'report.json does not count every held row');
  assert.equal(out.uncheckedByRuleSum, out.unchecked, 'the per-rule counts do not add up to the total');
  assert.ok(out.bundleHeapDelta < 400_000_000, `the bundle step kept more than 400 MB (${out.bundleHeapDelta})`);
});
