// Adversarial round 3: process-lens.js. A failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProcessLens } from '../../src/office/process-lens.js';
const G = '2026-06-30T00:00:00Z';
const ev = (item, action, at, extra = {}) => ({ clientId: 'c', itemId: item, periodId: 'p', action, at, ...extra });
const lens = (events) => buildProcessLens({ events, generatedAt: G });

test('A3-L1 one real case spelled with zero-width/NBSP/NFD variants must not unlock a median', () => {
  const ids = ['item', 'item\u200b', 'item\u200b\u200b', 'item\u200c', 'item\u2060', 'it\u0435m', 'item\u0301'];
  const events = ids.flatMap((id, i) => [ev(id, 'ask_client', '2026-06-01T00:00:00Z'), ev(id, 'resolve', `2026-06-0${i + 2}T00:00:00Z`)]);
  const l = lens(events); assert.equal(l.waits.onClient.minMet, false, 'median shown from ' + l.waits.onClient.n + ' "cases": ' + l.waits.onClient.medianDays);
});
test('A3-L2 NFC vs NFD spelling of one id are one case', () => {
  const a = 'caf\u00e9', b = 'cafe\u0301'; const l = lens([ev(a, 'ask_client', '2026-06-01T00:00:00Z'), ev(b, 'resolve', '2026-06-02T00:00:00Z')]);
  assert.equal(l.rows, 1);
});
test('A3-L3 events with only an unknown action or a note create a "case" in rows and in the undecided count', () => {
  const l = lens([ev('x', 'frobnicate', '2026-06-01T00:00:00Z'), ev('y', 'note', '2026-06-01T00:00:00Z')]);
  assert.equal(l.rows, 0, 'rows=' + l.rows + ' couldNotCompute=' + JSON.stringify(l.couldNotCompute));
});
test('A3-L4 a case decided BEFORE it was asked is in no wait count and no open count and no message explains it', () => {
  const l = lens([ev('x', 'resolve', '2026-06-01T00:00:00Z'), ev('x', 'ask_client', '2026-06-02T00:00:00Z')]);
  assert.ok(l.limits.concat(l.couldNotCompute).some((m) => /before|order/i.test(m)), 'silent: ' + JSON.stringify([l.stages.map((s) => s.cases), l.openWaits, l.waits.onClient.n]));
});
test('A3-L5 impossible dates: 2026-02-30, 2026-04-31, 2025-02-29, hour 24, second 60, offset +99:99, lower-case t/z are refused', () => {
  for (const at of ['2026-02-30T00:00:00Z', '2026-04-31T00:00:00Z', '2025-02-29T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T00:00:60Z', '2026-01-01T00:00:00+99:99', '2026-01-01t00:00:00z', '2026-01-01T00:00:00+24:00', '2026-01-01T00:00:00+00:60']) {
    const l = lens([ev('x', 'ask_client', at)]); assert.equal(l.stages[1].cases, 0, 'accepted ' + at);
  }
});
test('A3-L6 a leap day is accepted and an event stamped the same instant in two zone spellings dedupes', () => {
  const l = lens([ev('x', 'ask_client', '2024-02-29T12:00:00Z'), ev('x', 'ask_client', '2024-02-29T13:00:00+01:00')]);
  assert.equal(l.stages[1].cases, 1); assert.match(l.limits.join(' '), /1 repeated/);
});
test('A3-L7 replay with a different id cannot erase or create a wait; content dedupe is per case, so identical events in two cases both count', () => {
  const l = lens([ev('a', 'ask_client', '2026-06-01T00:00:00Z', { id: 1 }), ev('b', 'ask_client', '2026-06-01T00:00:00Z', { id: 1 })]); assert.equal(l.stages[1].cases, 2);
});
test('A3-L8 median displayed has no more precision than the data (even-count average of 4-dp rounded values)', () => {
  const mk = (i, secs) => [ev('i' + i, 'ask_client', '2026-06-01T00:00:00Z'), ev('i' + i, 'resolve', new Date(Date.parse('2026-06-01T00:00:00Z') + secs * 1000).toISOString())];
  const l = lens([1, 2, 3, 4, 5, 6].flatMap((i) => mk(i, i * 7)));
  const m = l.waits.onClient.medianDays; assert.equal(Math.round(m * 10000) / 10000, m, 'median ' + m);
});
test('A3-L9 reopened list grows without bound across cases (bounded output claim)', () => {
  const events = []; for (let i = 0; i < 3000; i++) events.push(ev('i' + i, 'reopen', '2026-06-01T00:00:00Z', { reason: 'r' }));
  const l = lens(events); assert.ok(l.reopened.length <= 200, 'reopened list has ' + l.reopened.length + ' entries');
});
test('A3-L10 reopen-only case counts as Came back but not Received (stage totals consistent)', () => {
  const l = lens([ev('x', 'reopen', '2026-06-01T00:00:00Z')]); assert.equal(l.stages[0].cases, 0, 'received=' + l.stages[0].cases + ' rows=' + l.rows);
});
test('A3-L11 hostile generatedAt/events do not throw or poison: __proto__ ids, array events, getter that throws', () => {
  const l = lens([ev('__proto__', 'ask_client', '2026-06-01T00:00:00Z'), ev('constructor', 'resolve', '2026-06-01T00:00:00Z'), null, 5, [], { get action() { return 'ask_client'; }, clientId: 'c', itemId: 'z', periodId: 'p', at: '2026-06-01T00:00:00Z' }]);
  assert.equal(l.rows, 3);
});
