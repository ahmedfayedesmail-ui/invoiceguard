// The bridge from the office record to the Process Lens: which of the record's own events are steps of a client case, and which
// are not. It never changes the lens (src/office/process-lens.js is untouched) and it never invents a step the record does not hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lensEventsFromRecord } from '../../src/server/lens-bridge.js';
import { buildProcessLens } from '../../src/office/process-lens.js';
import { findingKey } from '../../src/office/findings.js';

const F = (id) => ({ id, sku: 'SKU-' + id, rule: 'D1', title: id + ' went from 3.95 to 8.00', claimState: 'claimable', currency: 'EUR', money: '12.34' });
const D = (f, action, at, extra = {}) => ({ findingKey: findingKey(f), action, at, by: 'Nadia Saleh', reason: 'checked the lines', ...extra });

test('LB-1 a final office decision is one step of that item\'s case, at the time the decision was recorded', () => {
  const f1 = F('f1'), f2 = F('f2'), f3 = F('f3');
  const records = [{ clientId: 'haddad-trading', periodId: '2026-09', report: { findings: [f1, f2, f3] }, decisions: [D(f1, 'accept', '2026-10-01T09:00:00.000Z'), D(f2, 'dismiss', '2026-10-02T09:00:00.000Z'), D(f3, 'mark_filed_outside', '2026-10-03T09:00:00.000Z')] }];
  const out = lensEventsFromRecord({ records });
  assert.deepEqual(out.events.map((e) => [e.itemId, e.action, e.at]), [
    [findingKey(f1), 'accept_as_is', '2026-10-01T09:00:00.000Z'],
    [findingKey(f2), 'resolve', '2026-10-02T09:00:00.000Z'],
    [findingKey(f3), 'resolve', '2026-10-03T09:00:00.000Z'],
  ], 'a final decision did not become one case event with its own time and item');
  assert.equal(out.events.every((e) => e.clientId === 'haddad-trading' && e.periodId === '2026-09'), true, 'the case ids are not carried through');
});

test('LB-2 a deferral and a note are not steps of a case, and they are reported rather than dropped', () => {
  const f1 = F('f1'), f2 = F('f2');
  const records = [{ clientId: 'c', periodId: 'p', report: { findings: [f1, f2] }, decisions: [D(f1, 'defer', '2026-10-01T09:00:00.000Z'), D(f2, 'note', '2026-10-02T09:00:00.000Z')] }];
  const out = lensEventsFromRecord({ records });
  assert.deepEqual(out.events, [], 'a deferral or a note was turned into a step of a case');
  const byWhat = Object.fromEntries(out.unread.map((u) => [u.what, u]));
  assert.equal(byWhat.deferrals?.count, 1, 'the deferral is not reported');
  assert.equal(byWhat.notes?.count, 1, 'the note is not reported');
  assert.match(byWhat.deferrals.why, /does not say who is being waited on/, 'the page cannot explain why a deferral is not a step');
});

test('LB-3 only the decision in force counts: a finding accepted and then deferred is not a decided case', () => {
  const f1 = F('f1');
  const records = [{ clientId: 'c', periodId: 'p', report: { findings: [f1] }, decisions: [D(f1, 'accept', '2026-10-01T09:00:00.000Z'), D(f1, 'defer', '2026-10-05T09:00:00.000Z')] }];
  const out = lensEventsFromRecord({ records });
  assert.deepEqual(out.events, [], 'a superseded decision was still counted as a decided case');
  assert.equal(out.unread.find((u) => u.what === 'deferrals').count, 1);
});

test('LB-4 the lens reads these events as cases, and with no ask in the record it reports no wait instead of a zero', () => {
  const f1 = F('f1');
  const records = [
    { clientId: 'alpha', periodId: 'p1', report: { findings: [f1] }, decisions: [D(f1, 'accept', '2026-10-01T09:00:00.000Z')] },
    { clientId: 'beta', periodId: 'p1', report: { findings: [f1] }, decisions: [D(f1, 'dismiss', '2026-10-02T09:00:00.000Z')] },
  ];
  const out = lensEventsFromRecord({ records });
  const lens = buildProcessLens({ events: out.events, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(lens.rows, 2, 'two clients with the same item are not two cases');
  const stages = Object.fromEntries(lens.stages.map((s) => [s.id, s.cases]));
  assert.equal(stages.decided, 2, 'the decisions did not reach the Decided stage');
  assert.equal(stages.asked_client, 0, 'an ask was invented');
  assert.equal(lens.waits.onClient.n, 0, 'a wait was measured from an ask the record does not hold');
  assert.equal(lens.waits.onClient.medianDays, null, 'a median was shown without finished waits');
  assert.equal(out.asks.count, 0, 'the bridge claims an ask the record does not hold');
  assert.match(out.asks.why, /asked the client/, 'the bridge does not say what is missing');
});
