// Round 2, claims audit E (option 1, text only): a D1 per-unit fee step says to check for an announced fee change before asking, because nothing here compares the step with Amazon's published rate. The claim state is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { findingsCsv } from '../../src/report/findings-csv.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
test('D1 next step and why-line tell the seller to check for an announced fee change; state stays claimable', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10)])] });
  const f = r.findings.find((x) => x.rule === 'D1'); assert.equal(f.claimState, 'claimable');
  const csv = findingsCsv(r, {});
  assert.match(csv, /check that Amazon did not announce a fee change that covers these dates/);
});
