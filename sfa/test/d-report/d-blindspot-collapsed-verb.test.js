// Red team B2 (53b7278, low). report/blindspots.js:87 hardcoded the verb: one collapsed row read "1 repeated row were
// collapsed". The count and its noun already went through nounFor; the verb did not agree with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsv, rep, run } from '../a-engine/redteam/gen.mjs';
import { runAudit } from '../../src/index.js';
import { blindSpotsOf } from '../../src/report/blindspots.js';

const sumC = (ls) => ls.reduce((s, r) => s + Math.round(parseFloat(r.amount) * 100), 0) / 100;
const ten = run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1).slice(0, 10);
const collapsedSpot = (dups) => {
  const text = tsv([...ten, ...dups.map((i) => ten[i])], { total: sumC(ten) });
  const r = runAudit({ settlements: [text] });
  const rec = (r.health?.files?.[0]?.reconcile ?? [])[0];
  assert.equal(rec?.status, 'ok_after_duplicate_collapse', 'the fixture only ties once its duplicate lines are collapsed');
  assert.equal(rec?.collapsed, dups.length);
  const spot = blindSpotsOf(r).find((s) => s.code === 'ROWS_COLLAPSED:file 1');
  assert.ok(spot, 'the collapsed rows are still a blind spot');
  return spot.what;
};

test('B2 the collapsed-row sentence agrees with its own count: one row was, two rows were', () => {
  assert.equal(collapsedSpot([0]), 'file 1: 1 repeated row was collapsed.');
  assert.equal(collapsedSpot([0, 1]), 'file 1: 2 repeated rows were collapsed.');
});
