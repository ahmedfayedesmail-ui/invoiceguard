// OPEN BUGS. These tests state the correct behaviour and FAIL today because of known engine bugs (see test/harness/bugs.json).
// The runner expects every test in *.open.test.js to fail. When one starts passing, the runner fails with "FIXED: move this test into the main layer".
// Do not delete a test here to make a run green. Fix the engine, then promote the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUTATIONS, scenarioFor, invariants, runAudit, RUNS, BASE_SEED } from '../harness/lib.js';
import { evidencePack } from '../../../src/export.js';

const seeds = Array.from({ length: RUNS }, (_, i) => BASE_SEED + i);
test('B1 no estimate enters a claimable total: D4 is labelled "estimate-based" and must not be claimable or summed', () => {
  for (const s of seeds) { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input, { open: true }).filter((x) => x.startsWith('I10')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 3).join(' | ')}`); }
});
test('B3 file order does not change findings: uploading the same settlements newest-first gives the same finding ids (D6 first day depends on file order today)', () => {
  let tested = 0;
  for (const s of seeds) { const { input } = scenarioFor(s); if (input.settlements.length < 2) continue; const a = runAudit(input), b = runAudit({ ...input, settlements: [...input.settlements].reverse() });
    const key = (r) => r.findings.map((f) => `${f.id}|${f.money}|${f.claimable}`).sort(); assert.deepEqual(key(b), key(a), `[seed ${s}] reversed upload order changed findings`); tested++; }
  assert.ok(tested > 0);
});
