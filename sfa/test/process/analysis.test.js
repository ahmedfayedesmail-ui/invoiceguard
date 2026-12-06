import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProcess, describeAnalysis, makeSyntheticLog, validateLog, logFromSettlementText, SYNTHETIC_LABEL } from '../../src/process/index.js';
import { generate } from '../../gen/generate.js';

const H = 3600000, D = 86400000;
const S = ['Sale', 1000], F = ['Selling fee', -150], U = ['Fulfilment fee', -300];
const clean = (n = 40) => makeSyntheticLog([{ count: n, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }]);
const ev = (caseId, activity, timestamp, line, o = {}) => ({ caseId, activity, timestamp, precision: 'time', actor: null, amountCents: 100, currency: 'EUR', source: { file: 0, line, settlementId: 'S9' }, synthetic: false, ...o });
const up = (events) => ({ meta: { origin: 'uploaded' }, events });

test('a clean log (every wait one hour) has no finding and says so in words', () => {
  const a = analyzeProcess(clean()); assert.equal(a.ok, true); assert.equal(a.bottlenecks.length, 0); assert.equal(a.rework.length, 0);
  assert.match(describeAnalysis(a).join(' '), /found no step that waits much longer than the others, and no charge that was repeated on a different day/);
});
test('a planted bottleneck is found: one step takes 10 days, the others 1 hour', () => {
  const log = makeSyntheticLog([{ count: 30, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }, { count: 20, steps: [S, [U[0], U[1], H], [F[0], F[1], H]] }]);
  const a = analyzeProcess(log); assert.equal(a.ok, true);
  assert.equal(a.bottlenecks.length, 1); const b = a.bottlenecks[0];
  assert.deepEqual([b.from, b.to, b.cases, b.medianMs, b.precision], ['Sale', 'Selling fee', 30, 10 * D, 'time']); assert.equal(b.usualMs, H); assert.equal(b.timesUsual, 240);
  assert.equal(b.evidence.length, 5); assert.ok(b.evidence.every((x) => x.waitMs === 10 * D && x.line >= 1 && x.caseId.startsWith('SYN-')));
  assert.ok(b.shareOfWaiting > 0.95 && b.shareOfWaiting < 1);
});
test('medians, 90th percentile and totals are exact on a hand-made set', () => {
  const waits = [1, 2, 3, 4, 100].map((h) => h * H); const events = []; waits.forEach((w, i) => { events.push(ev('c' + i, 'A', 0, 2 * i + 2), ev('c' + i, 'B', w, 2 * i + 3)); });
  const t = analyzeProcess(up(events)).transitions[0];
  assert.deepEqual([t.cases, t.medianMs, t.p90Ms, t.maxMs, t.totalMs], [5, 3 * H, 100 * H, 100 * H, 110 * H]);
  const even = analyzeProcess(up([ev('x', 'A', 0, 2), ev('x', 'B', 1 * H, 3), ev('y', 'A', 0, 4), ev('y', 'B', 4 * H, 5)])).transitions[0]; assert.equal(even.medianMs, 2.5 * H);
});
test('a slow step seen in fewer orders than the minimum is not reported (noise guard), and is when the minimum is lowered', () => {
  const log = makeSyntheticLog([{ count: 40, steps: [S, [F[0], F[1], H]] }, { count: 3, steps: [S, [U[0], U[1], 20 * D]] }]);
  assert.equal(analyzeProcess(log).bottlenecks.length, 0); assert.equal(analyzeProcess(log, { minCases: 3 }).bottlenecks.length, 1);
});
test('the slow factor decides: a step 2x slower is not a bottleneck at 3, is at 2', () => {
  const log = makeSyntheticLog([{ count: 10, steps: [S, [F[0], F[1], H]] }, { count: 10, steps: [S, [U[0], U[1], 2 * H]] }, { count: 10, steps: [S, ['Tax line', 1, H]] }]);
  assert.equal(analyzeProcess(log).bottlenecks.length, 0); assert.equal(analyzeProcess(log, { slowFactor: 2 }).bottlenecks.length, 1);
});
test('a bad option falls back to the default instead of turning the guard off', () => {
  const log = makeSyntheticLog([{ count: 3, steps: [S, [F[0], F[1], 20 * D]] }, { count: 40, steps: [S, [U[0], U[1], H]] }]);
  for (const bad of [0, -1, NaN, 'x', null]) assert.equal(analyzeProcess(log, { minCases: bad }).params.minCases, 5);
  assert.equal(analyzeProcess(log, { minCases: 0 }).bottlenecks.length, 0);
});
test('planted rework is found with exact counts and the money on the repeated lines only', () => {
  const log = makeSyntheticLog([{ count: 12, steps: [S, F, [F[0], F[1], 2 * D], [U[0], U[1], H]] }, { count: 30, steps: [S, F, U] }]);
  const a = analyzeProcess(log); assert.equal(a.rework.length, 1); const r = a.rework[0];
  assert.deepEqual([r.activity, r.cases, r.repeats, r.moneyByCurrency], ['Selling fee', 12, 12, { EUR: -150 * 12 }]);
  assert.equal(r.evidence.length, 5); assert.ok(r.evidence.every((x) => x.moments === 2 && x.lines.length === 1 && x.lines[0].line >= 1));
});
test('three moments means two repeats; the same charge twice at ONE moment is two events and counts as rework (contract v1.1 B4, was: not rework)', () => {
  const three = analyzeProcess(up([ev('a', 'Fee', 0, 2), ev('a', 'Fee', D, 3), ev('a', 'Fee', 2 * D, 4)])); assert.equal(three.rework[0].repeats, 2); assert.equal(three.rework[0].moneyByCurrency.EUR, 200);
  const items = analyzeProcess(up([ev('b', 'Fee', 0, 2), ev('b', 'Fee', 0, 3), ev('b', 'Fee', 0, 4)])); assert.deepEqual([items.rework[0].repeats, items.rework[0].sameMomentRepeats], [2, 2]); // v1.1 B4: was rework.length 0 (same-moment repeat ignored); now counted, a same-timestamp repeat is rework
});
test('rework evidence points at the repeated lines, not the first one', () => {
  const a = analyzeProcess(up([ev('o1', 'Fee', 0, 10), ev('o1', 'Fee', D, 11), ev('o1', 'Fee', D, 12)]));
  assert.deepEqual(a.rework[0].evidence[0].lines.map((l) => l.line), [11, 12]); assert.equal(a.rework[0].repeats, 2); assert.equal(a.rework[0].sameMomentRepeats, 1); // B4: the repeat at the same moment counts too // v1.1 B4: was repeats 1; the same-moment repeat now counts too
});
test('an unknown currency on a repeated line is counted, never added to a currency', () => {
  const a = analyzeProcess(up([ev('o', 'Fee', 0, 2), ev('o', 'Fee', D, 3, { currency: null, amountCents: 999 }), ev('p', 'Fee', 0, 4), ev('p', 'Fee', D, 5)]));
  assert.deepEqual(a.rework[0].moneyByCurrency, { EUR: 100 }); assert.equal(a.rework[0].unknownCurrencyLines, 1);
});
test('day-only dates are analysed on their own: a wait between a day and a time of day is refused and counted, never coarsened (contract v1.1 A3, was: coarsened to a day)', () => {
  const events = []; for (let i = 0; i < 12; i++) events.push(ev('d' + i, 'Sale', 0, 2 + 3 * i, { precision: 'day' }), ev('d' + i, 'Selling fee', 5 * D, 3 + 3 * i, { precision: 'day' }), ev('d' + i, 'Fulfilment fee', 5 * D + 1, 4 + 3 * i, { precision: 'time' }));
  for (let i = 0; i < 12; i++) events.push(ev('t' + i, 'Sale', 0, 100 + 3 * i, { precision: 'time' }), ev('t' + i, 'Selling fee', H, 101 + 3 * i, { precision: 'time' }), ev('t' + i, 'Fulfilment fee', 2 * H, 102 + 3 * i, { precision: 'time' }));
  const a = analyzeProcess(up(events)); assert.ok(a.transitions.some((t) => t.precision === 'day') && a.transitions.some((t) => t.precision === 'time'));
  assert.ok(a.bottlenecks.every((b) => b.precision === 'day' || b.precision === 'time'));
  assert.equal(a.transitions.some((t) => t.from === 'Selling fee' && t.to === 'Fulfilment fee' && t.precision === 'day'), false, 'a day to time wait is not computed'); // v1.1 A: was a day/time wait computed as day; waits only between same precision, mixed refused
  assert.deepEqual([a.mixedPrecision.cases, a.mixedPrecision.refusedWaits], [12, 12]); // v1.1 A: refused mixed-precision waits are counted, never coarsened
  const day = a.transitions.find((t) => t.precision === 'day' && t.from === 'Sale'); assert.equal(day.medianMs, 5 * D);
  const txt = describeAnalysis({ ...a, bottlenecks: [{ from: 'Sale', to: 'Selling fee', precision: 'day', cases: 12, medianMs: 5 * D, p90Ms: 5 * D, usualMs: D, timesUsual: 5, shareOfWaiting: 0.5, evidence: [] }] }).join(' ');
  assert.match(txt, /the usual wait is 5 days, about 5 times longer than a usual step \(1 day\)/); assert.match(txt, /only exact to about a day/);
});
test('row order never changes the result (shuffled 15 times)', () => {
  const base = makeSyntheticLog([{ count: 12, steps: [S, [F[0], F[1], 9 * D], [F[0], F[1], D]] }, { count: 20, steps: [S, F, U] }]); const ref = JSON.stringify(analyzeProcess(base));
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let k = 0; k < 15; k++) { const e = [...base.events]; for (let i = e.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [e[i], e[j]] = [e[j], e[i]]; } assert.equal(JSON.stringify(analyzeProcess({ ...base, events: e })), ref); }
});
test('the number of waits adds up: sum of transition counts = sum over orders of (steps - 1)', () => {
  const log = makeSyntheticLog([{ count: 7, steps: [S, F, U] }, { count: 5, steps: [S, F] }, { count: 3, steps: [S] }]);
  assert.equal(analyzeProcess(log).transitions.reduce((a, t) => a + t.cases, 0), 7 * 2 + 5 * 1 + 0);
});
test('invalid, empty and single-order logs do not crash and do not invent findings', () => {
  assert.equal(analyzeProcess({ meta: { origin: 'uploaded' } }).ok, false); const bad = clean(2); bad.events[0] = { ...bad.events[0], timestamp: 'x' }; assert.equal(analyzeProcess(bad).ok, false);
  for (const l of [up([]), clean(1)]) { const a = analyzeProcess(l); assert.equal(a.ok, true); assert.deepEqual([a.bottlenecks.length, a.rework.length], [0, 0]); }
  assert.match(describeAnalysis({ ok: false }).join(' '), /not in a usable shape/);
});
test('synthetic results carry the label first; uploaded results do not', () => {
  assert.equal(describeAnalysis(analyzeProcess(clean()))[0], SYNTHETIC_LABEL);
  const u = analyzeProcess(up([ev('a', 'X', 0, 2), ev('a', 'X', D, 3)])); assert.equal(u.synthetic, false); assert.equal(u.label, null); assert.ok(!describeAnalysis(u).join(' ').includes('made up'));
});
test('the sentences are plain words: no internal term, no raw milliseconds, never says money was lost', () => {
  const log = makeSyntheticLog([{ count: 30, steps: [S, [F[0], F[1], 10 * D], [F[0], F[1], D]] }, { count: 30, steps: [S, [U[0], U[1], H]] }]);
  const t = describeAnalysis(analyzeProcess(log)).join('\n');
  for (const bad of ['bottleneck', 'rework', 'transition', 'event', 'variant', 'evidence', 'snapshot', 'this run', 'undefined', 'NaN', 'Ms', ' ms', 'lost', 'loss']) assert.ok(!t.includes(bad), bad + ' in ' + t);
  assert.match(t, /Longest wait: between "Sale" and "Selling fee" the usual wait is 10 days/); assert.match(t, /"Selling fee" happened more than once in 30 orders\. The repeated lines add up to EUR -45\.00\. For example order SYN-/);
});
test('only the top findings are listed and the rest are counted', () => {
  const plan = Array.from({ length: 5 }, (_, i) => ({ count: 6, steps: [['Start' + i, 1], ['End' + i, 1, (20 + i) * D]] })).concat([{ count: 100, steps: [['P', 1], ['Q', 1, H]] }]);
  const a = analyzeProcess(makeSyntheticLog(plan)); assert.equal(a.bottlenecks.length, 5);
  const t = describeAnalysis(a, { top: 2 }); assert.ok(t.some((x) => /^3 more slow steps are not listed here\.$/.test(x))); assert.equal(t.filter((x) => /^(Longest wait|Also slow):/.test(x)).length, 2);
});
test('END TO END on the project generator (synthetic settlement, day precision): runs, the wait count adds up, and a refund after the sale is a wait, not a repeat', () => {
  const g = generate({ seed: 3, days: 28 }); const r = logFromSettlementText(g.files[0], { origin: 'synthetic' }); assert.equal(validateLog(r.log).ok, true);
  const a = analyzeProcess(r.log); assert.equal(a.ok, true); assert.ok(a.transitions.every((t) => t.precision === 'day'));
  const byCase = new Map(); for (const e of r.log.events) { const s = byCase.get(e.caseId) ?? new Set(); s.add(e.timestamp); byCase.set(e.caseId, s); }
  assert.equal(a.transitions.reduce((x, t) => x + t.cases, 0), [...byCase.values()].reduce((x, s) => x + s.size - 1, 0));
  assert.equal(a.rework.length, 0, JSON.stringify(a.rework).slice(0, 200));
  assert.equal(describeAnalysis(a)[0], SYNTHETIC_LABEL);
});
test('evidence lists the slowest orders first, with their own waits', () => {
  const events = []; for (let i = 0; i < 8; i++) events.push(ev('s' + i, 'A', 0, 2 + 2 * i), ev('s' + i, 'B', (10 + i) * D, 3 + 2 * i));
  for (let i = 0; i < 40; i++) events.push(ev('q' + i, 'A', 0, 100 + 2 * i), ev('q' + i, 'C', H, 101 + 2 * i));
  const b = analyzeProcess(up(events), { evidenceCases: 3 }).bottlenecks[0];
  assert.deepEqual(b.evidence.map((x) => [x.caseId, x.waitMs]), [['s7', 17 * D], ['s6', 16 * D], ['s5', 15 * D]]); assert.deepEqual(b.evidence.map((x) => x.line), [17, 15, 13]);
});

