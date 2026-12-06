// B3b-1: claim-by clock. Windows are caller-supplied and sourced; nothing here knows a number of days. All data below is SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { windowStatus, claimClock, clocksFor } from '../../src/office/claim-clock.js';
import { checklistOf, makeSignoff } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const SRC = readFileSync(fileURLToPath(new URL('../../src/office/claim-clock.js', import.meta.url)), 'utf8');
// SYNTHETIC window: a test value, not an Amazon rule.
const W = (over = {}) => ({ market: 'ES', days: 45, sourceId: 'syn.window.1', source: 'https://example.invalid/synthetic', status: 'official-read', reviewedOn: '2026-12-01', ...over });
const SOURCES = { claims: [{ id: 'syn.window.1', markets: ['ES'], status: 'official-read' }, { id: 'syn.forum', markets: ['ES'], status: 'forum-amazon-labelled' }] };
const VERDICT = /\b(owed|wrong|fraud|overcharg\w*|illegal|entitled|will be paid|guilty|error by amazon)\b/i;

test('no window supplied: "window not verified", and no date and no day count anywhere in the result', () => {
  const c = claimClock({ market: 'ES', window: undefined, anchorDay: '2026-10-01', asOf: '2026-11-01' });
  assert.equal(c.status, 'not_verified'); assert.match(c.text, /window not verified/); assert.equal(c.deadlineDay, undefined); assert.equal(c.daysLeft, undefined); assert.ok(!/\d{4}-\d{2}-\d{2}|\d+ days/.test(c.text));
});
test('a window that is not official-read, has a bad day count, no https source, no review date or another market is not verified', () => {
  for (const w of [W({ status: 'forum-amazon-labelled' }), W({ status: 'third-party' }), W({ status: 'unverified' }), W({ days: 0 }), W({ days: -3 }), W({ days: 12.5 }), W({ days: '45' }), W({ days: 99999 }), W({ source: '' }), W({ source: 'http://x.invalid' }), W({ reviewedOn: 'soon' }), W({ market: 'DE' }), null, 'x', []]) {
    const c = claimClock({ market: 'ES', window: w, anchorDay: '2026-10-01', asOf: '2026-11-01' }); assert.equal(c.status, 'not_verified', JSON.stringify(w)); assert.equal(c.deadlineDay, undefined);
  }
});
test('verified window: deadline is anchor plus days, days left counts to it, last day is 0, the day after is expired', () => {
  const at = (asOf) => claimClock({ market: 'ES', window: W(), anchorDay: '2026-10-01', asOf });
  assert.equal(at('2026-10-10').deadlineDay, '2026-11-15'); assert.equal(at('2026-10-10').daysLeft, 36); assert.equal(at('2026-10-10').status, 'open');
  assert.equal(at('2026-11-15').daysLeft, 0); assert.equal(at('2026-11-15').status, 'open'); assert.match(at('2026-11-15').text, /last day/);
  assert.equal(at('2026-11-16').status, 'past'); assert.equal(at('2026-11-16').daysLeft, -1); assert.match(at('2026-11-16').text, /passed/);
});
test('calendar arithmetic: month ends, leap day, year end', () => {
  const d = (anchorDay, days) => claimClock({ market: 'ES', window: W({ days }), anchorDay, asOf: '2020-01-01' }).deadlineDay;
  assert.equal(d('2028-02-01', 30), '2028-03-02'); assert.equal(d('2027-02-01', 30), '2027-03-03'); assert.equal(d('2026-12-20', 20), '2027-01-09'); assert.equal(d('2026-01-31', 1), '2026-02-01');
});
test('an anchor date that is missing or not a real calendar day gives no deadline, even with a verified window', () => {
  for (const a of [undefined, null, '', '2026-02-30', '2026-13-01', '01/10/2026', 20261001]) { const c = claimClock({ market: 'ES', window: W(), anchorDay: a, asOf: '2026-11-01' }); assert.equal(c.status, 'no_anchor', String(a)); assert.equal(c.deadlineDay, undefined); assert.match(c.text, /start date unknown/); }
  assert.throws(() => claimClock({ market: 'ES', window: W(), anchorDay: '2026-10-01', asOf: 'tomorrow' }), /asOf/);
});
test('a window is checked against the sources list when one is given: unknown id, wrong market or non-official status is not verified', () => {
  assert.equal(windowStatus(W(), 'ES', SOURCES).ok, true);
  assert.equal(windowStatus(W({ sourceId: 'nope' }), 'ES', SOURCES).ok, false);
  assert.equal(windowStatus(W({ sourceId: 'syn.forum' }), 'ES', SOURCES).ok, false);
  assert.equal(windowStatus(W(), 'ES', { claims: [{ id: 'syn.window.1', markets: ['DE'], status: 'official-read' }] }).ok, false);
});
test('the repo market sources file is consulted, not copied: its status values are the only ones accepted', () => {
  const doc = JSON.parse(readFileSync(fileURLToPath(new URL('../../docs/research/data/eu-market-sources.json', import.meta.url)), 'utf8'));
  for (const c of doc.claims) assert.ok(doc.statuses.includes(c.status)); assert.ok(doc.statuses.includes('official-read'));
  assert.equal(windowStatus(W({ sourceId: doc.claims[0].id }), 'XX', doc).ok, false, 'a synthetic window for a market the source does not list is refused');
});
test('static: the module has no hard-coded claim window (no day-count literal assigned or compared)', () => {
  const code = SRC.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(!/\bdays\s*(=|:|===|>=|<=|>|<)\s*\d/.test(code.replace(/w\.days < 1 \|\| w\.days > MAX_DAYS/, '')), 'no literal day count');
  assert.ok(!/\b(60|61|90|18 months|365)\b/.test(code.replace(/MAX_DAYS\s*=\s*3650/, '')), 'no Amazon-looking window number');
});
test('texts carry no verdict words', () => {
  for (const c of [claimClock({ market: 'ES', window: W(), anchorDay: '2026-10-01', asOf: '2026-10-10' }), claimClock({ market: 'ES', window: W(), anchorDay: '2026-10-01', asOf: '2026-12-31' }), claimClock({ market: 'ES', asOf: '2026-11-01' }), claimClock({ market: 'ES', window: W(), asOf: '2026-11-01' })]) assert.ok(!VERDICT.test(c.text), c.text);
});
test('clocksFor maps finding keys; reads findings only; findings are untouched', () => {
  const fs = [mkFinding({ id: 'A', money: 10 }), mkFinding({ id: 'B', money: 20 }), mkFinding({ id: 'C', claimState: 'estimate_only', extraMoney: 5, money: null })];
  const run = deepFreeze({ runId: 'r', ruleVersion: 'v', report: mkReport(fs) }); const before = JSON.stringify(run);
  const anchors = { [findingKey(fs[0])]: '2026-10-01', [findingKey(fs[1])]: '2026-06-01' };
  const m = clocksFor({ run, market: 'ES', window: W(), anchors, asOf: '2026-11-10' });
  assert.equal(m.get(findingKey(fs[0])).status, 'open'); assert.equal(m.get(findingKey(fs[1])).status, 'past'); assert.equal(m.get(findingKey(fs[2])).status, 'no_anchor');
  assert.equal(JSON.stringify(run), before);
});
test('sign-off: an expired item in the review lanes is a blocker until the office decides dismiss, defer-is-not-enough, or filed outside; unverified windows only warn', () => {
  const fs = [mkFinding({ id: 'A', money: 10 }), mkFinding({ id: 'B', money: 20 })]; const run = deepFreeze({ runId: 'r', ruleVersion: 'v', report: mkReport(fs) });
  const anchors = { [findingKey(fs[0])]: '2026-10-01', [findingKey(fs[1])]: '2026-10-01' };
  const clocks = clocksFor({ run, market: 'ES', window: W(), anchors, asOf: '2026-12-31' });
  let list = []; let i = 0; for (const f of fs) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'r', by: 'J' }, at: NOW(i++) }));
  const cl = checklistOf({ run, decisions: list, clocks }); const row = cl.find((c) => c.id === 'claim_window_open'); assert.ok(row.blocker && !row.ok && row.count === 2);
  assert.throws(() => makeSignoff({ signoffs: [], clientId: 'c1', periodId: 'p1', action: 'request_review', by: 'P', run, decisions: list, at: NOW(9), clocks }), /past its claim-by date/);
  assert.ok(checklistOf({ run, decisions: list }).every((c) => c.id !== 'claim_window_open'), 'no clocks supplied: checklist is exactly what it was');
  const accepted = list;
  for (const f of fs) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'mark_filed_outside', reason: 'filed by phone', by: 'J' }, at: NOW(i++) }));
  assert.equal(checklistOf({ run, decisions: list, clocks }).find((c) => c.id === 'claim_window_open').ok, true);
  const unv = clocksFor({ run, market: 'ES', window: undefined, anchors, asOf: '2026-12-31' }); const u = checklistOf({ run, decisions: accepted, clocks: unv }).find((c) => c.id === 'claim_window_unverified');
  assert.ok(u && !u.blocker && u.count === 2); assert.equal(checklistOf({ run, decisions: accepted, clocks: unv }).find((c) => c.id === 'claim_window_open').ok, true, 'an unverified window never blocks');
  assert.equal(checklistOf({ run, decisions: list, clocks: unv }).find((c) => c.id === 'claim_window_unverified').count, 0, 'filed outside settles it');
  assert.ok(row.text && !VERDICT.test(row.text));
});
test('a deferred expired item still blocks; a window moving to verified does not change claimState or money', () => {
  const f = mkFinding({ id: 'A', money: 10 }); const run = deepFreeze({ runId: 'r', ruleVersion: 'v', report: mkReport([f]) }); const k = findingKey(f);
  const list = appendDecision([], makeDecision({ decisions: [], clientId: 'c1', run, input: { findingKey: k, action: 'defer', reason: 'later', by: 'J' }, at: NOW() }));
  const clocks = clocksFor({ run, market: 'ES', window: W(), anchors: { [k]: '2026-01-01' }, asOf: '2026-12-31' });
  assert.equal(checklistOf({ run, decisions: list, clocks }).find((c) => c.id === 'claim_window_open').ok, false);
  assert.equal(f.claimState, 'claimable'); assert.equal(f.money, 10);
});
