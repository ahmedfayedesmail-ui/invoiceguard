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

test('coverage: status is not_run, flagged, nothing_flagged or nothing_to_examine; D5 never reads as cleared; there is no clean boolean', () => {
  const r = runAudit({ settlements: [tsv(run([...rep(3, 14)], 'CV3', 0, 1))] });
  for (const x of r.coverage.perRule) assert.equal(x.clean, undefined, x.rule);
  const by = Object.fromEntries(r.coverage.perRule.map((x) => [x.rule, x]));
  assert.equal(by.D1.status, 'nothing_flagged'); assert.equal(by.D6.status, 'not_run'); assert.match(by.D5.cleanOrEmpty ?? '', /never clear/);
  const f = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'CV4', 0, 1))] }).coverage.perRule.find((x) => x.rule === 'D1'); assert.equal(f.status, 'flagged');
});

test('state sentences carry no completeness words and D7 has its own sentence; status separates not_run from nothing_flagged', () => {
  const r = runAudit({ settlements: [tsv(run(rep(3, 6), 'CV9', 0, 4))] });
  for (const x of r.coverage.perRule) { assert.ok(['not_run', 'flagged', 'nothing_flagged', 'nothing_to_examine'].includes(x.status), x.rule); assert.ok(!/checked|\bran\b|clean|correct|verified/i.test(x.cleanOrEmpty ?? ''), x.rule); assert.ok(!/\d/.test(x.cleanOrEmpty ?? ''), x.rule); }
  const d7 = r.coverage.perRule.find((x) => x.rule === 'D7'); if (d7.status === 'nothing_flagged') assert.equal(d7.cleanOrEmpty, 'no unclassified lines among the rows read');
});

// Rows a file could not read are lost data: counted per file with reasons, printed, and the run is partial.
import { generate } from '../../gen/generate.js';

test('coverage: unreadable rows are counted with reasons, printed, and make the run partial (no silent data loss)', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] });
  const lines = g.files[0].split('\n').filter((l) => l !== ''); const head = lines[0].split('\t'); const ai = head.indexOf('amount'), ti = head.indexOf('total-amount');
  const data = lines.slice(2).map((l) => l.split('\t'));
  data[0][ai] = 'EUR 5.00'; // an amount the parser cannot read (currency text), never reinterpreted
  const total = data.reduce((a, c) => a + (Number(c[ai]) || 0), 0); // the summary total still matches the rows that CAN be read
  const sum = lines[1].split('\t'); sum[ti] = total.toFixed(2);
  const files = [[lines[0], sum.join('\t'), ...data.map((c) => c.join('\t'))].join('\n') + '\n', ...g.files.slice(1)];
  const r = runAudit({ settlements: files, feePreview: g.feePreview });
  assert.equal(r.partial, true, 'a run that could not read rows is partial');
  assert.ok(r.rowsSkipped > 0); assert.equal(r.rowsSkippedByFile[0].file, 0); assert.ok(r.rowsSkippedByFile[0].badAmount >= 1);
  assert.equal(r.coverage.rowsSkipped, r.rowsSkipped); assert.equal(r.coverage.rowsSkippedByFile[0].badAmount, r.rowsSkippedByFile[0].badAmount);
});
test('coverage: a fully read run is not partial and states zero rows skipped', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] });
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview });
  assert.equal(r.partial, false); assert.equal(r.rowsSkipped, 0); assert.equal(r.coverage.rowsSkipped, 0);
  assert.deepEqual(r.coverage.rowsSkippedByFile, []);
});

// Rows a file could not read are lost data: counted per file with reasons, printed, and the run is partial.
import { partialInfo } from '../../src/report/partial.js';
import { reportMarkdown } from '../../src/export.js';

test('coverage: unreadable rows are counted with reasons, printed, and make the run partial (no silent data loss)', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] });
  const lines = g.files[0].split('\n').filter((l) => l !== ''); const head = lines[0].split('\t'); const ai = head.indexOf('amount'), ti = head.indexOf('total-amount');
  const data = lines.slice(2).map((l) => l.split('\t'));
  data[0][ai] = 'EUR 5.00'; // an amount the parser cannot read (currency text), never reinterpreted
  const total = data.reduce((a, c) => a + (Number(c[ai]) || 0), 0); // the summary total still matches the rows that CAN be read
  const sum = lines[1].split('\t'); sum[ti] = total.toFixed(2);
  const files = [[lines[0], sum.join('\t'), ...data.map((c) => c.join('\t'))].join('\n') + '\n', ...g.files.slice(1)];
  const r = runAudit({ settlements: files, feePreview: g.feePreview });
  assert.equal(r.partial, true, 'a run that could not read rows is partial');
  assert.ok(r.rowsSkipped > 0); assert.equal(r.rowsSkippedByFile[0].file, 0); assert.ok(r.rowsSkippedByFile[0].badAmount >= 1);
  assert.equal(r.coverage.rowsSkipped, r.rowsSkipped); assert.equal(r.coverage.rowsSkippedByFile[0].badAmount, r.rowsSkippedByFile[0].badAmount);
  assert.match(partialInfo(r).sentence, /PARTIAL RUN: .*could not be read/);
  assert.match(reportMarkdown(r), /Rows not read: [1-9]/);
});
test('coverage: a fully read run is not partial and states zero rows skipped', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] });
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview });
  assert.equal(r.partial, false); assert.equal(r.rowsSkipped, 0); assert.equal(r.coverage.rowsSkipped, 0);
  assert.deepEqual(r.coverage.rowsSkippedByFile, []);
});
