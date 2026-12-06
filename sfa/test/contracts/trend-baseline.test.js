// A clean earlier period with no finding for a rule is not a figure of zero. These tests failed on the baseline that read `?? 0`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientTrend } from '../../src/office/portfolio.js';
const F = (m) => (m == null ? [] : [{ rule: 'D1', currency: 'EUR', money: m, claimState: 'claimable' }]);
const mkc = (vals) => ({ clientId: 'C', periods: vals.map((m, i) => ({ periodId: 'p' + i, order: i, findings: F(m) })) });

test('TB-1 empty earlier periods do not enter the baseline, and the basis counts only those that carried a figure', () => {
  // six earlier clean periods: four carry 100.00, two carry nothing for the rule; the latest carries 130.00
  const t = clientTrend(mkc([100, null, 100, 100, null, 100, 130]));
  const a = t.abnormal.find((x) => x.rule === 'D1');
  assert.ok(a, 'a rise from 100 to 130 against four earlier figures of 100 is reported');
  assert.equal(a.baselineMedianMinor, 10000, 'the median is the median of the figures, not of figures and zeros');
  assert.equal(a.basis.periods, 4); assert.equal(a.basis.earlierCleanPeriods, 6); assert.equal(a.basis.earlierPeriodsWithoutFigure, 2);
  assert.ok(a.robustZ < 100, 'a z of ' + a.robustZ + ' came from a zero baseline');
});

test('TB-2 a zero spread is said in the basis and in the sentence, never left as a bare score', () => {
  const t = clientTrend(mkc([100, 100, 100, 100, 130]));
  const a = t.abnormal[0]; assert.ok(a);
  assert.match(a.basis.spread, /zero/); assert.match(a.text, /no measured spread/);
  const u = clientTrend(mkc([100, 102, 98, 101, 99, 300])).abnormal[0]; assert.ok(u);
  assert.ok(!/zero/.test(u.basis.spread) && !/no measured spread/.test(u.text), 'a measured spread must not carry the zero-spread statement');
});

test('TB-3 fewer than four earlier periods WITH a figure is not enough, even when there are many empty periods', () => {
  const t = clientTrend(mkc([100, null, null, 100, null, 100, 900]));
  assert.equal(t.abnormal.length, 0, 'three figures and three empty periods is three figures');
});
