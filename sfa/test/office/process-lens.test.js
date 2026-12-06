// Process lens: what actually happened to each case, from the case events the workspace already holds.
// Red-first: PL-1..PL-9 were written and run before src/office/process-lens.js existed (module not found), then implemented.
// The lens never invents a stage, never shows a median below the minimum case count, and never carries money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProcessLens, MIN_CASES, PROCESS_LENS_FORMAT } from '../../src/office/process-lens.js';

const at = (day, hour = 9) => `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const ev = (over = {}) => ({
  id: 'E-' + Math.random().toString(16).slice(2), clientId: 'c1', itemId: 'i1', periodId: 'p1', runId: 'r1', fingerprint: 'f1',
  action: 'ask_client', by: 'A', at: at(1), reason: 'missing invoice', ...over,
});
const gen = '2026-12-01T00:00:00.000Z';

// A row that goes received -> asked_client -> resolved, with a controllable wait.
const row = (i, askDay, resolveDay) => ([
  ev({ itemId: 'i' + i, action: 'note', note: 'seen', at: at(1, 8) }),
  ev({ itemId: 'i' + i, action: 'ask_client', askedOn: '2026-11-01', at: at(askDay) }),
  ev({ itemId: 'i' + i, action: 'resolve', reason: 'client sent it', at: at(resolveDay) }),
]);

test('PL-1 an empty workspace yields no numbers and says so, it does not show zero days', () => {
  const r = buildProcessLens({ events: [], generatedAt: gen });
  assert.equal(r.format, PROCESS_LENS_FORMAT);
  assert.equal(r.rows, 0);
  assert.equal(r.waits.onClient.medianDays, null);
  assert.equal(r.waits.onClient.minMet, false);
  assert.ok(r.limits.some((l) => /no case events/i.test(l)));
});

test('PL-2 a median is shown only when at least the minimum number of cases back it', () => {
  const few = [row(1, 2, 6)].flat(); // one case, wait 4 days
  const rFew = buildProcessLens({ events: few, generatedAt: gen });
  assert.equal(rFew.waits.onClient.n, 1);
  assert.equal(rFew.waits.onClient.minMet, false);
  assert.equal(rFew.waits.onClient.medianDays, null, 'below the minimum the number must be withheld, not shown with a caveat');
  const many = [];
  for (let i = 1; i <= MIN_CASES; i += 1) many.push(...row(i, 2, 6));
  const rMany = buildProcessLens({ events: many, generatedAt: gen });
  assert.equal(rMany.waits.onClient.n, MIN_CASES);
  assert.equal(rMany.waits.onClient.minMet, true);
  assert.equal(rMany.waits.onClient.medianDays, 4);
});

test('PL-3 the median is the real median of the waits, including an even count', () => {
  // waits 2,4,6,10,12,14 days; even count, so the median is the mean of 6 and 10
  const events = [row(1, 2, 4), row(2, 2, 6), row(3, 2, 8), row(4, 2, 12), row(5, 2, 14), row(6, 2, 16)].flat();
  const r = buildProcessLens({ events, generatedAt: gen });
  assert.equal(r.waits.onClient.n, 6);
  assert.equal(r.waits.onClient.medianDays, 8, 'even count: the mean of the two middle waits');
});

test('PL-4 a case still waiting on the client is counted as open, never averaged in as if it had finished', () => {
  const events = [];
  for (let i = 1; i <= MIN_CASES; i += 1) events.push(...row(i, 2, 6));
  events.push(ev({ itemId: 'i99', action: 'ask_client', askedOn: '2026-11-10', at: at(10) }));
  const r = buildProcessLens({ events, generatedAt: gen });
  assert.equal(r.waits.onClient.n, MIN_CASES, 'the open case does not join the finished waits');
  assert.equal(r.openWaits, 1);
  assert.ok(r.limits.some((l) => /still waiting on the client/i.test(l)));
});

test('PL-5 a reopened case is listed with its reason in words, and its count is real', () => {
  const events = [
    ...row(1, 2, 6),
    ev({ itemId: 'i1', action: 'reopen', reason: 'the evidence changed', at: at(20) }),
  ];
  const r = buildProcessLens({ events, generatedAt: gen });
  assert.equal(r.reopened.length, 1);
  assert.equal(r.reopened[0].reason, 'the evidence changed');
  assert.equal(r.reopened[0].itemId, 'i1');
  assert.equal(r.stages.find((s) => s.id === 'reopened').cases, 1);
});

test('PL-6 stages count only actions that happened; an empty stage shows zero, it is never invented', () => {
  const r = buildProcessLens({ events: [ev({ action: 'ask_client' })], generatedAt: gen });
  const received = r.stages.find((s) => s.id === 'received');
  assert.equal(received.cases, 1, 'a case with any event was received');
  assert.equal(r.stages.find((s) => s.id === 'decided').cases, 0);
});

test('PL-7 an event with an unreadable time is reported as not computed, not silently dropped', () => {
  const events = [...row(1, 2, 6), ev({ itemId: 'i7', at: 'not-a-time' })];
  const r = buildProcessLens({ events, generatedAt: gen });
  assert.equal(r.skipped, 1);
  assert.ok(r.couldNotCompute.some((c) => /could not be read/i.test(c)));
});

test('PL-8 the lens carries no money and no clock of its own', () => {
  const r = buildProcessLens({ events: row(1, 2, 6), generatedAt: gen });
  const text = JSON.stringify(r);
  assert.ok(!/amount|total|money|currency/i.test(text), 'no money field anywhere in the result');
  assert.throws(() => buildProcessLens({ events: [], generatedAt: undefined }), /generatedAt/, 'the caller supplies the clock');
});

test('PL-9 the same events give the same answer twice (deterministic, order-independent)', () => {
  const events = [...row(1, 2, 6), ...row(2, 3, 7)];
  const a = buildProcessLens({ events, generatedAt: gen });
  const b = buildProcessLens({ events: [...events].reverse(), generatedAt: gen });
  assert.deepEqual(a, b);
});
