import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverVariants, analyzeProcess, SYNTHETIC_LABEL } from '../../src/process/index.js';

// Contract v1.1 A and B: an explicit, stated convention for same-moment groups; groups counted; repeats at one moment are events; precisions never mixed.
const ev = (caseId, activity, timestamp, o = {}) => ({ caseId, activity, timestamp, precision: o.precision ?? 'time', actor: o.actor ?? null, amountCents: 0, currency: null, source: { file: 0, line: o.line ?? 1, settlementId: '' }, synthetic: true });
const log = (events) => ({ meta: { origin: 'synthetic', label: SYNTHETIC_LABEL }, events });
const DAY = 86400000;

test('B4: two identical activities at one moment are two events, so [A, A] and [A] are two variants', () => {
  const r = discoverVariants(log([ev('c1', 'A', 1000), ev('c1', 'A', 1000), ev('c2', 'A', 1000)]));
  assert.equal(r.variants.length, 2); assert.deepEqual(r.variants.map((v) => v.path).sort(), ['A', 'A x2']); // v1.1 B4 + ruling: repeat shown as A x2
});
test('B1/B3: arrival order and who did it never split a same-moment group; the convention is stated in the output', () => {
  const r = discoverVariants(log([ev('c1', 'A', 1000, { actor: 'x' }), ev('c1', 'B', 1000, { actor: 'y' }), ev('c2', 'B', 1000, { actor: 'x' }), ev('c2', 'A', 1000, { actor: 'y' })]));
  assert.equal(r.variants.length, 1); assert.equal(r.variants[0].path, 'A + B'); assert.equal(r.variants[0].cases, 2);
  assert.match(r.ordering, /resource, then activity, then row index/); assert.match(r.ordering, /unknown to the data/); assert.equal(r.sameMomentGroups, 2);
});
test('B2: a wait from a same-moment group is measured from the moment and reports how many groups it rests on', () => {
  const E = []; for (let i = 0; i < 6; i++) { const t = 10000 * (i + 1); const flip = i % 2; E.push(ev('c' + i, flip ? 'B' : 'A', t), ev('c' + i, flip ? 'A' : 'B', t), ev('c' + i, 'C', t + 1000)); }
  const r = analyzeProcess(log(E));
  assert.deepEqual(r.transitions.map((t) => [t.from, t.to, t.cases, t.medianMs, t.sameMomentGroups]), [['A + B', 'C', 6, 1000, 6]]);
  assert.equal(r.sameMomentGroups, 6); assert.match(r.ordering, /convention applied/);
});
test('B2: a wait with no same-moment group says 0 groups', () => {
  const E = []; for (let i = 0; i < 6; i++) E.push(ev('c' + i, 'A', 1000 * (i + 1)), ev('c' + i, 'B', 1000 * (i + 1) + 500));
  assert.equal(analyzeProcess(log(E)).transitions[0].sameMomentGroups, 0);
});
test('B4: the same activity twice at one moment is rework, counted per event', () => {
  const E = []; for (let i = 0; i < 6; i++) E.push(ev('w' + i, 'Sale', 1000 * (i + 1)), ev('w' + i, 'Sale', 1000 * (i + 1)), ev('w' + i, 'Close', 1000 * (i + 1) + 500));
  const r = analyzeProcess(log(E));
  assert.deepEqual(r.rework.map((x) => [x.activity, x.cases, x.repeats, x.sameMomentRepeats]), [['Sale', 6, 6, 6]]);
});
test('B4: a repeat on a later moment is still rework and is not counted as a same-moment repeat', () => {
  const E = []; for (let i = 0; i < 5; i++) E.push(ev('w' + i, 'Sale', 1000), ev('w' + i, 'Sale', 5000));
  const r = analyzeProcess(log(E));
  assert.deepEqual(r.rework.map((x) => [x.cases, x.repeats, x.sameMomentRepeats]), [[5, 5, 0]]);
});
test('A3/A6: a wait between a day-precision moment and a time-precision moment is refused and counted, never coarsened', () => {
  const E = []; for (let i = 0; i < 6; i++) E.push(ev('m' + i, 'A', i * DAY, { precision: 'day' }), ev('m' + i, 'B', i * DAY + 5 * DAY, { precision: 'day' }), ev('m' + i, 'C', i * DAY + 5 * DAY + 3600000, { precision: 'time' }));
  const r = analyzeProcess(log(E));
  assert.deepEqual(r.transitions.map((t) => [t.from, t.to, t.precision]), [['A', 'B', 'day']]);
  assert.equal(r.mixedPrecision.cases, 6); assert.equal(r.mixedPrecision.refusedWaits, 6); assert.match(r.mixedPrecision.reason, /cannot be compared/);
});
test('a moment holding both precisions is a mixed moment and its waits are refused', () => {
  const E = []; for (let i = 0; i < 5; i++) E.push(ev('x' + i, 'A', 1000, { precision: 'day' }), ev('x' + i, 'B', 1000, { precision: 'time' }), ev('x' + i, 'C', 99000, { precision: 'time' }));
  const r = analyzeProcess(log(E)); assert.equal(r.transitions.length, 0); assert.equal(r.mixedPrecision.refusedWaits, 5);
});
test('A1: the same events in any arrival order give identical output', () => {
  const E = []; for (let i = 0; i < 8; i++) E.push(ev('c' + i, 'A', 1000 * i, { actor: i % 2 ? 'p' : 'q' }), ev('c' + i, 'B', 1000 * i, { actor: 'r' }), ev('c' + i, 'C', 1000 * i + 700));
  const strip = (r) => JSON.stringify(r, (k, v) => (k === 'evidence' ? undefined : v));
  assert.equal(strip(analyzeProcess(log(E))), strip(analyzeProcess(log(E.slice().reverse()))));
  assert.equal(JSON.stringify(discoverVariants(log(E)).variants.map((v) => [v.path, v.cases])), JSON.stringify(discoverVariants(log(E.slice().reverse())).variants.map((v) => [v.path, v.cases])));
});
test('B4: transitions and variants write a same-moment repeat the same way ("Fee x2", never "Fee + Fee")', () => {
  const r = analyzeProcess(log([ev('c1', 'Sale', 1000), ev('c1', 'Fee', 2000), ev('c1', 'Fee', 2000), ev('c1', 'Pay', 3000)]));
  const names = r.transitions.flatMap((t) => [t.from, t.to]); assert.ok(names.includes('Fee x2')); assert.ok(!names.includes('Fee + Fee'));
  assert.ok(discoverVariants(log([ev('c1', 'Sale', 1000), ev('c1', 'Fee', 2000), ev('c1', 'Fee', 2000)])).variants[0].path.includes('Fee x2'));
});
test('journey matching uses activities as data: an activity literally named "Fee x2" is itself, not a repeat of "Fee" (v1.1 B4)', () => {
  const r = analyzeProcess(log([ev('c1', 'Sale', 1000), ev('c1', 'Fee x2', 2000), ev('c1', 'Fee', 3000), ev('c1', 'Fee', 3000), ev('c1', 'Pay', 4000)]));
  const t = r.transitions.find((x) => x.from === 'Sale'); assert.deepEqual(t.toActivities, ['Fee x2']); // the display of the next step, 'Fee x2', is the same text a repeat of Fee gets: only the data tells them apart
  const u = r.transitions.find((x) => x.fromActivities.includes('Fee x2')); assert.deepEqual(u.toActivities, ['Fee']);
  assert.ok(!r.transitions.some((x) => x.toActivities.includes('Fee x2') && x.toActivities.includes('Fee')));
});
