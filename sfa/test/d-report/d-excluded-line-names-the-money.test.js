// Parent ruling (decision 1, 22:38): the excluded line names the money AND what the money is, keeping the reference, so a
// bookkeeper reconciling a total does not have to leave the line to find out what it is. "finding 7" on its own is a position,
// not a fact. Where a finding states no fee type, or several, no summary is invented for it: the reference stays alone. Both
// directions are asserted here, because a rule that only names what it can name can also silently name something it cannot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { excludedDayWords } from '../../src/report/report-md.js';

const mdOf = (name) => {
  const c = cases().find((x) => x.name === name);
  const r = runAudit(c.input);
  assert.ok(r.ok, `${name} did not audit`);
  return reportMarkdown(r);
};
const excludedLines = (md) => md.split('\n').filter((l) => l.includes('Kept out of every total'));

test('an excluded line names the fee type and the day, and keeps its reference', () => {
  const lines = excludedLines(mdOf('corpus-1004'));
  assert.ok(lines.some((l) => l === '- Kept out of every total: 60.54 EUR of "FuelAndLogisticsSurcharge" fees from 17 September (finding 7), no claimable figure by design'),
    `the money was not named: ${lines.join(' | ')}`);
  assert.ok(lines.some((l) => l === '- Kept out of every total: 15.00 EUR of "description 1" fees from 29 September (finding 8), no claimable figure by design'),
    `the second excluded figure was not named: ${lines.join(' | ')}`);
});

test('a finding that states no fee type keeps the reference alone: no summary is invented for it', () => {
  const lines = excludedLines(mdOf('corpus-1004'));
  // finding 9 is a D8 with no fee description in it, so there is nothing truthful to name it by.
  assert.ok(lines.some((l) => l === '- Kept out of every total: 3.95 EUR (finding 9), no claimable figure by design'),
    `a finding with no fee type was given a summary: ${lines.join(' | ')}`);
});

test('every excluded line in every golden case keeps its reference and its money, and none reads "from finding N"', () => {
  let seen = 0;
  for (const c of cases()) {
    const r = runAudit(c.input);
    if (!r.ok) continue;
    for (const l of excludedLines(reportMarkdown(r))) {
      seen += 1;
      assert.match(l, /\(finding \d+\)|\(a finding\)/, `${c.name}: the reference was lost: ${l}`);
      assert.ok(!l.includes('from finding'), `${c.name}: the old wording is still there: ${l}`);
      assert.match(l, /(?:[\d.,]+ [A-Z]{3}|a figure withheld|a figure with no currency|a figure)/, `${c.name}: no money in the line: ${l}`);
    }
  }
  assert.ok(seen > 0, 'no excluded line was produced by any case, so this test proved nothing');
});

test('the day words: one day, a range inside a month, a range across months, and nothing invented from a bad date', () => {
  assert.equal(excludedDayWords('2026-09-17', null), '17 September');
  assert.equal(excludedDayWords('2026-03-03', '2026-03-05'), '3-5 March');
  assert.equal(excludedDayWords('2026-09-29', '2026-10-12'), '29 September to 12 October');
  assert.equal(excludedDayWords(null, null), null);
  assert.equal(excludedDayWords('not-a-day', null), null);
  assert.equal(excludedDayWords('2026-02-30', null), null, 'a date that does not exist must not become words');
});
