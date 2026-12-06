// Parent ruling (decision 1, 22:38): the excluded line names the money AND what the money is, keeping the reference, so a
// bookkeeper reconciling a total does not have to leave the line to find out what it is. "finding 7" on its own is a position,
// not a fact. Where a finding states no fee type, or several, no summary is invented for it: the reference stays alone. Both
// directions are asserted here, because a rule that only names what it can name can also silently name something it cannot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { excludedDayWords, excludedLine } from '../../src/report/report-md.js';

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

test('a finding that states no fee type keeps its day and its reference, and is given no invented name', () => {
  const lines = excludedLines(mdOf('corpus-1004'));
  // finding 9 is a D8 with no fee description in it: the day is still a fact we hold, so it prints; the fee name does not, because
  // the finding does not state one.
  assert.ok(lines.some((l) => l === '- Kept out of every total: 3.95 EUR from 23 September (finding 9), no claimable figure by design'),
    `the day or the reference was withheld from a finding with no fee type: ${lines.join(' | ')}`);
});

test('the four shapes: fee and day, fee only, day only, neither. No shape names a fee the finding does not state', () => {
  const base = { rank: 7, id: 'D7:x', currency: 'EUR', minor: 6054, why: 'no claimable figure by design' };
  const shapes = {
    'fee and day': { ...base, fee: 'FuelAndLogisticsSurcharge', dayFrom: '2026-09-17', dayTo: null },
    'fee only': { ...base, fee: 'FuelAndLogisticsSurcharge', dayFrom: null, dayTo: null },
    'day only': { ...base, fee: null, dayFrom: '2026-09-23', dayTo: null },
    neither: { ...base, fee: null, dayFrom: null, dayTo: null },
  };
  assert.equal(excludedLine(shapes['fee and day']), '- Kept out of every total: 60.54 EUR of "FuelAndLogisticsSurcharge" fees from 17 September (finding 7), no claimable figure by design');
  assert.equal(excludedLine(shapes['fee only']), '- Kept out of every total: 60.54 EUR of "FuelAndLogisticsSurcharge" fees (finding 7), no claimable figure by design');
  assert.equal(excludedLine(shapes['day only']), '- Kept out of every total: 60.54 EUR from 23 September (finding 7), no claimable figure by design');
  assert.equal(excludedLine(shapes.neither), '- Kept out of every total: 60.54 EUR (finding 7), no claimable figure by design');
  for (const [name, x] of Object.entries(shapes)) {
    if (x.fee == null) assert.ok(!excludedLine(x).includes(' of "'), `${name}: a fee name appeared where the finding states none`);
    assert.match(excludedLine(x), /\(finding 7\)/, `${name}: the reference was lost`);
  }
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
