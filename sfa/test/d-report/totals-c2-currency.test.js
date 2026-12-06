// C2 (parent ruling, 06:06): a currency appears in byCurrency only if a row contributed an amount to one of its buckets, or one of
// its buckets is unavailable. A currency that contributed nothing must be absent, and its row named in excluded - never a bucket of
// zeros, which reads as "there is no money in this currency" when a row in it was in fact excluded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';

const F = (o = {}) => ({
  id: 'D1:SKU:FBA:2026-10-20', rule: 'D1', kind: 'fee_step', sku: 'SKU', firstDay: '2026-10-20', lastDay: '2026-10-20',
  currency: 'EUR', money: null, units: 1, orders: 1, title: 't', formula: 'f', confidence: 'high', doesNotProve: 'x', assumptions: [],
  refs: [], refsTotal: 0, refsTruncated: false, claimable: false, claimState: 'estimate_only', filingState: 'ready', ...o,
});
const R = (findings) => ({ ok: true, params: {}, findings, health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, dataQuality: [] });

test('C2 a currency whose only row contributed nothing gets no bucket, and the row is named in excluded', () => {
  const eur = F({ sku: 'A', currency: 'EUR', extraMoney: 9.99 });
  const jpy = F({ sku: 'B', currency: 'JPY', money: 500 }); // an estimate carrying a charge figure: no estimate figure to count
  const d = deriveTotals(R([eur, jpy]));
  assert.equal(d.byCurrency.JPY, undefined, 'a bucket of zeros was created for a currency that contributed nothing');
  assert.equal(d.byCurrency.EUR.estimate.minor, 999, 'the EUR estimate is no longer counted');
  const named = d.excluded.find((x) => x.state === 'estimate_only' && x.currency === 'JPY');
  assert.ok(named, 'the JPY row is not named in excluded');
  assert.equal(named.minor, 500, 'the excluded row lost its figure');
  // the same through resolveTotals, which is what the exports read
  assert.equal(resolveTotals(R([eur, jpy])).byCurrency.JPY, undefined, 'resolveTotals created the empty bucket');
});
