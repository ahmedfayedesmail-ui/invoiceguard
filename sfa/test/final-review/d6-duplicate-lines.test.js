// Final review finding E: D6 estimated a surcharge on repeated identical lines, doubling the figure (6.50 against 3.25) and keeping it estimate_only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test' };
const feeRows = (fee, desc) => run(rep(fee, 5), 'S1', 0, 1, 1, { desc }).filter((r) => r['amount-type'] === 'ItemFees');
const go = (dupes) => {
  const base = run(rep(10, 5), 'S1', 0, 1);
  const sur = feeRows(1, 'FuelSurcharge');
  return runAudit({ settlements: [tsv([...base, ...sur, ...(dupes ? sur : [])], { mk: 'Amazon.de' })], surcharge: SUR });
};
const d6 = (r) => r.findings.find((f) => f.rule === 'D6');

test('control: five surcharge lines once give a D6 estimate and no duplicate hold', () => {
  const f = d6(go(false)); assert.ok(f, 'a D6 finding exists');
  assert.ok(!(f.holds ?? []).some((h) => /identical lines/i.test(h.text)));
  assert.equal(f.claimable, false);
});

test('repeated identical surcharge lines move the D6 figure to needs_review, never leaving it as a plain estimate', () => {
  const f = d6(go(true)); assert.ok(f, 'a D6 finding exists');
  assert.ok((f.holds ?? []).some((h) => h.code === 'NEEDS_REVIEW' && /identical lines/i.test(h.text)));
  assert.equal(f.claimState, 'needs_review'); assert.equal(f.claimable, false);
});
