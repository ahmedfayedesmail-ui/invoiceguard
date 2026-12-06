// Round 2, item 6 security fixes: the first-number line names every currency that has claimable money (never one by key order),
// does not lead with "You can point to" when the run was partial, and says some of it may be held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstNumberText } from '../../web/ui/claim.js';
const cell = (minor, count = 1) => ({ minor, count, money: minor / 100 });
const by = (o) => Object.fromEntries(Object.entries(o).map(([c, m]) => [c, { claimable: cell(m), needsReview: cell(0, 0), estimate: cell(0, 0) }]));
const rep = (o, extra = {}) => ({ partial: false, findings: [{ currency: 'EUR', claimState: 'claimable', filingState: 'ready' }], ...extra, totals: { byCurrency: by(o) } });
const T = (r, n = 2) => firstNumberText(r, r.totals, n);
test('two currencies: both are named, neither silently dropped, and not added', () => {
  const t = T(rep({ EUR: 450, GBP: 900 }));
  assert.match(t, /4\.50/); assert.match(t, /9\.00/); assert.match(t, /EUR/); assert.match(t, /GBP/);
  assert.doesNotMatch(t, /13\.50/);
  assert.match(t, /separate|not added/i);
});
test('the text does not depend on the order the currencies arrive in', () => { assert.equal(T(rep({ EUR: 450, GBP: 900 })), T(rep({ GBP: 900, EUR: 450 }))); });
test('one currency keeps the plain line', () => { assert.match(T(withFiling({ ready: 4.5, held: 0, noRoute: 0, pastWindow: 0 })), /^You can point to 4\.50 EUR in your own files \(1 finding\)\.$/); });
test('a partial run does not lead with "You can point to" and says part of the file was not read', () => {
  for (const partial of [true, undefined]) { const r = rep({ EUR: 450 }, { partial }); if (partial === undefined) delete r.partial; const t = T(r); assert.doesNotMatch(t, /^You can point to/); assert.match(t, /not (a )?full|could not be read|skipped|partial/i, String(partial)); assert.match(t, /4\.50/); }
});
const cellsOf = (o) => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, { minor: n * 100, count: n ? 1 : 0 }]));
const withFiling = (filing, o = { EUR: 450 }) => { const r = rep(o); for (const c of Object.keys(r.totals.byCurrency)) r.totals.byCurrency[c].filing = cellsOf(filing); return r; };
test('the caveat names the actual cause, from the filing cells', () => {
  assert.match(T(withFiling({ ready: 0, held: 0, noRoute: 4.5, pastWindow: 0 })), /\(no claim route stated here, see below\)/);
  assert.match(T(withFiling({ ready: 3, held: 1.5, noRoute: 0, pastWindow: 0 })), /\(some in needs review, see below\)/);
  assert.match(T(withFiling({ ready: 3, held: 0, noRoute: 0, pastWindow: 1.5 })), /\(some past the window, see below\)/);
  assert.match(T(withFiling({ ready: 0, held: 1, noRoute: 2, pastWindow: 1.5 })), /\(no claim route stated here; some in needs review; some past the window, see below\)/);
});
test('no caveat when every claimable figure is ready, and no "held" claim when the cause is only a missing route', () => {
  assert.doesNotMatch(T(withFiling({ ready: 4.5, held: 0, noRoute: 0, pastWindow: 0 })), /see below/);
  assert.doesNotMatch(T(withFiling({ ready: 0, held: 0, noRoute: 4.5, pastWindow: 0 })), /held/);
});
test('with no filing cells at all the line fails closed to "no claim route stated here"', () => { assert.match(T(rep({ EUR: 450 })), /no claim route stated here, see below/); });
test('the caveat is summed over the claimable currencies', () => {
  const r = withFiling({ ready: 0, held: 0, noRoute: 1, pastWindow: 0 }, { EUR: 450, GBP: 900 }); r.totals.byCurrency.GBP.filing = cellsOf({ ready: 9, held: 0, noRoute: 0, pastWindow: 0 });
  assert.match(T(r), /no claim route stated here, see below/);
});

// QA: the summary said "no amount you can point to in your files yet" beside a D1 card showing 5.60 EUR. Nothing was
// confirmed, but the card does show an amount a decision or a missing file gates, so the line must say which kind it means.
test('no confirmed money but a card with a gated amount: the line says no amount is confirmed yet, not that there is none', () => {
  const r = { partial: false, findings: [{ currency: 'EUR', claimState: 'needs_review' }], totals: { byCurrency: { EUR: { claimable: cell(0, 0), needsReview: cell(560, 1), estimate: cell(0, 0) } } } };
  const t = firstNumberText(r, r.totals, 1);
  assert.match(t, /no amount is confirmed yet/);
  assert.match(t, /not money you can point to in your files until/);
  assert.doesNotMatch(t, /no amount you can point to in your files yet/);
});
test('with no money anywhere the plain line still stands', () => {
  const r = { partial: false, findings: [{ currency: 'EUR', claimState: 'needs_review' }], totals: { byCurrency: { EUR: { claimable: cell(0, 0), needsReview: cell(0, 0), estimate: cell(0, 0) } } } };
  assert.match(firstNumberText(r, r.totals, 1), /no amount you can point to in your files yet/);
});
test('no claimable money keeps the count line', () => { assert.match(T({ partial: false, findings: [{}, {}], totals: { byCurrency: {} } }), /^2 findings in 2 files/); });
