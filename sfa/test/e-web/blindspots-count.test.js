// QA: the page said "What this audit did not check (0)" beside a summary saying "3 rules did not run ... under what could not
// be checked". The heading must count the same list the reader sees, and that list must hold every gap the export knows about,
// including each rule that did not run. The engine's own short list of plain sentences is a fallback, never a replacement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotList } from '../../web/ui/claim.js';
import { runAudit } from '../../src/engine.js';
import { reportJson } from '../../src/report/report-json.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

// A settlement with a Fee Preview-shaped fee line but no Fee Preview file: D3/D4 cannot run, so the engine records rules not run.
const text = tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10)], { mk: 'Amazon.com' });
const report = runAudit({ settlements: [text] });

test('the heading counts the export list, so every rule that did not run is in the count', () => {
  const json = reportJson(report, {});
  const list = blindSpotList(json);
  assert.ok(Array.isArray(list), 'the page must get a list for a real report');
  assert.equal(list.length, json.blindSpots.length, 'the count is the list the reader sees');
  const notRun = (report.health?.rulesNotRun ?? []).reduce((n, x) => n + (x?.rules?.length ?? 0), 0);
  if (notRun > 0) {
    const inList = list.filter((b) => String(b.code ?? '').startsWith('RULE_NOT_RUN'));
    assert.ok(inList.length > 0, 'rules that did not run must appear in the list');
    assert.ok(list.length >= notRun, 'the count must be at least the number of rules that did not run');
  }
});

test('the engine\'s plain-sentence list is a fallback, never a replacement for the export list', () => {
  const json = reportJson(report, {});
  const withBoth = { ...json, health: { ...(json.health ?? {}), blindSpots: ['one engine sentence'] } };
  const list = blindSpotList(withBoth);
  assert.equal(list.length, json.blindSpots.length, 'the engine list must not shorten the count');
  assert.ok(!list.some((b) => b.code === 'ENGINE_NOTE'), 'the export list wins when it is present');
});

test('with no structured list at all the plain sentences are still shown, and with nothing there is no list', () => {
  const strings = blindSpotList({ health: { blindSpots: ['a sentence'] } });
  assert.equal(strings.length, 1);
  assert.equal(strings[0].what, 'a sentence', 'the engine sentence is shown as written');
  assert.equal(blindSpotList({ health: { blindSpots: [] } }), null, 'an empty engine list is not a list of gaps');
});
