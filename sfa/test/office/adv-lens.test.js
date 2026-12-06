// Adversarial review of the process lens. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProcessLens, MIN_CASES } from '../../src/office/process-lens.js';
const G = '2026-12-02T00:00:00.000Z';
const ev = (item, action, day, over = {}) => ({ clientId: 'c1', itemId: item, periodId: '2026-10', action, at: new Date(Date.UTC(2026, 9, 1 + day)).toISOString(), ...over });
const lens = (events) => buildProcessLens({ events, generatedAt: G });

test('ADV-L1 minimum is on distinct cases: 1 case with 5 asks must not unlock a median', () => {
  const e = []; for (let i = 0; i < 5; i++) e.push(ev('i1', 'ask_client', i * 2)); e.push(ev('i1', 'resolve', 10));
  const l = lens(e); assert.equal(l.waits.onClient.minMet, false, 'median shown from ' + l.rows + ' case: ' + l.waits.onClient.medianDays);
});
test('ADV-L2 duplicated event (replay) must not create a 0-day wait / lower the median below the true minimum', () => {
  const e = []; for (let i = 0; i < 5; i++) { const a = ev('i' + i, 'ask_client', 0); e.push(a, { ...a }, ev('i' + i, 'resolve', 10)); }
  const l = lens(e); assert.ok(l.waits.onClient.medianDays === null || l.waits.onClient.medianDays >= 10, 'every real wait is 10 days; shown median ' + l.waits.onClient.medianDays + ' over n=' + l.waits.onClient.n);
});
test('ADV-L2b duplicated events with 3 cases must not reach the 5-case minimum', () => {
  const e = []; for (let i = 0; i < 3; i++) { const a = ev('i' + i, 'ask_client', 0); e.push(a, { ...a }, ev('i' + i, 'resolve', 10)); }
  assert.equal(lens(e).waits.onClient.minMet, false);
});
test('ADV-L3 re-asking is not a finished wait: ask, ask-again with no client reply', () => {
  const e = []; for (let i = 0; i < MIN_CASES; i++) e.push(ev('i' + i, 'ask_client', 0), ev('i' + i, 'ask_client', 1));
  const l = lens(e); assert.equal(l.waits.onClient.n, 0, 'finished waits=' + l.waits.onClient.n + ' median=' + l.waits.onClient.medianDays);
});
test('ADV-L4 ids containing the | separator must not merge or mis-split rows', () => {
  const l = lens([{ clientId: 'a|b', itemId: 'c', periodId: 'p', action: 'reopen', at: G, reason: 'x' }, { clientId: 'a', itemId: 'b|c', periodId: 'p', action: 'ask_client', at: G }]);
  assert.equal(l.rows, 2); assert.deepEqual(l.reopened.map((r) => [r.clientId, r.itemId]), [['a|b', 'c']]);
});
test('ADV-L5 non-string / object ids are not treated as distinct readable cases', () => {
  const l = lens([{ clientId: {}, itemId: {}, periodId: {}, action: 'ask_client', at: G }, { clientId: [1], itemId: 1, periodId: 'p', action: 'resolve', at: G }]);
  assert.equal(l.rows, 0, 'rows=' + l.rows); assert.ok(l.couldNotCompute.length);
});
test('ADV-L6 junk times are skipped, not parsed leniently', () => {
  const bad = ['1', '5', 'garbage', '', null, undefined, NaN, {}, [], 1e15, '12/31/2026', 'Dec 2 2026', 0, true];
  const l = lens(bad.map((at, i) => ({ clientId: 'c', itemId: 'i' + i, periodId: 'p', action: 'resolve', at })));
  assert.equal(l.rows, 0, 'junk accepted as time: ' + bad.filter((_, i) => lens([{ clientId: 'c', itemId: 'x', periodId: 'p', action: 'resolve', at: bad[i] }]).rows).map(String).join(' | '));
});
test('ADV-L7 stage "received" counts only cases with an observed received event', () => {
  const l = lens([ev('n1', 'note', 0), ev('n2', 'reopen', 0, { reason: '' })]);
  assert.equal(l.stages.find((s) => s.id === 'received').cases, 0, 'received=' + l.stages[0].cases + ' for rows that only hold a note / a reopen');
});
test('ADV-L8 reopen without reason is surfaced with empty reason; whitespace reason too', () => {
  const l = lens([ev('i', 'reopen', 0), ev('j', 'reopen', 0, { reason: '   ' }), ev('k', 'reopen', 0, { reason: 7 })]);
  assert.deepEqual(l.reopened.map((r) => r.reason.trim()), ['', '', '']);
});
test('ADV-L9 events after generatedAt are not counted as observed', () => {
  const l = lens([ev('i', 'ask_client', 400)]); assert.equal(l.rows, 0, 'event dated after generatedAt counted; open waits=' + l.openWaits);
});
test('ADV-L10 order independence and no input mutation, NaN/negative ms safe', () => {
  const e = []; for (let i = 0; i < 7; i++) e.push(ev('i' + i, 'ask_client', 0), ev('i' + i, 'resolve', 2 + i), ev('i' + i, 'note', 1));
  const a = JSON.stringify(lens(e)); const snap = JSON.stringify(e); const r = [...e].reverse(); assert.equal(JSON.stringify(lens(r)), a); assert.equal(JSON.stringify(e), snap);
  const l = lens(e); assert.equal(l.waits.onClient.medianDays, 5);
});
test('ADV-L11 median never below the smallest real wait', () => {
  const e = []; for (let i = 0; i < 6; i++) e.push(ev('i' + i, 'ask_client', 0), ev('i' + i, 'resolve', 3 + i));
  const l = lens(e); assert.ok(l.waits.onClient.medianDays >= 3 && l.waits.onClient.medianDays <= 8);
  // sub-resolution: waits of 0.004 day round to 0
  const t = []; for (let i = 0; i < 5; i++) t.push({ ...ev('s' + i, 'ask_client', 0) }, { ...ev('s' + i, 'resolve', 0), at: new Date(Date.UTC(2026, 9, 1) + 300000).toISOString() });
  assert.ok(lens(t).waits.onClient.medianDays > 0, 'rounded to ' + lens(t).waits.onClient.medianDays);
});
test('ADV-L12 huge input finishes in reasonable time (one row, many notes after asks)', () => {
  const e = []; const base = Date.UTC(2026, 9, 1); for (let i = 0; i < 60000; i++) e.push({ clientId: 'c', itemId: 'i', periodId: 'p', action: 'ask_client', at: new Date(base + i * 1000).toISOString() });
  const t0 = Date.now(); lens(e); const ms = Date.now() - t0; assert.ok(ms < 1500, '60000 ask events in one row took ' + ms + ' ms');
});
test('ADV-L13 prototype keys and hostile actions do not corrupt output', () => {
  // CHANGED (assertions only, in this test only), Wave 5.1 Phase 1, and the change is a strengthening. This test used to require
  // rows === 2, which meant an event whose action is not a step of the process (here 'toString') still counted as a case. A3-L3,
  // the failure the client asked to be resolved, requires the opposite: an action that cannot identify a step must not inflate the
  // case count. The two cannot both hold, and A3-L3 is the one with the correct behaviour. So the protection this test exists for
  // is kept and extended: prototype-key ids still do not pollute, the known-action case is still counted, the hostile action is
  // still not a case, and it is now required to be REPORTED (in `unrecognized`) rather than silently dropped.
  const l = lens([ev('__proto__', 'ask_client', 0, { clientId: '__proto__' }), ev('constructor', 'resolve', 1, { action: 'toString' })]);
  assert.equal(l.rows, 1, 'rows=' + l.rows + ' (only the case with a real step may be counted)');
  assert.equal(({}).polluted, undefined);
  assert.equal(l.unrecognized.events, 1, 'the hostile action was dropped instead of reported');
  assert.ok(l.unrecognized.actions.some((a) => a.action === 'toString' && a.count === 1), JSON.stringify(l.unrecognized));
});