test('MIXED: a slow subset that shares step names with normal orders is reported as uneven, in words about the person\'s numbers', () => {
  // 30 orders: 20 move on in an hour, 10 wait 10 days, all with the SAME step names. The median is one hour, so it is not a bottleneck.
  const log = makeSyntheticLog([{ count: 20, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }, { count: 10, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }]);
  const a = analyzeProcess(log); assert.equal(a.bottlenecks.length, 0, 'the median hides them: not a bottleneck');
  assert.equal(a.mixed.length, 1); const m = a.mixed[0];
  assert.deepEqual([m.from, m.to, m.cases, m.slowCases, m.usualMs, m.slowestMs], ['Sale', 'Selling fee', 30, 10, H, 10 * D]);
  assert.ok(m.evidence.length >= 1 && m.evidence.every((x) => x.waitMs === 10 * D && x.line >= 1));
  const text = describeAnalysis(a).join(' ');
  assert.match(text, /10 of 30 orders waited much longer/); assert.match(text, /cannot say what makes them slow/); assert.match(text, /not one number/); assert.match(text, /Do not read the usual wait here as true for those 10 orders/);
  assert.ok(!/pool|median|baseline|transition|algorithm|undefined|null/i.test(text), text);
  assert.ok(!/We found no step that waits much longer/.test(text), 'must not say all is even');
});
test('MIXED: a few slow orders (below the share) and a clean log say nothing about uneven waits; a real bottleneck is not also listed as uneven', () => {
  const few = makeSyntheticLog([{ count: 38, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }, { count: 2, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }]);
  assert.equal(analyzeProcess(few).mixed.length, 0);
  assert.equal(analyzeProcess(clean()).mixed.length, 0);
  const bn = makeSyntheticLog([{ count: 30, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }, { count: 20, steps: [S, [U[0], U[1], H], [F[0], F[1], H]] }]);
  const a = analyzeProcess(bn); assert.equal(a.bottlenecks.length, 1); assert.equal(a.mixed.length, 0);
});
test('MIXED: one slow order among five is not enough (needs at least two); two of five is', () => {
  const mk = (slow) => makeSyntheticLog([{ count: 5 - slow, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }, { count: slow, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }]);
  assert.equal(analyzeProcess(mk(1)).mixed.length, 0); assert.equal(analyzeProcess(mk(2)).mixed.length, 1);
});
test('MIXED: a larger share setting is honoured, and the sentence says the day-only caveat when dates have no time', () => {
  const log = makeSyntheticLog([{ count: 20, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }, { count: 10, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }]);
  assert.equal(analyzeProcess(log, { mixedShare: 0.5 }).mixed.length, 0);
  const a = analyzeProcess(log); const day = { ...a, mixed: a.mixed.map((m) => ({ ...m, precision: 'day' })) };
  assert.match(describeAnalysis(day).join(' '), /only gives dates/);
});
test('MIXED: uneven steps are listed with the most slow orders first', () => {
  const log = makeSyntheticLog([{ count: 20, steps: [S, [F[0], F[1], H], [U[0], U[1], H]] }, { count: 10, steps: [S, [F[0], F[1], 10 * D], [U[0], U[1], H]] }, { count: 8, steps: [S, [F[0], F[1], H], [U[0], U[1], 10 * D]] }]);
  const a = analyzeProcess(log); assert.equal(a.mixed.length, 2); assert.deepEqual(a.mixed.map((m) => [m.from, m.to, m.slowCases]), [['Sale', 'Selling fee', 10], ['Selling fee', 'Fulfilment fee', 8]]);
});

