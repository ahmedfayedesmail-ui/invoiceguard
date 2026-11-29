// validatePack reads the weight-banded packs the research branch ships, and a pack whose period has ended is valid data. SYNTHETIC packs. Real packs are R's data and are not copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePack, tierOf, feeOf } from '../../src/rulepack.js';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const tier = (name, L, M, S, W, extra) => ({ name, maxLongest: L, maxMedian: M, maxShortest: S, maxWeight: W, ...extra });
const mk = (o = {}) => ({ id: 't/x', source: 'synthetic test table', reviewedOn: '2026-11-29', validFrom: '2026-01-15', validTo: '2026-10-14', currency: 'EUR', marketplacePattern: 'amazon\\.de',
  tiers: [tier('Envelope', 33, 23, 2.5, 0.46, { feeBands: [{ overWeight: 0, upToWeight: 0.21, fee: 2.31 }, { overWeight: 0.21, upToWeight: 0.46, fee: 2.42 }] }), tier('Parcel', 45, 34, 26, 1, { fee: 3.5 })], ...o });
const ok = (p, asOf = '2026-06-01') => validatePack(p, asOf, ['Amazon.de']);

test('a weight-banded pack with maxLongest/maxWeight names loads and keeps its bands', () => {
  const r = ok(mk()); assert.equal(r.ok, true, r.reason);
  assert.equal(r.pack.tiers[0].bands.length, 2); assert.equal(r.pack.tiers[1].fee, 3.5);
});
test('the fee is the band that holds the weight: upper edge belongs to the lower band, and a gap is null', () => {
  const t = ok(mk()).pack.tiers[0];
  assert.equal(feeOf(t, 0.21), 2.31); assert.equal(feeOf(t, 0.2100001 + 1e-3), 2.42); assert.equal(feeOf(t, 0.46), 2.42); assert.equal(feeOf(t, 0.5), null);
});
test('same dimensions, weight crossing a band boundary: same tier, different fee', () => {
  const p = ok(mk()).pack, a = tierOf(p, [30, 20, 2], 0.2), b = tierOf(p, [30, 20, 2], 0.3);
  assert.equal(a.name, 'Envelope'); assert.equal(b.name, 'Envelope'); assert.notEqual(feeOf(a, 0.2), feeOf(b, 0.3));
});
test('a pack whose period ended before the review is valid for a date inside its own period, and not applied outside it', () => {
  assert.equal(ok(mk(), '2026-06-01').ok, true);
  const out = ok(mk(), '2026-11-20'); assert.equal(out.ok, false); assert.match(out.reason, /outside it/);
  const before = ok(mk(), '2026-01-01'); assert.equal(before.ok, false);
});
test('a review dated before the period starts is the error', () => {
  const r = ok(mk({ reviewedOn: '2026-01-01' })); assert.equal(r.ok, false); assert.match(r.reason, /before its period starts/);
});
test('a tier with both a fee and bands, neither, overlapping bands, or a band above the tier limit is held', () => {
  const t0 = mk().tiers[0];
  for (const bad of [{ ...t0, fee: 1 }, { ...t0, feeBands: undefined }, { ...t0, feeBands: [{ overWeight: 0, upToWeight: 0.3, fee: 1 }, { overWeight: 0.2, upToWeight: 0.4, fee: 1 }] }, { ...t0, feeBands: [{ overWeight: 0, upToWeight: 0.9, fee: 1 }] }])
    assert.equal(ok(mk({ tiers: [bad] })).ok, false);
});
test('the older flat Cm/Kg pack with expiresOn still loads', () => {
  const r = ok({ id: 'o', source: 's', reviewedOn: '2026-01-01', expiresOn: '2026-12-31', currency: 'EUR', marketplacePattern: 'amazon\\.de', tiers: [{ name: 'A', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 1, fee: 2 }] }); assert.equal(r.ok, true, r.reason);
});
test('coverage.rulesPeriod is present with from/to when a pack applied and absent when none did', () => {
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  const withPack = runAudit({ settlements: [s], rulePack: JSON.stringify(mk({ validFrom: '2026-01-15', validTo: '2027-12-31' })), asOf: '2026-06-01' });
  const no = runAudit({ settlements: [s] });
  assert.ok(!('rulesPeriod' in no.coverage));
  assert.deepEqual(withPack.coverage.rulesPeriod, { from: '2026-01-15', to: '2027-12-31' });
});

test('coverage.packsReached lists a pack only when a rule that reads it ran, and is empty for a file with no pack', () => {
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  assert.deepEqual(runAudit({ settlements: [s] }).coverage.packsReached, []);
  const held = runAudit({ settlements: [s], rulePack: JSON.stringify(mk()), asOf: '2026-12-01' });
  assert.deepEqual(held.coverage.packsReached, []);
});
