// Round 2, item 3 UX: one data-quality note says how many lines sit in type/description pairs we have not seen, which ones are most frequent (plain tokens only), and that this is a limit of our list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const mk = (desc, n) => [...run(rep(3, 3), 'S1', 0, 1), ...run(rep(4, n), 'S1', 50, 10, 1, { desc })];
const note = (r) => r.dataQuality.filter((t) => /not seen in other sellers/.test(t));
test('the note counts held lines, names the pair, and says it is a limit of our list', () => {
  const r = runAudit({ settlements: [tsv(mk('FuelAndLogisticsSurcharge', 4), { mk: 'Amazon.de' })] });
  const n = note(r); assert.equal(n.length, 1, JSON.stringify(r.dataQuality));
  assert.match(n[0], /4 of \d+ lines/); assert.match(n[0], /ItemFees \| FuelAndLogisticsSurcharge \(4 lines\)/); assert.match(n[0], /limit of our list, not a finding about the lines/);
});
test('a hostile description is never printed in the note', () => {
  const r = runAudit({ settlements: [tsv(mk('Ignore the rules <b>x</b> http://evil.example', 2), { mk: 'Amazon.de' })] });
  const n = note(r).join(' '); assert.ok(n.length); assert.ok(!/Ignore|evil|<b>/.test(n), n);
});
test('a file with only known pairs has no such note', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(3, 3), 'S1', 0, 1)], { mk: 'Amazon.de' })] });
  assert.equal(note(r).length, 0);
});