import { dur, unit } from '../../src/process/describe.js';
test('DURATIONS: one plural function, right at 0, 1, 2 and large values for every unit and both precisions', () => {
  assert.equal(unit(1, 'day'), '1 day'); assert.equal(unit(0, 'hour'), '0 hours'); assert.equal(unit(2, 'minute'), '2 minutes'); assert.equal(unit(1000, 'day'), '1000 days');
  const M = 60000, Hh = 3600000;
  const cases = [[0, 'time', 'less than a minute'], [20000, 'time', 'less than a minute'], [M, 'time', '1 minute'], [89 * M, 'time', '89 minutes'], [2 * M, 'time', '2 minutes'], [100 * M, 'time', '2 hours'], [47 * Hh, 'time', '47 hours'], [2 * D, 'time', '2 days'], [62 * Hh, 'time', '3 days'], [1000 * D, 'time', '1000 days'],
    [D, 'time', '24 hours'], [0, 'day', 'under a day'], [D, 'day', '1 day'], [2 * D, 'day', '2 days'], [1000 * D, 'day', '1000 days'], [D / 3, 'day', 'under a day']];
  for (const [ms, prec, want] of cases) assert.equal(dur(ms, prec), want, `${ms} ${prec}`);
  // across a sweep nothing reads "1 minutes", "1 hours", "1 days" or "2 hour"
  for (let ms = 0; ms < 40 * D; ms += 7 * M) for (const prec of ['time', 'day']) { const t = dur(ms, prec); assert.ok(!/\b1 (minutes|hours|days)\b/.test(t) && !/\b(?!1\b)\d+ (minute|hour|day)\b/.test(t), t); }
});
test('DURATIONS: in the sentences, including "about" and day-only ones, no wrong plural', () => {
  for (const [usual, slow] of [[M1(), 10 * D], [H, 10 * D], [2 * H, 2 * D], [H, 200 * D]]) {
    const log = makeSyntheticLog([{ count: 20, steps: [S, [F[0], F[1], usual], [U[0], U[1], usual]] }, { count: 10, steps: [S, [F[0], F[1], slow], [U[0], U[1], usual]] }]);
    const text = describeAnalysis(analyzeProcess(log)).join(' ');
    assert.ok(!/\b1 (minutes|hours|days)\b/.test(text) && !/\b(?!1\b)\d+ (minute|hour|day)\b/.test(text), text);
  }
});
function M1() { return 60000; }

