import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPack, PACK_SELECT_CODES } from '../../src/engine/pack-select.js';
const T = { name: 'Small', maxLongest: 30, maxMedian: 20, maxShortest: 10, maxWeight: 0.6, fee: 2.5 };
const P = (id, from, to, extra = {}) => ({ id, feeType: 'fulfilment', source: 'synthetic', reviewedOn: from, expiresOn: to, validFrom: from, validTo: to, currency: 'EUR', marketplacePattern: 'amazon\\.de', tiers: [T], ...extra });
const nonpeak = P('np', '2026-01-15', '2026-10-14'), peak = P('pk', '2026-10-15', '2027-01-14');
test('A pack selection is per row: the same table list gives each row the table for its own day and store', () => {
  const r1 = selectPack([nonpeak, peak], { day: '2026-09-01', marketplace: 'Amazon.de' }); assert.equal(r1.ok, true); assert.equal(r1.pack.id, 'np');
  const r2 = selectPack([nonpeak, peak], { day: '2026-11-01', marketplace: 'Amazon.de' }); assert.equal(r2.ok, true); assert.equal(r2.pack.id, 'pk');
});
test('A no applying table is PACK_NONE, never a nearest table; a wrong store or an out-of-period day is held', () => {
  assert.equal(selectPack([nonpeak, peak], { day: '2026-11-01', marketplace: 'Amazon.es' }).code, PACK_SELECT_CODES.PACK_NONE);
  assert.equal(selectPack([nonpeak, peak], { day: '2025-01-01', marketplace: 'Amazon.de' }).code, PACK_SELECT_CODES.PACK_NONE);
  assert.equal(selectPack([], { day: '2026-11-01', marketplace: 'Amazon.de' }).code, PACK_SELECT_CODES.PACK_NONE);
});
test('A blank store or unreadable day is held with its own code', () => {
  assert.equal(selectPack([peak], { day: '2026-11-01', marketplace: '' }).code, PACK_SELECT_CODES.PACK_NO_STORE);
  assert.equal(selectPack([peak], { day: 'x', marketplace: 'Amazon.de' }).code, PACK_SELECT_CODES.PACK_NO_DAY);
  assert.equal(selectPack([peak], { marketplace: 'Amazon.de' }).code, PACK_SELECT_CODES.PACK_NO_DAY);
});
test('A two tables of the same fee type that both apply fail loudly and nothing is chosen', () => {
  const dup = P('pk2', '2026-10-01', '2027-02-01');
  const r = selectPack([peak, dup], { day: '2026-11-01', marketplace: 'Amazon.de' });
  assert.equal(r.ok, false); assert.equal(r.code, PACK_SELECT_CODES.PACK_CONFLICT); assert.deepEqual(r.ids.sort(), ['pk', 'pk2']); assert.equal(r.pack, undefined);
  const other = P('pk3', '2026-10-01', '2027-02-01', { feeType: 'storage' }); const ok = selectPack([peak, other], { day: '2026-11-01', marketplace: 'Amazon.de' });
  assert.equal(ok.ok, true, 'different fee types do not conflict');
});
