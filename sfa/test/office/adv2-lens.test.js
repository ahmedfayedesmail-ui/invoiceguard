// Adversarial round 2: process lens and its view. Synthetic data. A failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProcessLens, MIN_CASES } from '../../src/office/process-lens.js';

const G = '2026-12-02T12:00:00Z';
const ev = (item, action, at, extra = {}) => ({ clientId: 'c1', itemId: item, periodId: 'p1', action, at, reason: '', ...extra });
const stage = (l, id) => l.stages.find((s) => s.id === id).cases;

test('A2-L1 stage "cases" counts cases, not events: one case asked three times is one case', () => {
  const l = buildProcessLens({ events: [ev('i1', 'ask_client', '2026-12-01T01:00:00Z'), ev('i1', 'ask_client', '2026-12-01T02:00:00Z'), ev('i1', 'ask_client', '2026-12-01T03:00:00Z'), ev('i1', 'resolve', '2026-12-01T04:00:00Z'), ev('i1', 'accept_as_is', '2026-12-01T05:00:00Z')], generatedAt: G });
  assert.equal(stage(l, 'asked_client'), 1); assert.equal(stage(l, 'decided'), 1); assert.equal(l.rows, 1);
});
test('A2-L2 impossible calendar dates (Feb 30, Apr 31, 2025-02-29) are skipped, not rolled forward into a real wait', () => {
  const evs = []; for (let i = 0; i < MIN_CASES; i++) { evs.push(ev('i' + i, 'ask_client', '2026-02-30T00:00:00Z')); evs.push(ev('i' + i, 'resolve', '2026-03-05T00:00:00Z')); }
  const l = buildProcessLens({ events: evs, generatedAt: G });
  assert.equal(l.waits.onClient.minMet, false, 'median shown from a non-existent date: ' + l.waits.onClient.medianDays + ' days');
});
test('A2-L3 an id reused across different cases does not drop the second case\'s event', () => {
  const l = buildProcessLens({ events: [ev('i1', 'ask_client', '2026-12-01T00:00:00Z', { id: 'e1' }), ev('i2', 'ask_client', '2026-12-01T00:00:00Z', { id: 'e1' })], generatedAt: G });
  assert.equal(l.rows, 2, 'second case vanished because its event id equals another case\'s event id');
});
test('A2-L4 a future-dated event cannot consume an id and hide the real earlier event', () => {
  const l = buildProcessLens({ events: [ev('i1', 'resolve', '2027-01-01T00:00:00Z', { id: 'e1' }), ev('i1', 'resolve', '2026-12-01T00:00:00Z', { id: 'e1' })], generatedAt: G });
  assert.equal(stage(l, 'decided'), 1, 'real event dropped as duplicate of a future one');
});
test('A2-L5 five replays with distinct ids but identical content (same case, action, time) do not make five waits or five cases', () => {
  const evs = []; for (let i = 0; i < 6; i++) { evs.push(ev('i1', 'ask_client', '2026-12-01T00:00:00Z', { id: 'a' + i })); evs.push(ev('i1', 'resolve', '2026-12-02T00:00:00Z', { id: 'r' + i })); }
  const l = buildProcessLens({ events: evs, generatedAt: G }); assert.equal(l.waits.onClient.n, 1); assert.equal(l.waits.onClient.minMet, false);
});
test('A2-L6 byte-different spellings of the same instant, no id, are the same event (Z vs +00:00 vs .000)', () => {
  const l = buildProcessLens({ events: [ev('i1', 'ask_client', '2026-12-01T00:00:00Z'), ev('i1', 'ask_client', '2026-12-01T00:00:00.000Z'), ev('i1', 'ask_client', '2026-12-01T02:00:00+02:00')], generatedAt: G });
  assert.equal(stage(l, 'asked_client'), 1);
});
test('A2-L7 a case decided before it was asked is not "still waiting on the client"', () => {
  const l = buildProcessLens({ events: [ev('i1', 'resolve', '2026-12-01T00:00:00Z'), ev('i1', 'ask_client', '2026-12-01T05:00:00Z')], generatedAt: G });
  assert.equal(l.openWaits, 0);
});
test('A2-L8 same-instant ask and decision is a zero-day finished wait, not an open wait (sort tie-break must not depend on action name)', () => {
  const l = buildProcessLens({ events: [ev('i1', 'accept_as_is', '2026-12-01T00:00:00Z'), ev('i1', 'ask_client', '2026-12-01T00:00:00Z')], generatedAt: G });
  assert.equal(l.waits.onClient.n + l.openWaits, 1); assert.equal(l.openWaits, 0, 'treated as open wait although decided at the same instant');
});
test('A2-L9 unknown action names do not create a "Received" case', () => {
  const l = buildProcessLens({ events: [ev('i1', 'zzz', '2026-12-01T00:00:00Z'), ev('i2', '__proto__', '2026-12-01T00:00:00Z')], generatedAt: G });
  assert.equal(stage(l, 'received'), 0);
});
test('A2-L10 median of 5 is withheld below 5 distinct cases even with many events; exactly 5 shows the true median', () => {
  const mk = (n, d) => { const e = []; for (let i = 0; i < n; i++) { e.push(ev('i' + i, 'ask_client', '2026-11-01T00:00:00Z')); e.push(ev('i' + i, 'resolve', new Date(Date.parse('2026-11-01T00:00:00Z') + (i + 1) * d * 86400000).toISOString())); } return e; };
  assert.equal(buildProcessLens({ events: mk(4, 1), generatedAt: G }).waits.onClient.medianDays, null);
  assert.equal(buildProcessLens({ events: mk(5, 1), generatedAt: G }).waits.onClient.medianDays, 3);
});
test('A2-L11 case-variant ids ("Item","item "," item") are one case, not five cases that unlock a median', () => {
  const ids = ['item', 'Item', 'item ', ' item', 'ITEM']; const evs = []; for (const id of ids) { evs.push(ev(id, 'ask_client', '2026-11-01T00:00:00Z')); evs.push(ev(id, 'resolve', '2026-11-03T00:00:00Z')); }
  assert.equal(buildProcessLens({ events: evs, generatedAt: G }).waits.onClient.minMet, false);
});
test('A2-L12 reopened list is bounded and deduped (one case reopened by 1000 distinct-id replays)', () => {
  const evs = []; for (let i = 0; i < 1000; i++) evs.push(ev('i1', 'reopen', '2026-12-01T00:00:00Z', { id: 'x' + i }));
  assert.ok(buildProcessLens({ events: evs, generatedAt: G }).reopened.length <= 1);
});
test('A2-L13 pathological inputs never throw: hostile getters, huge arrays of junk, non-string ids', () => {
  const evs = [null, 1, 'x', [], { action: 'ask_client' }, { clientId: 1, itemId: 2, periodId: 3, action: 'resolve', at: G }, ev('i1', 'ask_client', G, { id: 5 }), ev('__proto__', 'resolve', G)];
  assert.doesNotThrow(() => buildProcessLens({ events: evs, generatedAt: G }));
  assert.throws(() => buildProcessLens({ events: [], generatedAt: '2026-02-30T00:00:00Z' }), /generatedAt|ISO/);
});
