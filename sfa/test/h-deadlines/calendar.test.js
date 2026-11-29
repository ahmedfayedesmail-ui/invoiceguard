// Fee-change calendar: a step is explained only by an event that is dated, marketplace-matched, scope-established and amount-matched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { eventsFor, publishedStepPct, isFulfilmentLine, CALENDAR_LAG_DAYS } from '../../src/engine/derive/calendar.js';

const U = 'FBAPerUnitFulfillmentFee';
const ids = (a) => a.map((e) => e.id);

test('C1 surcharge 3.5% on 2026-04-17 (US): explained when the step is 3.5%, never when it is not', () => {
  const ok = eventsFor({ markets: ['US'], day: '2026-04-17', pct: 3.5, desc: U });
  assert.deepEqual(ids(ok.explained), ['2026-04-17-0']); assert.equal(ok.held.length, 0);
  const off = eventsFor({ markets: ['US'], day: '2026-04-17', pct: 9, desc: U });
  assert.equal(off.explained.length, 0); assert.ok(off.held[0].mismatch); assert.match(off.held[0].why, /still a finding/);
});

test('C2 surcharge 1.5% to 2% on 2026-11-02 (UK, DE, FR, IT, ES): the published step is 0.49%, not 0.5% or 2%', () => {
  assert.ok(Math.abs(publishedStepPct({ ratePct: 2, previousRatePct: 1.5 }) - 0.4926) < 0.001);
  for (const m of ['UK', 'DE', 'FR', 'IT', 'ES']) assert.deepEqual(ids(eventsFor({ markets: [m], day: '2026-11-02', pct: 0.49, desc: U }).explained), ['2026-11-02-0'], m);
  assert.equal(eventsFor({ markets: ['DE'], day: '2026-11-02', pct: 2, desc: U }).explained.length, 0);
});

test('C3 peak start 2026-10-15: UK and DE are held (scope unknown), never explained; FR, IT, ES are not touched by it', () => {
  for (const m of ['UK', 'DE']) {
    const v = eventsFor({ markets: [m], day: '2026-10-15', pct: 25, desc: U });
    assert.equal(v.explained.length, 0, m); assert.ok(v.held.some((h) => h.id === '2026-10-15-0' && /no size tier/.test(h.why)), m);
  }
  for (const m of ['FR', 'IT', 'ES']) { const v = eventsFor({ markets: [m], day: '2026-10-15', pct: 25, desc: U }); assert.ok(!ids(v.held).includes('2026-10-15-0'), m); assert.equal(v.explained.length, 0, m); }
  assert.ok(eventsFor({ markets: ['DE'], day: '2026-10-15', pct: 25, desc: U }).held[0].why.includes('DE cross-border'));
});

test('C4 amountsAvailable false and explainsStep false are never used to explain; they hold', () => {
  const us = eventsFor({ markets: ['US'], day: '2026-01-15', pct: 3, desc: U });
  assert.equal(us.explained.length, 0); assert.match(us.held[0].why, /amounts were not read/);
  const eu = eventsFor({ markets: ['DE'], day: '2026-02-01', pct: 3, desc: U });
  assert.equal(eu.explained.length, 0); assert.match(eu.held[0].why, /not used to explain/);
  const y27 = eventsFor({ markets: ['US'], day: '2027-01-15', pct: 3, desc: U });
  assert.equal(y27.explained.length, 0); assert.ok(y27.held.length >= 1);
});

test('C5 a decrease event, a claim-window event and a peak end never touch an upward step', () => {
  assert.deepEqual(eventsFor({ markets: ['DE'], day: '2025-12-15', pct: 5, desc: U }).held, []);
  assert.deepEqual(eventsFor({ markets: ['US'], day: '2026-02-16', pct: 5, desc: U }).held, []);
  assert.deepEqual(eventsFor({ markets: ['UK'], day: '2027-01-15', pct: 5, desc: U }).held, []);
});

test('C6 the date window is exact: not before the event, at most the lag after it', () => {
  assert.equal(eventsFor({ markets: ['US'], day: '2026-04-16', pct: 3.5, desc: U }).explained.length, 0);
  assert.equal(eventsFor({ markets: ['US'], day: '2026-04-17', pct: 3.5, desc: U }).explained.length, 1);
  assert.equal(eventsFor({ markets: ['US'], day: '2026-04-24', pct: 3.5, desc: U }).explained.length, CALENDAR_LAG_DAYS === 7 ? 1 : 0);
  assert.equal(eventsFor({ markets: ['US'], day: '2026-04-25', pct: 3.5, desc: U }).explained.length, 0);
});

test('C7 an unreadable marketplace or a mixed set is never explained', () => {
  assert.equal(eventsFor({ markets: [], unknownMarket: true, day: '2026-04-17', pct: 3.5, desc: U }).explained.length, 0);
  assert.equal(eventsFor({ markets: ['US', 'DE'], day: '2026-04-17', pct: 3.5, desc: U }).explained.length, 0);
});

test('C8 only known fulfilment fee lines are looked at; a step on any other line gets no calendar verdict', () => {
  assert.ok(isFulfilmentLine('FBAPerUnitFulfillmentFee') && isFulfilmentLine('FBAperOrderFulfillmentFee'));
  const v = eventsFor({ markets: ['US'], day: '2026-04-17', pct: 3.5, desc: 'FBAInboundTransportationFee' });
  assert.equal(v.line, false); assert.equal(v.explained.length, 0); assert.equal(v.held.length, 0);
});

test('C9 end to end: a DE step on the peak date is held, not claimable, with the plain sentence; the same step in FR is untouched', () => {
  const run = (mk, cur) => { const g = generate({ seed: 41, periodDays: 56, startDate: '2026-08-31', marketplace: mk, currency: cur, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 45, newFee: 1100 }] }); return runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, asOf: '2026-11-29' }); };
  const de = run('Amazon.de', 'EUR').findings.find((f) => f.rule === 'D1');
  assert.equal(de.firstDay, '2026-10-15'); assert.equal(de.claimable, false); assert.equal(de.calendar.verdict, 'scheduled_change_scope_unknown'); assert.equal(de.claimState, 'needs_review'); assert.equal(de.reasons.length, 1); assert.match(de.reasons[0].text, /scheduled Amazon fee change/, 'the reason is the calendar one, not the rule generic one');
  assert.match(de.calendarNote, /A scheduled Amazon fee change falls inside this window/); assert.match(de.calendarNote, /no size tier/);
  const fr = run('Amazon.fr', 'EUR').findings.find((f) => f.rule === 'D1');
  assert.equal(fr.firstDay, '2026-10-15'); assert.equal(fr.claimable, true); assert.equal(fr.calendar, undefined, 'FR has no peak, so the peak event never excuses or holds it');
});
