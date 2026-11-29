// OPEN BUGS. These tests state the correct behaviour and FAIL today because of known engine bugs (see test/harness/bugs.json).
// The runner expects every test in *.open.test.js to fail. When one starts passing, the runner fails with "FIXED: move this test into the main layer".
// Do not delete a test here to make a run green. Fix the engine, then promote the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUTATIONS, scenarioFor, invariants, runAudit, RUNS, BASE_SEED } from '../harness/lib.js';
import { evidencePack } from '../../../src/export.js';
import { generate } from '../../../gen/generate.js';

const seeds = Array.from({ length: RUNS }, (_, i) => BASE_SEED + i);
test('B3 file order does not change findings: uploading the same settlements newest-first gives the same finding ids (D6 first day depends on file order today)', () => {
  let tested = 0;
  for (const s of seeds) { const { input } = scenarioFor(s); if (input.settlements.length < 2) continue; const a = runAudit(input), b = runAudit({ ...input, settlements: [...input.settlements].reverse() });
    const key = (r) => r.findings.map((f) => `${f.id}|${f.money}|${f.claimable}`).sort(); assert.deepEqual(key(b), key(a), `[seed ${s}] reversed upload order changed findings`); tested++; }
  assert.ok(tested > 0);
});

test('B7 a fee line recognised as an FBA fee but not attributable to a SKU must still show its money and its count, not vanish into a blind-spot note', () => {
  // Same no-silent-loss property as no-silent-loss.test.js, one branch over: there the description is unrecognised and D7 lists it;
  // here it classifies as an FBA fee, has no SKU, and fee-lines skips it. Today the only trace is "1 FBA fee line(s) were skipped
  // because they have no SKU", which gives a count and no amount, so the seller's 9.90 is in no finding and in no total.
  const g = generate({ faults: [{ kind: 'other_lump', day: 28, cents: 990, desc: 'FBAPerUnitFulfillmentFee' }] });
  const r = runAudit({ settlements: g.files });
  assert.equal(r.ok, true);
  const inFinding = r.findings.some((f) => f.netAmount === -9.9 || f.extraMoney === 9.9 || f.money === 9.9);
  const inNote = [...(r.health?.blindSpots ?? []), ...(r.dataQuality ?? []), ...(r.health?.notes ?? [])].some((n) => /9[.,]90/.test(String(n)));
  assert.ok(inFinding || inNote, 'the 9.90 is in no finding and in no note: the only trace is a count, so the money is visible nowhere');
});
