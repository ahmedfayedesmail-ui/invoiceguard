import { PACK_SENTENCES } from '../../src/engine/derive/coverage.js';
// validatePack reads the weight-banded packs the research branch ships, and a pack whose period has ended is valid data. SYNTHETIC packs. Real packs are R's data and are not copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePack, tierOf, feeOf } from '../../src/rulepack.js';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep, order } from './redteam/gen.mjs';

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

test('coverage.run and coverage.packs say what this run was given and what became of it', () => {
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  const none = runAudit({ settlements: [s] }).coverage;
  assert.deepEqual(none.packs, []); assert.equal(none.run.packSelection, 'seller_supplied_only'); assert.deepEqual(none.run.marketplaces, ['Amazon.de']);
  const out = runAudit({ settlements: [s], rulePack: JSON.stringify(mk()), asOf: '2026-12-01' }).coverage.packs;
  assert.equal(out.length, 1); assert.equal(out[0].disposition, 'out_of_period'); assert.equal(out[0].reason, PACK_SENTENCES.out_of_period);
  const held = runAudit({ settlements: [s], rulePack: JSON.stringify(mk({ marketplacePattern: 'amazon\\.fr' })), asOf: '2026-06-01' }).coverage.packs;
  assert.equal(held[0].disposition, 'held'); assert.equal(held[0].reason, PACK_SENTENCES.held);
  const valid = runAudit({ settlements: [s], rulePack: JSON.stringify(mk()), asOf: '2026-06-01' }).coverage.packs;
  assert.equal(valid[0].disposition, 'valid_not_used'); assert.deepEqual(valid[0].usedBy, []); assert.equal(valid[0].reason, PACK_SENTENCES.valid_not_used);
});
test('a D7 finding carries amountType as its own field, the raw value from the file', () => {
  const rows = run(rep(3, 6), 'G1', 0, 4); const d = tsv([...rows, ...order(50, 9, 'G1', 1, 1, { desc: 'ZzUnknownFee' })]);
  const r = runAudit({ settlements: [d] }); const d7 = r.findings.filter((f) => f.rule === 'D7');
  assert.ok(d7.length && d7.every((f) => typeof f.amountType === 'string'));
});

test('every check that ran carries a numeric examined and flagged; the run says no bundled table was consulted', () => {
  const cov = runAudit({ settlements: [tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' })] }).coverage;
  assert.equal(cov.run.bundledFeeTablesConsulted, false);
  for (const r of cov.perRule.filter((x) => x.ran)) { assert.equal(typeof r.examined, 'number', r.rule); assert.equal(typeof r.flagged, 'number', r.rule); }
});

test('every perRule and packs entry carries a label that states what was examined and no verdict', () => {
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  const cov = runAudit({ settlements: [s], rulePack: JSON.stringify(mk()), asOf: '2026-06-01' }).coverage;
  for (const e of [...cov.perRule, ...cov.packs]) { assert.ok(typeof e.label === 'string' && e.label.length > 3, e.rule ?? e.id); assert.ok(!/verified|correct|clean|checked out|proven|reliable/i.test(e.label), e.label); }
});

test('file-controlled values in seller-read text are plain tokens or a positional reference', async () => {
  const { plainToken, plainList } = await import('../../src/engine/shared.js');
  assert.equal(plainToken('DE-2026.10:a_1', 'x'), 'DE-2026.10:a_1');
  assert.equal(plainToken('ABC-123', 'settlement 1'), 'ABC-123');
  assert.equal(plainToken('<b>x</b>', 'settlement 1'), 'settlement 1');
  assert.equal(plainToken('A'.repeat(65), 'settlement 1'), 'settlement 1');
  assert.deepEqual(plainList(['EUR', 'E U R'], 'currency'), ['EUR', 'currency 2']);
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  const r = runAudit({ settlements: [s] });
  const hostile = runAudit({ settlements: [s.split('Amazon.de').join('<b>x</b>')] });
  for (const m of hostile.health.coverage.marketplaces) assert.match(m, /^[A-Za-z0-9._:-]{1,64}$|^marketplace \d+$/); assert.ok(!hostile.health.coverage.marketplaces.some((m) => /[<>]/.test(m)));
  for (const c of r.health.coverage.currencies) assert.match(c, /^[A-Za-z0-9._:-]{1,64}$|^currency \d+$/);
});

test('D7 title prints a plain description as-is and a non-token one as a positional reference, whatever the file order', () => {
  const s = tsv(run(rep(3, 6), 'G1', 0, 4), { mk: 'Amazon.de' });
  const hostile = s.replace(/FBAPerUnitFulfillmentFee/g, 'Fee <script>x</script> ; rm').replace(/ItemFees/g, 'ItemFees');
  const r = runAudit({ settlements: [hostile] });
  const t = r.findings.filter((f) => f.rule === 'D7').map((f) => f.title);
  assert.ok(t.length, 'a D7 listing exists');
  for (const x of t) assert.ok(!/[<>;]/.test(x), x);
  assert.ok(t.some((x) => /"description 1"/.test(x)), t.join(' | '));
});

test('the loader passes periodEndDate and periodEndSource through unchanged, and null when absent or not a date', () => {
  const a = ok(mk({ periodEndDate: '2027-01-14', periodEndSource: 'ours' }));
  assert.equal(a.ok, true); assert.equal(a.pack.periodEndDate, '2027-01-14'); assert.equal(a.pack.periodEndSource, 'ours');
  const b = ok(mk({ periodEndDate: '2027-01-14', periodEndSource: 'amazon_stated' })); assert.equal(b.pack.periodEndSource, 'amazon_stated');
  const c = ok(mk()); assert.equal(c.pack.periodEndDate, null); assert.equal(c.pack.periodEndSource, null);
  assert.equal(ok(mk({ periodEndDate: 'soon' })).pack.periodEndDate, null);
});
