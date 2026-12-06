// A needs_review row carrying only extraMoney is counted, and counted as an estimate. portfolio-queue.js used to return null for it
// before figure.js was consulted (line 53), which is why a real defect sat in green code: the property generator never produced such a
// row, so no test ever exercised it. This test produces exactly one, and asserts the money reaches the needs-review total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { figureFor } from '../../src/report/figure.js';
import { mkFinding, mkReport } from '../office/helpers.js';

const world = (f) => ({ clients: [{ clientId: 'C1', label: 'C1', periods: [{ periodId: 'P1', runId: 'r1', ruleVersion: 'rv1', snapshot: 'full', report: mkReport([f]) }] }] });

test('a needs_review row whose only figure is an estimate is counted in needs review, and named as an estimate', () => {
  const f = mkFinding({ id: 'NR-1', sku: 'K1', claimState: 'needs_review', currency: 'EUR', money: null, extraMoney: 7.77 });
  // figure.js decides the figure for this state, and it says 777 minor from extraMoney.
  assert.deepEqual(figureFor(f, 'needs_review'), { status: 'ok', currency: 'EUR', minor: 777, major: 7.77, source: 'extraMoney' });
  const q = buildPortfolioQueue(world(f), { currency: 'EUR' });
  assert.equal(q.totalsByCurrency.EUR?.needsReview.minor, 777, 'the estimate on a needs-review row was dropped from the needs-review total');
  assert.equal(q.totalsByCurrency.EUR?.needsReview.count, 1);
  const row = q.ranked.find((r) => r.sku === 'K1');
  assert.ok(row, 'the row is not in the ranked list');
  assert.equal(row.valueMinor, 777);
  assert.equal(row.valueKind, 'extraMoney', 'the field that was read is not the field that is named');
});
