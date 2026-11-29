// Coverage counts: a seller can tell "checked and clean" from "not looked at". SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const fees = [...rep(3, 6), ...rep(3.5, 8)];
test('coverage: files, rows per file, date range, SKUs, fee types, and per rule examined and flagged', () => {
  const r = runAudit({ settlements: [tsv(run(fees, 'CV1', 0, 1))] }); const c = r.coverage;
  assert.equal(c.filesRead, 1); assert.ok(c.rowsRead > 0 && c.rowsReadByFile[0].rows === c.rowsRead);
  assert.match(c.dateRange.first, /^\d{4}-\d{2}-\d{2}$/); assert.ok(c.dateRange.first <= c.dateRange.last);
  assert.ok(c.distinctSkus >= 1); assert.deepEqual(c.feeTypes, ['FBAPerUnitFulfillmentFee']); assert.equal(c.distinctFeeTypes, 1);
  const d1 = c.perRule.find((x) => x.rule === 'D1'); assert.equal(d1.ran, true); assert.ok(d1.examined > 0); assert.equal(d1.flagged, 1);
  const d3 = c.perRule.find((x) => x.rule === 'D3'); assert.equal(d3.ran, false); assert.ok(d3.reasonNotRun);
  assert.equal(c.perRule.length, 9); assert.equal(r.health.coverage.rowsRead, c.rowsRead);
});
test('coverage: a rule that ran and flagged nothing says so, a rule that did not run gives its reason and no "checked" claim', () => {
  const r = runAudit({ settlements: [tsv(run([...rep(3, 14)], 'CV2', 0, 1))] });
  const d1 = r.coverage.perRule.find((x) => x.rule === 'D1'); assert.equal(d1.flagged, 0); assert.equal(d1.cleanOrEmpty, 'nothing flagged'); assert.equal(d1.status, 'nothing_flagged');
  const d6 = r.coverage.perRule.find((x) => x.rule === 'D6'); assert.equal(d6.cleanOrEmpty, null); assert.equal(d6.status, 'not_run'); assert.ok(d6.reasonNotRun);
});

test('coverage: clean is a boolean, true only when the rule ran, examined more than nothing and flagged nothing; D5 and uncounted rules are never clean', () => {
  const r = runAudit({ settlements: [tsv(run([...rep(3, 14)], 'CV3', 0, 1))] });
  for (const x of r.coverage.perRule) assert.equal(typeof x.clean, 'boolean', x.rule);
  const by = Object.fromEntries(r.coverage.perRule.map((x) => [x.rule, x]));
  assert.equal(by.D1.clean, true); assert.equal(by.D2.clean, true); assert.equal(by.D5.clean, false); assert.equal(by.D6.clean, false); assert.equal(by.D3.clean, false);
  const f = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'CV4', 0, 1))] }).coverage.perRule.find((x) => x.rule === 'D1'); assert.equal(f.clean, false);
});

test('state sentences carry no completeness words and D7 has its own sentence; status separates not_run from nothing_flagged', () => {
  const r = runAudit({ settlements: [tsv(run(rep(3, 6), 'CV9', 0, 4))] });
  for (const x of r.coverage.perRule) { assert.ok(['not_run', 'flagged', 'nothing_flagged', 'nothing_to_examine'].includes(x.status), x.rule); assert.ok(!/checked|\bran\b|clean|correct|verified/i.test(x.cleanOrEmpty ?? ''), x.rule); assert.ok(!/\d/.test(x.cleanOrEmpty ?? ''), x.rule); }
  const d7 = r.coverage.perRule.find((x) => x.rule === 'D7'); if (d7.status === 'nothing_flagged') assert.equal(d7.cleanOrEmpty, 'no unclassified lines among the rows read');
});
