// D1 carries baselineRefs (the rows the earlier level was read from) apart from refs (the rows carrying the excess).
// The report renders them as their own thing and never merges them into refs. A baseline from a bad file keeps the
// finding unreliable_file with nothing claimable.
import test from 'node:test';
import { keyOf } from '../../src/report/text.js';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, deriveTotals } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('baselineRefs render apart from refs, with their own count, and refs stay as they were', async () => {
  const base = fixture({});
  const i = base.report.findings.findIndex((f) => f.rule === 'D1');
  const d1 = base.report.findings[i];
  const baselineRefs = d1.refs.slice(0, 2).map((r) => ({ file: r.file, line: r.line }));
  const withB = { ...d1, baselineRefs, baselineRefsTotal: 5, baselineRefsTruncated: true };
  const report = { ...base.report, findings: base.report.findings.map((f, k) => (k === i ? withB : f)) };
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const md = dec(ents, 'report.md');
  // Round 2, security P1: mdText escapes the dots of every host-shaped run, our own file names included, so the
  // line reference is written "settlement-1\\.txt" (renders as settlement-1.txt). The property is unchanged: the
  // baseline rows are listed with their own count, apart from the rows carrying the difference.
  assert.match(md, /Earlier level .{1,2}baseline.{1,2} read from: 5 lines, first 2 listed; settlement-1\\?\.txt:\d+/);
  const ct = dec(ents, `case-text-${i + 1}.txt`);
  assert.match(ct, /Earlier level .{1,2}baseline.{1,2} read from: 5 lines, first 2 listed/);
  const json = JSON.parse(dec(ents, 'report.json'));
  // CHANGED (F1, 6 December): report.json names a finding by finding_key (src/report/report-json.js).
  const jf = json.findings.find((f) => f.finding_key === keyOf(d1.id));
  assert.equal(jf.refs.length, d1.refs.length, 'baseline rows were merged into refs');
  assert.equal(jf.baselineRefs.length, 2);
  // the "Rows" line still counts only the rows carrying the difference
  assert.ok(md.includes(`- Rows: ${d1.refsTotal ?? d1.refs.length} ${(d1.refsTotal ?? d1.refs.length) === 1 ? 'line' : 'lines'}`), 'the Rows line changed');
});
test('a baseline from a bad file leaves the finding unreliable_file and nothing claimable', async () => {
  const base = fixture({});
  const findings = base.report.findings.map((f) => (f.rule === 'D1' ? { ...f, claimState: 'unreliable_file', claimable: false, unreliable: true, submitState: undefined, baselineRefs: [{ file: f.refs[0].file, line: f.refs[0].line }], baselineRefsTotal: 1, baselineRefsTruncated: false } : f));
  const report0 = { ...base.report, findings };
  const d = deriveTotals(report0);
  const report = { ...report0, totalsByCurrency: Object.fromEntries(Object.entries(d.byCurrency).map(([c, b]) => [c, b.claimable.minor / 100])) };
  const d1 = findings.find((f) => f.rule === 'D1');
  const claimableBefore = deriveTotals(base.report).byCurrency.EUR.claimable.minor;
  assert.ok(d.byCurrency.EUR.claimable.minor < claimableBefore, 'the unreliable D1 is still in claimable');
  // Unchanged on purpose: d is deriveTotals() on the in-memory report, where a finding still carries its raw id. The key appears
  // only in the client artifact (src/report/report-json.js), so this assertion stays in the id space.
  assert.ok(d.excluded.some((x) => x.id === d1.id && x.state === 'unreliable_file'), 'the unreliable finding is not shown as kept out');
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  assert.match(dec(ents, 'report.md'), /Earlier level .{1,2}baseline.{1,2} read from: 1 line/);
});
