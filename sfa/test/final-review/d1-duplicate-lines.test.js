// Final review finding 1 (HIGH, money): byte-identical repeated rows were counted by D1 as separate excess while D8 flagged them as duplicates.
// 5 orders at 6.20, then 5 orders at 9.00 whose rows appear twice. The honest excess is 5 x 2.80 = 14.00. Counting the repeats gave 28.00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

const audit = (lines) => runAudit({ settlements: [tsv(lines, { mk: 'Amazon.de' })] });
const base = () => run(rep(6.2, 5), 'S1', 0, 1);
const d1 = (r) => r.findings.find((f) => f.rule === 'D1');

test('control: five fee lines once give exactly 14.00', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10)]));
  assert.equal(f.money, 14);
});

test('exact repeated fee rows are never counted as separate excess: the finding is held, not claimable, and its money is not in the claimable total', () => {
  const r = audit([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 10)]);
  assert.ok(r.findings.some((f) => f.rule === 'D8'), 'D8 sees the duplicates');
  const f = d1(r);
  assert.notEqual(f.claimState, 'claimable');
  assert.equal(f.claimable, false);
  assert.ok((f.holds ?? []).some((h) => /identical lines/i.test(h.text)), 'a hold says why');
  assert.equal(r.claimable?.minor ?? 0, 0, 'nothing from this file is claimable');
});

test('no duplicates, no hold: the control stays claimable-or-as-before', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10)]));
  assert.ok(!(f.holds ?? []).some((h) => /identical lines/i.test(h.text)));
});
