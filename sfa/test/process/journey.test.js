import test from 'node:test';
import assert from 'node:assert/strict';
import { logFromSettlementText, initialState, reduce, routes, view, relatedToActivity, SURFACES, SURFACE_IDS, SYNTHETIC_LABEL } from '../../src/process/index.js';
import { generate } from '../../gen/generate.js';

const H = ['settlement-id', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time'];
const L = (o) => H.map((h) => o[h] ?? '').join('\t');
const day = (n) => `2026-01-${String(1 + n).padStart(2, '0')} 10:00:00 UTC`;
// 12 orders: sale, then the fulfilment fee 9 days later (slow); 6 of them charged that fee a second time 2 days later (repeat). 40 normal orders: sale, then the selling fee 1 hour later.
function file() {
  const rows = []; const row = (id, type, d, ad, am, ts) => rows.push(L({ 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': id, 'amount-type': type, 'amount-description': ad, amount: am, 'posted-date-time': ts, 'posted-date': ts.slice(0, 10) }));
  for (let i = 0; i < 40; i++) { row('N' + i, 'ItemPrice', 0, 'Principal', '10.00', '2026-02-01 10:00:00 UTC'); row('N' + i, 'ItemFees', 0, 'Commission', '-1.50', '2026-02-01 11:00:00 UTC'); }
  for (let i = 0; i < 12; i++) { row('S' + i, 'ItemPrice', 0, 'Principal', '10.00', '2026-03-01 10:00:00 UTC'); row('S' + i, 'ItemFees', 0, 'FBAPerUnitFulfillmentFee', '-3.00', '2026-03-10 10:00:00 UTC'); if (i < 6) row('S' + i, 'ItemFees', 0, 'FBAPerUnitFulfillmentFee', '-3.00', '2026-03-12 10:00:00 UTC'); }
  return [H.join('\t'), ...rows].join('\n') + '\n';
}
const FIN = { lines: ['Fulfilment fee: EUR -54.00 in total, from 18 lines.'], activities: ['Fulfilment fee', 'Sale'] };
const loaded = () => reduce(initialState(), { type: 'load', text: file(), origin: 'synthetic', financial: FIN });

test('before a file is loaded no route can be opened and each says why', () => {
  const r = routes(initialState()); assert.equal(r.length, 3); assert.ok(r.every((x) => x.enabled === false && x.reason.length > 10));
  assert.equal(view(initialState()).status, 'empty');
  assert.equal(reduce(initialState(), { type: 'go', surface: 'process' }).surface, 'money', 'cannot navigate with nothing loaded');
});
test('a refused file leads to a refused state with the reader\'s own sentence, and no route opens', () => {
  const s = reduce(initialState(), { type: 'load', text: 'a\tb\n1\t2\n', origin: 'uploaded' }); assert.equal(s.stage, 'refused');
  const v = view(s); assert.equal(v.status, 'refused'); assert.equal(v.lines[0], logFromSettlementText('a\tb\n1\t2\n', { origin: 'uploaded' }).message); assert.match(v.lines.join(' '), /Nothing was counted\./); assert.ok(routes(s).every((r) => !r.enabled && /could not be read/.test(r.reason)));
});
test('WALK: upload, money, process, a figure into its process cause, back, organisation stub, back to money: state preserved at every step', () => {
  let s = loaded(); assert.deepEqual([s.stage, s.surface], ['ready', 'money']);
  const m = view(s); assert.equal(m.status, 'ready'); assert.equal(m.lines[0], SYNTHETIC_LABEL); assert.ok(m.lines.includes(FIN.lines[0]));
  s = reduce(s, { type: 'go', surface: 'process' }); assert.equal(view(s).surface, 'process'); assert.match(view(s).lines.join('\n'), /Your 52 orders went through/);
  s = reduce(s, { type: 'go', surface: 'money' }); s = reduce(s, { type: 'focus', activity: 'Fulfilment fee' });
  assert.deepEqual([s.surface, s.focus], ['process', { activity: 'Fulfilment fee' }]); const f = view(s); assert.equal(f.status, 'focused'); assert.match(f.lines.join('\n'), /About "Fulfilment fee":/);
  assert.match(f.lines.join('\n'), /Longest wait: between "Sale" and "Fulfilment fee" the usual wait is 9 days/); assert.match(f.lines.join('\n'), /"Fulfilment fee" happened more than once in 6 orders\. The repeated lines add up to EUR -18\.00/); // v1.1 B4: wording was "again on a later day", false for same-moment repeats; later-day case asserted in analysis.test.js
  s = reduce(s, { type: 'back' }); assert.deepEqual([s.surface, s.focus], ['money', null]); assert.equal(s.data.financial, FIN);
  s = reduce(s, { type: 'go', surface: 'organisation' }); const o = view(s); assert.equal(o.status, 'stub'); assert.match(o.lines.join(' '), /does not exist yet/); assert.ok(o.links.length >= 1);
  s = reduce(s, { type: 'back' }); assert.equal(s.surface, 'money'); assert.equal(s.data.counts.dataLines, 40 * 2 + 12 * 2 + 6);
});
test('NO DEAD ENDS: from every surface and focus, every offered link is an action that works and lands on a view', () => {
  const states = [loaded(), reduce(loaded(), { type: 'go', surface: 'process' }), reduce(loaded(), { type: 'go', surface: 'organisation' }), reduce(loaded(), { type: 'focus', activity: 'Fulfilment fee' }), reduce(loaded(), { type: 'focus', activity: 'Nothing like this' })];
  for (const s of states) { const v = view(s); assert.ok(v.lines.length > 0 && v.title); assert.ok(v.links.length > 0, 'a view with no way out: ' + v.surface);
    for (const l of v.links) { const t = reduce(s, l.action === 'go' ? { type: 'go', surface: l.surface } : l.action === 'focus' ? { type: 'focus', activity: l.activity } : { type: l.action }); assert.notEqual(t, s, 'link did nothing: ' + l.label); const w = view(t); assert.ok(w.title && w.lines.length > 0); } }
});
test('the stub says what it will hold and that it is not built, in the route list and in the view; it carries no numbers', () => {
  const r = routes(loaded()).find((x) => x.surface === 'organisation'); assert.deepEqual([r.enabled, r.stub, r.reason], [true, true, 'Not built yet.']);
  const v = view(reduce(loaded(), { type: 'go', surface: 'organisation' })); assert.match(v.lines.join(' '), /It will hold your clients, who on your team looks at what, and one overview across all of them\. Nothing here is shown or counted today\./); assert.ok(!/\d/.test(v.lines.slice(1).join(' ')));
  assert.equal(SURFACES.organisation.status, 'stub');
  const p = view(reduce(loaded(), { type: 'go', surface: 'process' })); assert.ok(p.links.some((l) => l.surface === 'organisation' && /not built yet/.test(l.label)));
});
test('without a money result the money surface says so instead of showing nothing or inventing figures', () => {
  const s = reduce(initialState(), { type: 'load', text: file(), origin: 'synthetic' }); const v = view(s); assert.equal(v.status, 'not_run'); assert.match(v.lines.join(' '), /money check has not been run on this file yet/);
});
test('the process surface shows the same numbers as the analysis (not a copy): counts and the coverage sentence', () => {
  const s = reduce(loaded(), { type: 'go', surface: 'process' }); const text = view(s).lines.join('\n');
  assert.match(text, /This view uses 110 of the 110 money lines in your file\./); assert.match(text, /Longest wait/); assert.equal(s.data.analysis.bottlenecks[0].cases, 12);
});
test('REASSURANCE: "nothing stands out" is said only for an activity that is in the data AND whose waits could be compared', () => {
  const w = view(reduce(loaded(), { type: 'focus', activity: 'Selling fee' })); const t = w.lines.join(' ');
  assert.match(t, /Nothing in your orders stands out around "Selling fee": no unusually long wait and no repeat on a later day\./);
  const gone = view(reduce(loaded(), { type: 'focus', activity: 'Tax line' })).lines.join(' ');
  assert.match(gone, /"Tax line" does not appear in your orders, so there is nothing to say about it\./); assert.ok(!/stands out/.test(gone));
  // two orders only: the waits cannot be compared, so the page must not say nothing stands out
  const small = [H.join('\t')]; for (let i = 0; i < 2; i++) { small.push(L({ 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': 'O' + i, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'posted-date-time': '2026-02-01 10:00:00 UTC' })); small.push(L({ 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': 'O' + i, 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: '-1.50', 'posted-date-time': '2026-02-01 11:00:00 UTC' })); }
  const st = reduce(initialState(), { type: 'load', text: small.join('\n') + '\n', origin: 'uploaded', financial: FIN }); assert.equal(st.stage === 'ready' || st.stage === 'loaded' || st.data != null, true);
  const few = view(reduce(st, { type: 'focus', activity: 'Sale' })).lines.join(' ');
  assert.match(few, /too few orders around "Sale" to compare its waits, so we could not check it/); assert.ok(!/stands out/.test(few), few);
});
test('REASSURANCE: a refusal counts nothing and opens nothing', () => {
  const st = reduce(initialState(), { type: 'load', text: 'a\tb\n1\t2\n', origin: 'uploaded' }); assert.equal(st.stage, 'refused'); assert.equal(st.data ?? null, null);
  assert.ok(routes(st).every((r) => r.enabled === false)); assert.ok(view(st).lines.includes('Nothing was counted.'));
});
test('actions never change the old state, and unknown actions and surfaces change nothing', () => {
  const s = loaded(); const frozen = JSON.stringify(s); reduce(s, { type: 'go', surface: 'process' }); reduce(s, { type: 'focus', activity: 'Fulfilment fee' }); assert.equal(JSON.stringify(s), frozen);
  for (const a of [{ type: 'nope' }, null, undefined, {}, { type: 'go', surface: 'admin' }, { type: 'go', surface: 'money' }, { type: 'focus', activity: '' }, { type: 'focus', activity: 5 }, { type: 'back' }, { type: 'clearFocus' }]) assert.equal(reduce(s, a), s, JSON.stringify(a));
});
test('back unwinds exactly one step at a time and stops at the start', () => {
  let s = loaded(); s = reduce(s, { type: 'go', surface: 'process' }); s = reduce(s, { type: 'focus', activity: 'Fulfilment fee' }); s = reduce(s, { type: 'go', surface: 'organisation' });
  s = reduce(s, { type: 'back' }); assert.deepEqual([s.surface, s.focus?.activity], ['process', 'Fulfilment fee']); s = reduce(s, { type: 'back' }); assert.deepEqual([s.surface, s.focus], ['process', null]); s = reduce(s, { type: 'back' }); assert.equal(s.surface, 'money'); assert.equal(reduce(s, { type: 'back' }), s);
});
test('reset returns to the start; loading a new file replaces everything, including the position', () => {
  let s = reduce(loaded(), { type: 'focus', activity: 'Fulfilment fee' }); assert.deepEqual(reduce(s, { type: 'reset' }), initialState());
  const t = reduce(s, { type: 'load', text: generate({ seed: 3, days: 14 }).files[0], origin: 'synthetic' }); assert.deepEqual([t.surface, t.focus, t.history], ['money', null, []]); assert.notEqual(t.data.counts.dataLines, s.data.counts.dataLines);
});
test('synthetic data opens every surface with the sample label once; uploaded data never shows it', () => {
  for (const sf of SURFACE_IDS) { const t = view(reduce(loaded(), { type: 'go', surface: sf })).lines; if (sf !== 'money') assert.equal(t.filter((x) => x === SYNTHETIC_LABEL).length, 1, sf); assert.equal(t[0], SYNTHETIC_LABEL); }
  const u = reduce(initialState(), { type: 'load', text: file(), origin: 'uploaded', financial: FIN }); for (const sf of SURFACE_IDS) assert.ok(!view(reduce(u, { type: 'go', surface: sf })).lines.join(' ').includes('made up for testing'));
});
test('relatedToActivity matches whole activity names only', () => {
  const a = { bottlenecks: [{ from: 'Sale', to: 'Selling fee + Tax line', fromActivities: ['Sale'], toActivities: ['Selling fee', 'Tax line'] } /* main's ruling: display text is never parsed; the fixture now carries activities as data, same assertions */, { from: 'Sale refund', to: 'X' }], rework: [{ activity: 'Sale' }, { activity: 'Refund of sale' }] };
  const r = relatedToActivity(a, 'Sale'); assert.equal(r.bottlenecks.length, 1); assert.deepEqual(r.rework, [{ activity: 'Sale' }]); assert.equal(relatedToActivity(a, 'Tax line').bottlenecks.length, 1);
});
test('focus on an activity shows the uneven waits around it and does not say nothing stands out', () => {
  const an = { ok: true, synthetic: false, bottlenecks: [], rework: [], mixed: [{ from: 'Sale', to: 'Selling fee', precision: 'time', cases: 30, slowCases: 10, usualMs: 3600000, medianMs: 3600000, slowestMs: 864000000, evidence: [{ caseId: 'A', file: 0, line: 4, settlementId: 'S1', waitMs: 864000000 }] }] };
  const r = relatedToActivity(an, 'Sale'); assert.equal(r.mixed.length, 1); assert.equal(relatedToActivity(an, 'Sal').mixed.length, 0);
});
test('focus on an activity whose only finding is an uneven wait does not say nothing stands out', () => {
  const s = reduce(loaded(), { type: 'focus', activity: 'Sale' });
  const mixed = [{ from: 'Sale', to: 'Selling fee', precision: 'time', cases: 30, slowCases: 10, usualMs: 3600000, medianMs: 3600000, slowestMs: 864000000, evidence: [{ caseId: 'A', file: 0, line: 4, settlementId: 'S1', waitMs: 864000000 }] }];
  const v = view({ ...s, data: { ...s.data, analysis: { ...s.data.analysis, bottlenecks: [], rework: [], mixed } } }); const t = v.lines.join(' ');
  assert.match(t, /Uneven wait/); assert.ok(!/Nothing in your orders stands out/.test(t), t);
});
