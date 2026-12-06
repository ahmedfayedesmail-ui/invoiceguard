// R1 (parent ruling, 05:53): a refused figure in a state with no bucket (unreliable_file, advisory, listing_only) makes no total unavailable.
// It is named in `excluded` with its state, it is never shown as a figure, and it is never added to any total. Unavailability is never widened
// beyond a figure that would have been inside the total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';

const F = (o = {}) => ({
  id: 'D1:SKU:FBA:2026-10-20', rule: 'D1', kind: 'fee_step', sku: 'SKU', firstDay: '2026-10-20', lastDay: '2026-10-20',
  currency: 'EUR', money: 5, units: 1, orders: 1, title: 't', formula: 'f', confidence: 'high', doesNotProve: 'x', assumptions: [],
  refs: [], refsTotal: 0, refsTruncated: false, claimable: true, claimState: 'claimable', filingState: 'ready', ...o,
});
const R = (findings) => ({ ok: true, params: {}, findings, health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, dataQuality: [] });

// Two refused figures in states that own no bucket: one refused on minor units, one refused because the value is not a number.
const REFUSED = [
  F({ id: 'D1:B:FBA:2026-10-20', sku: 'B', money: 1.005, claimState: 'advisory', claimable: false }),
  F({ id: 'D1:C:FBA:2026-10-20', sku: 'C', money: '7.77', claimState: 'listing_only', claimable: false }),
];

test('R1 a refused figure in a state with no bucket leaves every total exactly as it was', () => {
  const clean = F({ sku: 'A', money: 5 });
  const base = deriveTotals(R([clean]));
  const withRefused = deriveTotals(R([clean, ...REFUSED]));
  assert.deepEqual(withRefused.byCurrency.EUR.claimable, base.byCurrency.EUR.claimable, 'a refused figure in a state with no bucket made the claimable total unavailable');
  assert.deepEqual(withRefused.byCurrency.EUR.needsReview, base.byCurrency.EUR.needsReview, 'the needs-review total changed');
  assert.deepEqual(withRefused.byCurrency.EUR.estimate, base.byCurrency.EUR.estimate, 'the estimate total changed');
  assert.equal(withRefused.byCurrency.EUR.claimable.minor, 500, 'the figure that was counted is no longer the figure');
  // Each refusal is named with its state, marked refused, and carries no figure.
  for (const state of ['advisory', 'listing_only']) {
    const e = withRefused.excluded.find((x) => x.state === state);
    assert.ok(e, `${state} is not named in excluded`);
    assert.equal(e.refused, true, `${state} is named but not as refused`);
    assert.equal(e.minor, null, `${state} carries a figure it should not have`);
  }
  // And through resolveTotals, which is what the exports read.
  const resolved = resolveTotals(R([clean, ...REFUSED]));
  assert.deepEqual(resolved.byCurrency.EUR.claimable, base.byCurrency.EUR.claimable, 'resolveTotals made the claimable total unavailable');
});

test('R1 the same holds when the gate states the totals: a refused bucket-less figure is not a disagreement', () => {
  const clean = F({ sku: 'A', money: 5 });
  const report = R([clean, ...REFUSED]);
  report.totals = { byCurrency: { EUR: { claimable: { minor: 500, count: 1 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } } };
  const resolved = resolveTotals(report);
  assert.equal(resolved.byCurrency.EUR.claimable.minor, 500, 'the gate figure was not kept');
  assert.notEqual(resolved.byCurrency.EUR.claimable.unsafe, true, 'a refused bucket-less figure marked the gate figure unsafe');
  assert.deepEqual(resolved.mismatches, [], 'a refused bucket-less figure was reported as a disagreement with the gate');
});
