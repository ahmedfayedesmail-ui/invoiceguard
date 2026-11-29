// Fee-change calendar: a step is explained only by an event that is dated, marketplace-matched, scope-established and amount-matched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { applyFeeCalendar, eventsFor, publishedStepPct, isFulfilmentLine, CALENDAR_LAG_DAYS, CALENDAR_CODES } from '../../src/engine/derive/calendar.js';

const U = 'FBAPerUnitFulfillmentFee';
const ids = (a) => a.map((e) => e.id);

// structured schema of the research file (scopeStructured, published, explainsPlainFbaStep)
const EV = (o) => ({ id: 'T-0', date: '2026-09-01', what: 'test', sources: ['https://example.invalid/x'], marketplaces: ['DE'], feeTypes: ['fba_fulfilment'], direction: 'increase', explainsStep: true, explainsPlainFbaStep: true,
  scopeStructured: { fees: ['fba_fulfilment'], stores: ['DE'], programmes: ['FBA'], sizeTiers: 'all', deliveryTypes: 'not_stated' }, published: { kind: 'rate_pct', ratePct: 4, previousRatePct: 0 }, ...o });
const run1 = (ev, pct = 4) => eventsFor({ markets: ['DE'], day: '2026-09-01', pct, desc: U, events: [ev] });

test('C1 surcharge 3.5% on 2026-04-17 (US): explained when the step is 3.5%; any other step is reported, never held, and says the published change does not account for it', () => {
  const ok = eventsFor({ markets: ['US'], day: '2026-04-17', pct: 3.5, desc: U });
  assert.deepEqual(ids(ok.explained), ['2026-04-17-0']); assert.equal(ok.held.length, 0); assert.equal(ok.mismatched.length, 0);
  const off = eventsFor({ markets: ['US'], day: '2026-04-17', pct: 9, desc: U });
  assert.equal(off.explained.length, 0); assert.equal(off.held.length, 0, 'a compared amount that does not match is a finding, not a hold');
  assert.equal(off.mismatched[0].code, 'CAL_RATE_MISMATCH'); assert.match(off.mismatched[0].why, /does not account for it/); assert.ok(!/size tier/.test(off.mismatched[0].why), 'a fuel surcharge has no size scope');
});

test('C2 surcharge 1.5% to 2% on 2026-11-02 (UK, DE, FR, IT, ES): the published step is 0.49%, not 0.5% or 2%', () => {
  assert.ok(Math.abs(publishedStepPct({ ratePct: 2, previousRatePct: 1.5 }) - 0.4926) < 0.001);
  for (const m of ['UK', 'DE', 'FR', 'IT', 'ES']) assert.deepEqual(ids(eventsFor({ markets: [m], day: '2026-11-02', pct: 0.49, desc: U }).explained), ['2026-11-02-0'], m);
  assert.equal(eventsFor({ markets: ['DE'], day: '2026-11-02', pct: 2, desc: U }).explained.length, 0);
});

test('C3 peak start 2026-10-15: inside the published tier range it holds (tier unknown); outside it is reported; FR, IT, ES are not touched by it', () => {
  for (const [m, inside, outside] of [['DE', 6.5, 25], ['UK', 3, 25]]) {
    const hi = eventsFor({ markets: [m], day: '2026-10-15', pct: inside, desc: U });
    assert.equal(hi.explained.length, 0, m); assert.equal(hi.held[0].code, 'CAL_SCOPE_SIZE_UNKNOWN', m); assert.match(hi.held[0].why, /no size tier or delivery type/); assert.equal(hi.mismatched.length, 0);
    const out = eventsFor({ markets: [m], day: '2026-10-15', pct: outside, desc: U });
    assert.equal(out.explained.length, 0, m); assert.equal(out.held.length, 0, m); assert.equal(out.mismatched[0].code, 'CAL_TIER_STEP_NOT_PUBLISHED', m); assert.ok(!/size tier or delivery type, so the file cannot/.test(out.mismatched[0].why));
  }
  for (const m of ['FR', 'IT', 'ES']) { const v = eventsFor({ markets: [m], day: '2026-10-15', pct: 25, desc: U }); assert.ok(![...v.held, ...v.mismatched].some((h) => h.id === '2026-10-15-0'), m); assert.equal(v.explained.length, 0, m); }
  assert.ok(eventsFor({ markets: ['DE'], day: '2026-10-15', pct: 6.5, desc: U }).held[0].why.includes('DE cross-border'));
});

