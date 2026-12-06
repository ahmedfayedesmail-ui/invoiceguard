// ONE DURATION FORMATTER. The same quantity printed two ways on two surfaces is the same defect as two denominators: a
// reader cannot tell that the two numbers are the same number.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatDuration } from '../../web/app/model/duration.js';

const MIN = 60000, H = 3600000, D = 86400000;

test('DT-1 the settled rule, value by value', () => {
  assert.equal(formatDuration(0), '0 min', 'zero is 0 min');
  assert.equal(formatDuration(20000), '1 min', 'under a minute reads 1 min rather than 0 min: something happened');
  assert.equal(formatDuration(27 * MIN), '27 min', 'under an hour is whole minutes');
  assert.equal(formatDuration(58 * MIN), '58 min', 'and still whole minutes under the hour');
  assert.equal(formatDuration(59 * MIN + 40000), '1h', 'a wait that rounds up to the hour rolls into the next unit rather than printing 60 min');
  assert.equal(formatDuration(H), '1h', 'an exact hour drops the minutes');
  assert.equal(formatDuration(6 * H + 24 * MIN), '6h 24m', 'under a day is hours and minutes');
  assert.equal(formatDuration(23 * H + 59 * MIN), '23h 59m', 'and stays in hours just under the day');
  assert.equal(formatDuration(D), '1 day', 'a day is a day, in the singular');
  assert.equal(formatDuration(2 * D), '2 days', 'a whole number of days prints whole');
  assert.equal(formatDuration(1.6 * D), '1.6 days', 'up to ten days, one decimal');
  assert.equal(formatDuration(9.94 * D), '9.9 days', 'the decimal is rounded, not truncated');
  assert.equal(formatDuration(12 * D), '12 days', 'above ten days, whole days');
  assert.equal(formatDuration(null), '\u2014', 'nothing to print is a dash, never a zero');
  assert.equal(formatDuration(NaN), '\u2014', 'and an unreadable number is a dash');
});

test('DT-2 one formatter: no surface and no sentence formats a duration itself', () => {
  // The defect this replaces was four formatters in four files. A scan of the source is the guard: a new local formatter
  // has to be written past this test, not accidentally.
  const root = path.resolve(import.meta.dirname, '../..');
  const files = [
    'web/app/pages/findings.js', 'web/app/pages/process.js', 'web/app/pages/process-evidence.js',
    'web/app/model/finding.js', 'web/app/model/process-graph.js', 'web/app/pages/home.js', 'web/app/pages/check.js', 'web/app/pages/data.js',
  ];
  // A local formatter is milliseconds divided down and then quoted with a unit. Dividing by a day to count days of a log
  // is arithmetic, not formatting, and is allowed: what is not allowed is turning the result into display text.
  const localFormat = /\/\s*(?:86400000|3600000|60000)\)?\s*(?:\.toFixed\([^)]*\))?\s*\}\s*(?:\+|,)?\s*[`'"]\s*(?:days?|hours?|h|min|m)\b/;
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!localFormat.test(src), rel + ' formats a duration itself: a duration is formatted in model/duration.js');
  }
  // And the three surfaces that print a wait import the one formatter rather than a copy of it.
  for (const rel of ['web/app/pages/process.js', 'web/app/pages/process-evidence.js', 'web/app/model/finding.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(src, /from '\.\.?\/(model\/)?duration\.js'/, rel + ' imports the one formatter');
  }
});

test('DT-3 a sentence that quotes a wait and a screen that prints the same wait print the same text', async () => {
  const { PROCESSES, processLog } = await import('../../web/app/model/process-library.js');
  const { discoverProcess } = await import('../../web/app/model/process-graph.js');
  const { analyseProcess } = await import('../../web/app/model/finding.js');
  let quoted = 0;
  for (const spec of PROCESSES) {
    const graph = discoverProcess(processLog(spec.id), { activityCut: 999 });
    const r = analyseProcess(graph, { environment: 'sample', process: spec.id });
    for (const f of r.findings) {
      if (f.kind !== 'delay') continue; // a rework sentence quotes no wait, so there is nothing for it to get wrong
      const ms = f.group ? f.group.boundaryMs : f.mode_detail.medianMs;
      if (ms == null) continue;
      assert.ok(f.statement.includes(formatDuration(ms)), spec.id + ': the sentence prints the wait through the one formatter, not ' + JSON.stringify(f.statement));
      quoted += 1;
    }
  }
  assert.ok(quoted >= 5, 'the test exercised real sentences: ' + quoted);
});
