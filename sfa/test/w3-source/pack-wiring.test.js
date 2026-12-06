// W3 design tests (written first, expected to fail until derivePack is wired to selectPack).
// Today derivePack validates ONE seller pack at one day (the latest day in the files), so a file that spans the
// 2026-10-14 / 2026-10-15 peak boundary is checked against one table for every row, or against none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivePack } from '../../src/engine/derive/pack.js';
const T = { name: 'Small', maxLongest: 30, maxMedian: 20, maxShortest: 10, maxWeight: 0.6, fee: 2.5 };
const P = (id, from, to, extra = {}) => ({ id, feeType: 'fulfilment', source: 'synthetic', reviewedOn: from, expiresOn: to, validFrom: from, validTo: to, currency: 'EUR', marketplacePattern: 'amazon\\.de', tiers: [T], ...extra });
const np = P('np', '2026-01-15', '2026-10-14'), pk = P('pk', '2026-10-15', '2027-01-14');
const ctx = (rulePack, days) => ({ input: { rulePack }, health: { rulesNotRun: [] }, all: days.map((day) => ({ day })), files: [], curs: ['EUR'], mkts: ['Amazon.de'] });
test('W3-1 a list of packs gives each row the pack for its own day and store', () => {
  const r = derivePack(ctx([np, pk], ['2026-10-14', '2026-10-15']));
  assert.equal(typeof r.packFor, 'function', 'derivePack must return packFor(row)');
  assert.equal(r.packFor({ day: '2026-10-14', marketplace: 'Amazon.de' }).pack.id, 'np');
  assert.equal(r.packFor({ day: '2026-10-15', marketplace: 'Amazon.de' }).pack.id, 'pk');
});
test('W3-2 a row with no applying pack is held with PACK_NONE, never the nearest pack', () => {
  const r = derivePack(ctx([np, pk], ['2026-10-14']));
  assert.equal(r.packFor({ day: '2027-02-01', marketplace: 'Amazon.de' }).code, 'PACK_NONE');
  assert.equal(r.packFor({ day: '2026-10-14', marketplace: 'Amazon.es' }).code, 'PACK_NONE');
});
test('W3-3 two packs of one fee type that both apply to a day hold that row and choose nothing', () => {
  const r = derivePack(ctx([pk, P('pk2', '2026-10-01', '2027-02-01')], ['2026-11-01']));
  const s = r.packFor({ day: '2026-11-01', marketplace: 'Amazon.de' });
  assert.equal(s.ok, false); assert.equal(s.code, 'PACK_CONFLICT');
});
test('W3-4 one pack object still works as before (packV unchanged, single pack)', () => {
  const r = derivePack(ctx(pk, ['2026-11-01']));
  assert.equal(r.packV.ok, true); assert.equal(r.packV.pack.id, 'pk');
});