test('REASSURANCE: "no step waits much longer" is said only when waits could be compared; with too few orders it says it could not check', () => {
  const few = describeAnalysis(analyzeProcess(clean(3))).join(' '); const a3 = analyzeProcess(clean(3));
  assert.equal(a3.waitsChecked, 0); assert.match(few, /too few orders on any one step to compare waits \(we need at least 5 orders on a step\), so we could not check for slow steps/); assert.ok(!/We found no step that waits much longer/.test(few), few);
  const ok = analyzeProcess(clean(40)); assert.ok(ok.waitsChecked > 0); assert.match(describeAnalysis(ok).join(' '), /We found no step that waits much longer than the others/);
});
test('REASSURANCE: the "too few orders" sentence states the minimum actually used', () => {
  assert.match(describeAnalysis(analyzeProcess(clean(3), { minCases: 4 })).join(' '), /we need at least 4 orders on a step/);
});

test('one sentence is true for a repeat on a later day AND a repeat at the same moment (v1.1 B4; was: "happened again on a later day", false for a same-moment repeat)', () => {
  const later = describeAnalysis(analyzeProcess(up([ev('b', 'Fee', 0, 2), ev('b', 'Fee', D, 3)]))).join('\n');
  assert.match(later, /"Fee" happened more than once in 1 order\./); assert.ok(!later.includes('same moment')); // later-day repeat is still counted
  const same = describeAnalysis(analyzeProcess(up([ev('b', 'Fee', 0, 2), ev('b', 'Fee', 0, 3)]))).join('\n');
  assert.match(same, /"Fee" happened more than once in 1 order\./); assert.match(same, /1 repeat was at the very same moment/); // same-moment repeat is counted and says so
});
