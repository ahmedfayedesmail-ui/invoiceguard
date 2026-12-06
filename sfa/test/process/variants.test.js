import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverVariants, makeSyntheticLog, describeVariants, validateLog, SYNTHETIC_LABEL } from '../../src/process/index.js';

const SALE = ['Sale', 1000], FEE = ['Selling fee', -150], FUL = ['Fulfilment fee', -300], REF = ['Refund of sale', -1000];
// Known answer: four plan entries, four variants, counts 50/30/15/5.
const PLAN = [{ count: 50, steps: [SALE, FEE, FUL] }, { count: 30, steps: [SALE, FEE, FUL, REF] }, { count: 15, steps: [SALE, FUL, FEE] }, { count: 5, steps: [SALE, FEE] }];

test('a synthetic log with 4 planted paths gives exactly 4 variants with the planted counts, most common first', () => {
  const r = discoverVariants(makeSyntheticLog(PLAN));
  assert.equal(r.ok, true); assert.equal(r.variants.length, 4); assert.equal(r.cases, 100); assert.equal(r.events, 50 * 3 + 30 * 4 + 15 * 3 + 5 * 2);
  assert.deepEqual(r.variants.map((v) => v.cases), [50, 30, 15, 5]);
  assert.deepEqual(r.variants.map((v) => v.id), ['V1', 'V2', 'V3', 'V4']);
  assert.equal(r.variants.reduce((a, v) => a + v.cases, 0), r.cases);
  assert.ok(Math.abs(r.variants.reduce((a, v) => a + v.share, 0) - 1) < 1e-9);
});
test('order of steps matters: fee then fulfilment is a different variant from fulfilment then fee', () => {
  const r = discoverVariants(makeSyntheticLog([{ count: 3, steps: [SALE, FEE, FUL] }, { count: 2, steps: [SALE, FUL, FEE] }]));
  assert.equal(r.variants.length, 2); // v1.1 B4: was 1 variant; identical activities at one timestamp are two events
});
test('a plan with the same steps twice is one variant, not two', () => {
  const r = discoverVariants(makeSyntheticLog([{ count: 3, steps: [SALE, FEE] }, { count: 4, steps: [SALE, FEE] }]));
  assert.equal(r.variants.length, 1); assert.equal(r.variants[0].cases, 7);
});
test('row order in the log never changes the result (shuffled 20 times)', () => {
  const base = makeSyntheticLog(PLAN); const ref = JSON.stringify(discoverVariants(base).variants);
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let k = 0; k < 20; k++) { const ev = [...base.events]; for (let i = ev.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ev[i], ev[j]] = [ev[j], ev[i]]; } assert.equal(JSON.stringify(discoverVariants({ ...base, events: ev }).variants), ref); }
});
test('events at the same moment form one step; their order is not invented', () => {
  const mk = (acts) => ({ meta: { origin: 'uploaded' }, events: acts.map((a, i) => ({ caseId: 'X', activity: a, timestamp: 1000, precision: 'day', actor: null, amountCents: 1, currency: 'EUR', source: { file: 0, line: i + 2, settlementId: 'S' }, synthetic: false })) });
  const a = discoverVariants(mk(['Sale', 'Selling fee'])), b = discoverVariants(mk(['Selling fee', 'Sale']));
  assert.equal(a.variants.length, 1); assert.deepEqual(a.variants[0].steps, [['Sale', 'Selling fee']]); assert.deepEqual(a.variants, b.variants);
});
test('activity names that contain the display separators never merge two different paths', () => {
  const ev = (id, acts) => acts.map(([act, t], i) => ({ caseId: id, activity: act, timestamp: t, precision: 'time', actor: null, amountCents: 1, currency: 'EUR', source: { file: 0, line: i + 2, settlementId: 'S' }, synthetic: false }));
  const log = { meta: { origin: 'uploaded' }, events: [...ev('1', [['A > B', 1]]), ...ev('2', [['A', 1], ['B', 2]]), ...ev('3', [['A + B', 1]]), ...ev('4', [['A', 1], ['B', 1]])] };
  assert.equal(discoverVariants(log).variants.length, 4);
});
test('money is summed per currency; an unknown currency is counted, never added to another one', () => {
  const e = (cur, c) => ({ caseId: 'K', activity: 'Sale', timestamp: 5 + c, precision: 'time', actor: null, amountCents: c, currency: cur, source: { file: 0, line: 2 + c, settlementId: 'S' }, synthetic: false });
  const r = discoverVariants({ meta: { origin: 'uploaded' }, events: [e('EUR', 100), e('GBP', 7), e(null, 900)] });
  assert.deepEqual(r.variants[0].moneyByCurrency, { EUR: 100, GBP: 7 }); assert.equal(r.variants[0].unknownCurrencyEvents, 1);
});
test('an invalid log is refused with the reasons, never analysed', () => {
  const l = makeSyntheticLog(PLAN); l.events[3] = { ...l.events[3], amountCents: 'ten' };
  const r = discoverVariants(l); assert.equal(r.ok, false); assert.ok(r.problems.some((p) => /event 3/.test(p)));
  assert.equal(discoverVariants({ meta: { origin: 'uploaded' } }).ok, false);
});
test('an empty log has no variants and says so in words', () => {
  const r = discoverVariants({ meta: { origin: 'uploaded' }, events: [] });
  assert.equal(r.ok, true); assert.equal(r.variants.length, 0); assert.equal(r.cases, 0);
  assert.match(describeVariants(r).join(' '), /no orders with a readable date/);
});
test('synthetic results carry the label, uploaded results do not, and the first sentence is the label', () => {
  const s = discoverVariants(makeSyntheticLog(PLAN)); assert.equal(s.synthetic, true); assert.equal(s.label, SYNTHETIC_LABEL); assert.equal(describeVariants(s)[0], SYNTHETIC_LABEL);
  const u = discoverVariants({ meta: { origin: 'uploaded' }, events: makeSyntheticLog(PLAN).events.map((e) => ({ ...e, synthetic: false })) });
  assert.equal(u.synthetic, false); assert.equal(u.label, null); assert.ok(!describeVariants(u).join(' ').includes('made up for testing'));
});
test('the sentences are plain words: no internal term, no id, one grammar form for singular', () => {
  const t = describeVariants(discoverVariants(makeSyntheticLog(PLAN))).join('\n');
  for (const bad of ['variant', 'event', 'case', 'evidence', 'snapshot', 'this run', 'caseId', 'undefined', 'NaN', 'V1']) assert.ok(!t.toLowerCase().includes(bad.toLowerCase()), bad);
  assert.match(t, /Your 100 orders went through 4 different sets of steps\./); assert.match(t, /50 orders \(50%\) had these steps: Sale, then Selling fee, then Fulfilment fee\./);
  const one = describeVariants(discoverVariants(makeSyntheticLog([{ count: 1, steps: [SALE] }]))).join('\n'); assert.match(one, /There is 1 order, so there is one set of steps\./); assert.match(one, /1 order \(100%\)/);
});
test('only the top few are listed and the rest are counted', () => {
  const plan = Array.from({ length: 8 }, (_, i) => ({ count: 8 - i, steps: Array.from({ length: i + 1 }, (_, k) => ['Step ' + k, 1]) }));
  const t = describeVariants(discoverVariants(makeSyntheticLog(plan)), { top: 5 });
  assert.equal(t.filter((x) => /^(Most common|Next):/.test(x)).length, 5); assert.ok(t.some((x) => /^6 more orders followed 3 other sets of steps/.test(x)), t.join('|'));
});
test('the generated log itself passes the schema', () => assert.equal(validateLog(makeSyntheticLog(PLAN)).ok, true));
test('the same activity twice at the same moment is two events: a two-item order is its own path (contract v1.1 B4, was: one activity in the step)', () => {
  const mk = (acts) => ({ meta: { origin: 'uploaded' }, events: acts.map((a, i) => ({ caseId: 'Y' + (i < 2 ? 1 : 2), activity: a, timestamp: 1000, precision: 'day', actor: null, amountCents: 1, currency: 'EUR', source: { file: 0, line: i + 2, settlementId: 'S' }, synthetic: false })) });
  const r = discoverVariants(mk(['Selling fee', 'Selling fee', 'Selling fee']));
  assert.equal(r.variants.length, 2); assert.deepEqual(r.variants.map((v) => [v.cases, v.steps]), [[1, [['Selling fee']]], [1, [['Selling fee', 'Selling fee']]]]); // one order with two fee lines and one with a single fee line are different paths // v1.1 B4: was 1 variant; identical activities at one timestamp are two events
  const same = discoverVariants({ meta: { origin: 'uploaded' }, events: [...mk(['Selling fee', 'Selling fee']).events] });
  assert.equal(same.variants.length, 1); assert.deepEqual(same.variants[0].steps, [['Selling fee', 'Selling fee']]); // v1.1 B4: was one activity in the step; repeat kept
});
test('a same-moment repeat is shown as "A x2" and the cases holding one are counted (v1.1 B4; ruling: separate variant rows)', () => {
  const ev = (c, a, line) => ({ caseId: c, activity: a, timestamp: 1000, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line, settlementId: '' }, synthetic: false });
  const r = discoverVariants({ meta: { origin: 'uploaded' }, events: [ev('c1', 'A', 1), ev('c1', 'A', 2), ev('c2', 'A', 3)] });
  assert.deepEqual(r.variants.map((v) => v.path).sort(), ['A', 'A x2']); assert.equal(r.casesWithSameMomentRepeat, 1);
});
