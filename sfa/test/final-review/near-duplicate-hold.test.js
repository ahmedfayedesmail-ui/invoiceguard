// Round 2, claims audit A: the same order, item, description and amount repeated with a different posted day (a shifted re-export) must be held, never a clean claimable figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const base = () => run(rep(6.2, 5), 'S1', 0, 1);
test('control: with no repeats the only hold is the missing store route', () => {
  const r = runAudit({ settlements: [tsv([...base(), ...run(rep(9, 5), 'S1', 100, 10)])] });
  assert.deepEqual(r.findings.find((f) => f.rule === 'D1').reasons.map((x) => x.code), ['HELD_NO_ROUTE']);
});
test('rows repeated with the posted day +1 are held, not claimable', () => {
  const r = runAudit({ settlements: [tsv([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 11)])] });
  const f = r.findings.find((x) => x.rule === 'D1');
  assert.notEqual(f.claimState, 'claimable', JSON.stringify([f.claimState, f.money]));
  assert.ok((f.holds ?? []).some((h) => h.nearDupLines), 'carries the near-duplicate hold');
  assert.equal(r.totals.byCurrency.EUR.claimable.minor, 0);
});
test('rows repeated with only the shipment id different are held too', () => {
  const a = run(rep(9, 5), 'S1', 100, 10).map((r) => ({ ...r, 'shipment-id': 'SHIP-A' }));
  const b = run(rep(9, 5), 'S1', 100, 10).map((r) => ({ ...r, 'shipment-id': 'SHIP-B' }));
  const r = runAudit({ settlements: [tsv([...base(), ...a, ...b])] });
  const f = r.findings.find((x) => x.rule === 'D1');
  assert.notEqual(f.claimState, 'claimable'); assert.ok((f.holds ?? []).some((h) => h.nearDupLines || h.dupLines));
});