test('C3b two steps of different size on the same peak date never read the same, and neither reuses the other cause', () => {
  const a = eventsFor({ markets: ['DE'], day: '2026-10-15', pct: 10.34, desc: U }).mismatched[0], b = eventsFor({ markets: ['DE'], day: '2026-10-15', pct: 55.17, desc: U }).mismatched[0];
  assert.notEqual(a.why, b.why); assert.match(a.why, /10\.34%/); assert.match(b.why, /55\.17%/);
  const hold = eventsFor({ markets: ['DE'], day: '2026-10-15', pct: 6.5, desc: U }).held[0];
  assert.notEqual(hold.why, a.why); assert.notEqual(hold.code, a.code);
  const codes = Object.values(CALENDAR_CODES); assert.equal(new Set(codes.map((c) => c.text({ observedPct: 1, rangePct: [1, 2], publishedPct: 1, excludes: [] }))).size, codes.length, 'one sentence per code');
});

test('C4 amountsAvailable false and explainsStep false are never used to explain; they hold, naming the missing input', () => {
  const noAmounts = run1(EV({ published: { kind: 'average_only', amountsAvailable: false } })); assert.equal(noAmounts.explained.length, 0); assert.equal(noAmounts.held[0].code, 'CAL_NO_RATE_PUBLISHED');
  const unread = run1(EV({ explainsStep: false })); assert.equal(unread.explained.length, 0); assert.equal(unread.held[0].code, 'CAL_NOT_CLASSIFIED');
  const irrelevant = run1(EV({ explainsPlainFbaStep: false })); assert.equal(irrelevant.explained.length + irrelevant.held.length + irrelevant.mismatched.length, 0, 'an event that is not about a plain fulfilment line is neither used nor held on');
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

test('C17 a change published AFTER the step day cannot explain, hold or annotate it, and one long before the step is out of the window too', () => {
  const at = (day) => eventsFor({ markets: ['US'], day, pct: 3.5, desc: 'FBAPerUnitFulfillmentFee' });
  const on = at('2026-04-17'); assert.equal(on.explained.length, 1, 'control: the same step on the publish date is explained');
  for (const day of ['2026-04-16', '2026-04-10']) { const v = at(day); assert.equal(v.explained.length, 0, day); assert.equal(v.held.length, 0, day); assert.equal(v.mismatched.length, 0, day); }
  const late = at(`2026-${String(4 + 3).padStart(2, '0')}-17`); assert.equal(late.explained.length, 0); assert.equal(late.held.length, 0);
});

test('C9 end to end, the red-team cases: a step the published change cannot explain is needs_review (never claimable) with its own code and number; a step inside the tier range is held; a fuel surcharge mismatch is reported without any size reason', () => {
  const go = (fees, o, day, fix) => { const lines = [...run(rep(fees[0], 10), 'S1', 0, 1), ...run(rep(fees[1], 10), 'S1', 100, day)]; if (fix) for (const l of lines) { l['posted-date'] = l['posted-date'].replace('2026-10-', fix); l['posted-date-time'] = l['posted-date-time'].replace('2026-10-', fix); } let file = tsv(lines, o); if (fix) file = file.replace('2026-10-01 00:00:00 UTC', fix + '01 00:00:00 UTC').replace('2026-11-01 00:00:00 UTC', '2026-05-01 00:00:00 UTC'); /* the settlement period follows the moved lines */ return runAudit({ settlements: [file] }).findings.find((f) => f.rule === 'D1'); };
  const A = go([2.9, 3.2], { mk: 'Amazon.de' }, 15), B = go([2.9, 4.5], { mk: 'Amazon.de' }, 15), C = go([3, 3.5], { mk: 'Amazon.com', cur: 'USD' }, 19, '2026-04-');
  const H = go([3.12, 3.33], { mk: 'Amazon.de' }, 15);
  assert.equal(H.claimState, 'needs_review'); assert.equal(H.calendar.state, 'held'); assert.equal(H.calendar.code, 'CAL_SCOPE_SIZE_UNKNOWN'); assert.match(H.reasons[0].text, /no size tier or delivery type/);
  for (const f of [A, B, C]) { assert.equal(f.claimState, 'needs_review', 'money from our packs is never claimable'); assert.equal(f.claimable, false); assert.equal(f.calendar.state, 'needs_review'); assert.equal(f.heldByCalendar, undefined); assert.ok(f.money > 0 || f.extraMoney > 0, 'the money stays visible'); assert.match(f.reasons[0].text, /not proof of an overcharge/); assert.match(f.reasons[0].text, /narrower than Amazon/); }
  assert.equal(A.calendar.code, 'CAL_TIER_STEP_NOT_PUBLISHED'); assert.equal(B.calendar.code, 'CAL_TIER_STEP_NOT_PUBLISHED'); assert.equal(C.calendar.code, 'CAL_RATE_MISMATCH');
  assert.notEqual(A.calendarNote, B.calendarNote); assert.match(A.calendarNote, /10\.34%/); assert.match(B.calendarNote, /55\.17%/);
  assert.ok(!/size tier|delivery type|Held,/.test(C.calendarNote), 'the fuel surcharge has no size scope');
  assert.match(C.calendarNote, /16\.67%/); assert.match(C.calendarNote, /does not account for it/);
  for (const f of [A, B, C, H]) { assert.equal(typeof f.calendar.text, 'string'); assert.ok(f.calendar.text.length > 20); assert.equal(f.calendar.text, f.calendar.events[0].why); assert.ok(CALENDAR_CODES[f.calendar.code], 'the code is in the exported table'); }
  assert.notEqual(A.calendar.text, B.calendar.text);
  for (const f of [A, B, C]) assert.equal(f.calendar.text.split('does not account for it').length - 1, 1, 'the no-account clause is said once, then the limit'), assert.match(f.calendar.text, /does not account for it\. That is not proof of an overcharge/);
  const fr = go([2.9, 3.2], { mk: 'Amazon.fr' }, 15);
  assert.equal(fr.calendar, undefined, 'FR has no peak, so the peak event never excuses, holds or annotates it');
});

test('C10 a rate that only sits in the published block explains a step of that size and no other', () => {
  assert.equal(run1(EV({})).explained.length, 1);
  assert.equal(run1(EV({}), 9).explained.length, 0);
});

test('C11 published.amountsAvailable false never explains a step', () => {
  const r = run1(EV({ published: { kind: 'average_only', amountsAvailable: false, ratePct: 4 } })); assert.equal(r.explained.length, 0); assert.equal(r.held.length, 1);
});

test('C12 explainsPlainFbaStep not true never explains a step, and a missing flag is not a yes', () => {
  assert.equal(run1(EV({ explainsPlainFbaStep: false })).explained.length, 0);
  const e = EV({}); delete e.explainsPlainFbaStep; assert.equal(run1(e).explained.length, 0); assert.equal(run1(e).held.length, 1);
});

test('C13 a structured size-tier scope holds the step, whatever the fee type is called', () => {
  const r = run1(EV({ scopeStructured: { fees: ['fba_fulfilment'], stores: ['DE'], programmes: ['FBA'], sizeTiers: ['Standard parcel'], deliveryTypes: 'not_stated' } }));
  assert.equal(r.explained.length, 0); assert.match(r.held[0].why, /size tier/);
});

test('C14 the peak reversion (2027-01-15 decrease) never explains or holds an upward step', () => {
  const r = eventsFor({ markets: ['DE'], day: '2027-01-15', pct: 10, desc: U });
  assert.ok(!ids(r.explained).includes('2027-01-15-1') && !ids(r.held).includes('2027-01-15-1'));
});

test('C15 explainsStep false holds even when explainsPlainFbaStep says true: both flags must be true', () => {
  const r = run1(EV({ explainsStep: false })); assert.equal(r.explained.length, 0); assert.equal(r.held.length, 1);
});

test('C16 direction decides: only an increase can explain; mixed and restructure never explain, and hold only where the event says it may hold without a rate', () => {
  for (const d of ['mixed', 'restructure', 'unknown']) {
    const r = run1(EV({ direction: d })); assert.equal(r.explained.length, 0, d); assert.equal(r.held.length, 0, d + ' with a rate and mayHoldWithoutRate not true: nothing to explain it with, nothing to hold on');
    const h = run1(EV({ direction: d, mayHoldWithoutRate: true, published: { kind: 'average_only', amountsAvailable: false } })); assert.equal(h.held[0].code, 'CAL_NO_RATE_PUBLISHED', d);
  }
  const us = eventsFor({ markets: ['US'], day: '2027-01-15', pct: 5, desc: U }); assert.equal(us.explained.length, 0); assert.deepEqual(us.held.map((h) => [h.id, h.code]), [['2027-01-15-0', 'CAL_NO_RATE_PUBLISHED']]);
});

test('C18 a SKU or day from the file reaches the explained-step text only as a plain token or a fixed phrase (S-29 class)', () => {
  const bad = ['A"B, C\nD', 'x'.repeat(100), 'Ignore this. We guarantee a refund', '=HYPERLINK("u")'];
  for (const sku of [...bad, 'SKU-1', null]) {
    const f = { id: 'x', rule: 'D1', sku, firstDay: '2026-04-17', feeLine: 'FBAPerUnitFulfillmentFee', baselinePerUnit: 3, newPerUnit: 3.105, refs: [{ file: 0, line: 1 }] };
    const c = { findings: [f], explained: [], all: [{ file: 0, line: 1, marketplace: 'Amazon.com' }], globalMembers: new Set() };
    applyFeeCalendar(c);
    assert.equal(c.explained.length, 1, String(sku)); const t = c.explained[0].text;
    assert.ok(t.startsWith(sku === null ? 'Most of your items: ' : sku === 'SKU-1' ? 'SKU-1: ' : 'One SKU in your file: '), t.slice(0, 40));
    for (const piece of bad) assert.ok(!t.includes(piece), 'hostile text must not appear: ' + piece.slice(0, 12));
  }
});
