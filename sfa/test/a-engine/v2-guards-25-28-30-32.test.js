// v2 guards for four behaviours that, on 8738fd1, were killed ONLY by the frozen v1 root tests (mutation ids 25, 28, 30, 32 in tools/mutations/a-engine.mjs).
// Each test below goes red when its mutation is applied and is green on the real code (shown in the commit message). SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { validatePack, tierOf } from '../../src/rulepack.js';
import { fee, settlement } from '../oracle/oracle-lib.mjs';

const days = (n, from = 1) => Array.from({ length: n }, (_, i) => '2026-09-' + String(from + i).padStart(2, '0'));
const seq = (sku, startDay, units) => units.map((u, i) => fee({ day: '2026-09-' + String(startDay + i).padStart(2, '0'), sku, q: 1, totalCents: -u }));
const d1 = (lines) => runAudit({ settlements: [settlement('S-1', '2026-09-01', '2026-09-30', lines)] }).findings.filter((f) => f.rule === 'D1');

// id 25: a new level must be shown by at least 60% of the 2*minRun rows that follow, not just 3 of them.
// Derivation: 4 lines at 3.00, then 4.00 x3 followed by 7.00, 9.00, 11.00 (three different levels). For the first 4.00 the look-ahead is 6 rows, 3 are near 4.00: 3/6 = 50% < 60%, so it is not a step.
// Every later row has fewer than 3 neighbours near it. No step anywhere, so no D1 finding.
// Control: 4 lines at 3.00 then 6 lines at 4.00: 6/6 is a step, money = 6 units x 1.00 = 6.00 (so the empty result above is not an empty rule).
test('id 25: three rows at a new level among six look-ahead rows (50%) is not a step; six of six is', () => {
  assert.deepEqual(d1([...seq('W', 1, [300, 300, 300, 300]), ...seq('W', 10, [400, 400, 400, 700, 900, 1100])]).map((f) => f.money), [], '3 of 6 near the new level is under 60%');
  const c = d1([...seq('W', 1, [300, 300, 300, 300]), ...seq('W', 10, [400, 400, 400, 400, 400, 400])]);
  assert.equal(c.length, 1, 'control: a clean step is found'); assert.equal(Math.round(c[0].money * 100), 600);
});

// id 28: when the item price moved more than 10% the referral rate change is explained by the price band, not flagged.
// Derivation: commission / principal. 4 orders at price 20.00 with commission 3.00 (15%), then 4 orders at price 25.00 with commission 5.00 (20%).
// Price moved 25% (> 10%), so the rate step is listed as explained and there is no D5 finding. Control: the new price stays 20.00 with commission 4.00 (20%): the same 5-point step is a finding.
const orders = (sku, startDay, price, comm, n) => Array.from({ length: n }, (_, i) => { const day = '2026-09-' + String(startDay + i).padStart(2, '0'); const p = fee({ day, sku, q: 1, totalCents: price, desc: 'Principal', amountType: 'ItemPrice' });
  return [p, { ...fee({ day, sku, q: 1, totalCents: -comm, desc: 'Commission', order: p.order }), item: p.item }]; }).flat();
const d5 = (lines) => { const r = runAudit({ settlements: [settlement('S-1', '2026-09-01', '2026-09-30', lines)] }); return { f: r.findings.filter((x) => x.rule === 'D5'), ex: r.explained.filter((x) => x.rule === 'D5') }; };
test('id 28: a referral rate step with the price up 25% is explained, with the price unchanged it is a finding', () => {
  const moved = d5([...orders('R', 1, 2000, 300, 4), ...orders('R', 10, 2500, 500, 4)]);
  assert.equal(moved.f.length, 0, 'price band: no finding'); assert.equal(moved.ex.length, 1, 'listed as explained instead');
  const flat = d5([...orders('R', 1, 2000, 300, 4), ...orders('R', 10, 2000, 400, 4)]);
  assert.equal(flat.f.length, 1, 'control: same rate step, price unchanged, is a finding'); assert.equal(flat.ex.length, 0);
});

// id 30: a rule pack without a source is held. A pack the seller cannot trace must never be used.
test('id 30: a rule pack with no source (missing, empty or blank) is held; the same pack with a source loads', () => {
  const tier = (name, L, M, S, W, extra) => ({ name, maxLongest: L, maxMedian: M, maxShortest: S, maxWeight: W, ...extra });
  const mk = (o = {}) => ({ id: 't/x', source: 'synthetic test table', reviewedOn: '2026-11-29', validFrom: '2026-01-15', validTo: '2026-10-14', currency: 'EUR', marketplacePattern: 'amazon\\.de', tiers: [tier('Parcel', 45, 34, 26, 1, { fee: 3.5 })], ...o });
  assert.equal(validatePack(mk(), '2026-06-01', ['Amazon.de']).ok, true, 'control');
  for (const bad of [{ source: '' }, { source: '   ' }, { source: undefined }]) { const r = validatePack(mk(bad), '2026-06-01', ['Amazon.de']); assert.equal(r.ok, false, JSON.stringify(bad)); assert.match(r.reason, /no source/); }
});

// id 32: float noise must not move an item to the next tier. 0.1 + 0.2 is 0.30000000000000004 in floating point; a tier limit of 0.3 holds an item of "0.1 kg + 0.2 kg".
// The same for a side: 0.1 + 0.2 cm against a 0.3 cm limit. Derivation by hand: 0.1 + 0.2 = 0.3 exactly in decimal, so the item is inside the Small tier.
test('id 32: an item whose weight or side is 0.3 by decimal arithmetic stays in the tier whose limit is 0.3', () => {
  const pack = { tiers: [{ name: 'Small', maxLongestCm: 0.3, maxMedianCm: 0.3, maxShortestCm: 0.3, maxWeightKg: 0.3 }, { name: 'Big', maxLongestCm: 99, maxMedianCm: 99, maxShortestCm: 99, maxWeightKg: 99 }] };
  assert.equal(tierOf(pack, [0.2, 0.2, 0.2], 0.1 + 0.2)?.name, 'Small', 'weight 0.1 + 0.2');
  assert.equal(tierOf(pack, [0.1 + 0.2, 0.2, 0.2], 0.2)?.name, 'Small', 'side 0.1 + 0.2');
  assert.equal(tierOf(pack, [0.2, 0.2, 0.2], 0.31)?.name, 'Big', 'control: a real excess still moves to the next tier');
});
