// Second cross-review of the money surface (D1, D2, D9, D10 and the 499.6 / '500' / empty-cell finds). Each case failed on the code before this change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { feeTypeBreakdown, feeTypeSentence, feeTypeMismatches } from '../../src/report/fee-types.js';
import { figureFor } from '../../src/report/figure.js';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';

const base = { rule: 'D1', feeLine: 'X', refs: [{ file: 0, line: 5 }], currency: 'EUR' };
const cell = (minor, count = 1) => ({ money: null, minor, count });
const zero = () => ({ claimable: cell(0, 0), needsReview: cell(0, 0), estimate: cell(0, 0), filing: { ready: cell(0, 0), held: cell(0, 0), noRoute: cell(0, 0), pastWindow: cell(0, 0) } });
const withReady = (minor) => { const c = zero(); c.claimable = cell(minor); c.filing.ready = cell(minor); return { byCurrency: { EUR: c } }; };
const ready = (o) => ({ ...base, claimState: 'claimable', claimable: true, filingState: 'ready', ...o });

test('MD-1 (D1) a finding with no figure of its state is listed with no figure, and never as "ready to claim, 0.00"', () => {
  const fs = [ready({ extraMoney: 5 }), { ...base, claimState: 'estimate_only', money: 5 }];
  const ft = feeTypeBreakdown({ findings: fs });
  const s = feeTypeSentence(ft);
  assert.doesNotMatch(s, /ready to claim/); assert.doesNotMatch(s, /0\.00/);
  assert.equal(ft.currencies[0].kinds.claimable.length, 0); assert.equal(ft.currencies[0].held.length, 1); assert.equal(ft.currencies[0].held[0].count, 2); // D7: two held states under one fee line share one entry
  assert.equal(ft.totalsByCurrency.EUR.claimable, 0);
});
test('MD-2 (D2) three findings of 90071992547409.91 EUR have no exact sum: unavailable, never a wrong number, never agreement', () => {
  const f = () => ready({ money: 90071992547409.91 });
  const ft = feeTypeBreakdown({ findings: [f(), f(), f()], totals: withReady(null) });
  assert.equal(ft.totalsByCurrency.EUR.claimable, null);
  const s = feeTypeSentence(ft); assert.match(s, new RegExp(UNSAFE_TOTAL_TEXT.slice(0, 20))); assert.doesNotMatch(s, /27021597764222972/);
  assert.equal(ft.checks.reportTotalsAgree, false);
});
test('MD-3 (D2) a report cell that is unavailable agrees with nothing, and the mismatch says unavailable', () => {
  const z = zero(); const bad = { money: null, minor: null, count: 3, unsafe: true }; z.claimable = bad; z.filing.ready = bad; const t = { byCurrency: { EUR: z } };
  const ft = feeTypeBreakdown({ findings: [], totals: t });
  assert.equal(ft.checks.reportTotalsAgree, false);
  assert.ok(feeTypeMismatches(ft, t).some((m) => /unavailable/.test(m.text)));
});
test('MD-4 (D10) a gate cell with minor "", "500" or 499.6 never agrees with a breakdown of 500', () => {
  for (const bad of ['', '500', 499.6]) { const t = withReady(bad); const ft = feeTypeBreakdown({ findings: [ready({ money: 5 })], totals: t }); assert.equal(ft.checks.reportTotalsAgree, false, String(bad)); }
  const ok = feeTypeBreakdown({ findings: [ready({ money: 5 })], totals: withReady(500) }); assert.equal(ok.checks.reportTotalsAgree, true);
});
test('MD-5 (D10) nothing on either side compares nothing: null, never true', () => {
  assert.equal(feeTypeBreakdown({ findings: [], totals: { byCurrency: {} } }).checks.reportTotalsAgree, null);
});
test('MD-6 figureFor refuses a state the report does not know, and sub-minor digits', () => {
  assert.equal(figureFor({ money: 5, currency: 'EUR' }, 'made_up_state').status, 'refused');
  assert.equal(figureFor({ money: 1.005, currency: 'EUR' }, 'claimable').status, 'refused');
  assert.equal(figureFor({ money: 0.1 + 0.2, currency: 'EUR' }, 'claimable').status, 'refused');
  assert.equal(figureFor({ money: 500, currency: 'JPY' }, 'claimable').minor, 500);
  assert.equal(figureFor({ money: 1.005, currency: 'KWD' }, 'claimable').minor, 1005);
});
test('MD-7 a bare numeric cell of 499.6 or a missing cell never agrees with 500', () => {
  const c = withReady(500); c.byCurrency.EUR.filing.ready = 499.6; assert.equal(feeTypeBreakdown({ findings: [ready({ money: 5 })], totals: c }).checks.reportTotalsAgree, false);
  const m = withReady(500); delete m.byCurrency.EUR.filing.ready; assert.equal(feeTypeBreakdown({ findings: [ready({ money: 5 })], totals: m }).checks.reportTotalsAgree, false);
  const u = withReady(500); u.byCurrency.EUR.filing.ready = { money: null, minor: null, count: 1, unsafe: true }; assert.equal(feeTypeBreakdown({ findings: [ready({ money: 5 })], totals: u }).checks.reportTotalsAgree, false);
});
