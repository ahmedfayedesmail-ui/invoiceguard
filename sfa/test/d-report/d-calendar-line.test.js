// The report renders the engine's calendar sentence and code, writes none of its own, and refuses a claimable calendar finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, claimStateOf } from '../../src/report/index.js';
import { calendarLine } from '../../src/report/calendar-line.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);

test('calendarLine prints the engine sentence with its code, or the code with "description unavailable", or nothing', () => {
  assert.equal(calendarLine({}), null);
  assert.equal(calendarLine({ calendar: { state: 'x' } }), null);
  assert.equal(calendarLine({ calendar: { code: 'CAL_RATE_MISMATCH', text: 'The published rate differs.' } }), 'The published rate differs. (CAL_RATE_MISMATCH)');
  assert.match(calendarLine({ calendar: { code: 'CAL_NEW_CODE' } }), /CAL_NEW_CODE.*description is unavailable/);
  assert.equal(calendarLine({ calendar: { code: 'not a code <b>' } }), null, 'a code that is not a code is not printed');
});

test('a needs_review calendar finding shows the engine sentence in report.md and the case text; a claimable one is refused', async () => {
  const base = fixture({});
  const cal = { state: 'unexplained', code: 'CAL_RATE_MISMATCH', text: 'No published step we hold accounts for this difference. This is not proof of an overcharge.' };
  const nr = base.report.findings.findIndex((f) => claimStateOf(f) === 'needs_review');
  const cl = base.report.findings.findIndex((f) => claimStateOf(f) === 'claimable' && typeof f.money === 'number');
  assert.ok(nr >= 0 && cl >= 0, 'vacuous: the fixture lacks a needs_review or claimable finding');
  const put = (i) => ({ ...base.report, findings: base.report.findings.map((f, j) => (j === i ? { ...f, calendar: cal } : f)) });
  let ents;
  try { ents = readZip((await buildBundle(put(nr), { generatedAt: GEN_AT, sources: base.sources })).zip); } catch (e) { assert.fail(`needs_review calendar finding refused: ${e.message}`); }
  assert.match(dec(ents, 'report.md'), /Fee calendar: No published step we hold accounts for this difference\. This is not proof of an overcharge\. \\?\(CAL\\?_RATE\\?_MISMATCH\\?\)/);
  const caseText = ents.filter((e) => /^case-text-/.test(e.name)).map((e) => new TextDecoder().decode(e.bytes)).join('\n');
  assert.match(caseText, /Fee calendar: No published step/);
  await assert.rejects(() => buildBundle(put(cl), { generatedAt: GEN_AT, sources: base.sources }), /CALENDAR_CLAIMABLE|claimable/i);
});
