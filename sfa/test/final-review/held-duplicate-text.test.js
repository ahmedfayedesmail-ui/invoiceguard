// Round 2, claims audit B (QA 4): where report.md and the evidence pack print the amount of a finding held as possible repeats, they label it "may be double counted, unverified".
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown, evidencePack } from '../../src/export.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
test('held-duplicate amounts carry the label in report.md and the evidence pack', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 11)])] });
  const md = reportMarkdown(r, {});
  const line = md.split('\n').find((l) => /^- Money: 28\.00/.test(l)); assert.ok(line, 'the Money line exists');
  assert.match(line, /may be double counted, unverified/);
  const ev = evidencePack(r, r.findings.find((f) => f.rule === 'D1'), []).text;
  assert.match(ev, /may be double counted, unverified\): 28\.00|28\.00/);
});
import { summaryOf } from '../../src/report/summary.js';
test('the totals lines (summary and report.md) say how much of the not-claimed figure may be double counted', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 11)])] });
  const md = reportMarkdown(r, {}).split('\n').find((l) => /needs review 28\.00/.test(l)); assert.ok(md, 'the totals line exists');
  assert.match(md, /may be double counted, unverified/);
  const s = JSON.stringify(summaryOf(r, {}));
  assert.match(s, /is not claimed[^"]*may be double counted, unverified/);
  assert.equal(r.totals.byCurrency.EUR.needsReview.minor, 2800, 'the totals keep the figure (labelled, never hidden)');
});
test('no label on a clean needs-review figure', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10)])] });
  assert.doesNotMatch(reportMarkdown(r, {}), /double counted/);
});
test('B leftovers: a held-duplicate finding prints no unlabelled "charges of" figure and its formula line carries the label', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 11)])] });
  const md = reportMarkdown(r, {}), f = r.findings.find((x) => x.rule === 'D1'), ev = evidencePack(r, f, []).text;
  for (const [name, text] of [['report.md', md], ['evidence', ev]]) {
    assert.doesNotMatch(text, /charges of 28\.00/, name + ' prints an unlabelled charges figure');
    const formula = text.split('\n').find((l) => /sum over 10 fee lines/.test(l)); assert.ok(formula, name + ' has the formula');
    assert.match(formula, /may be double counted, unverified/, name + ': ' + formula);
  }
});
test('B leftovers: a clean finding keeps its "charges of" figure and an unlabelled formula', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10)])] });
  const md = reportMarkdown(r, {}); assert.match(md, /charges of \d+\.\d\d/); assert.doesNotMatch(md, /double counted/);
});
