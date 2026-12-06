// A pack with only an expiresOn date (no period) is held when the files go past that date; on or before it, it loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePack } from '../../src/rulepack.js';

const pack = (o = {}) => ({ id: 't/exp', source: 'synthetic test table', reviewedOn: '2026-01-10', expiresOn: '2026-06-30', currency: 'EUR', marketplacePattern: 'amazon\\.de',
  tiers: [{ name: 'Parcel', maxLongest: 45, maxMedian: 34, maxShortest: 26, maxWeight: 1, fee: 3.5 }], ...o });
test('files past expiresOn: the pack is held with PACK_OUT_OF_PERIOD', () => {
  const r = validatePack(pack(), '2026-07-01', ['Amazon.de']);
  assert.equal(r.ok, false); assert.equal(r.code, 'PACK_OUT_OF_PERIOD'); assert.match(r.reason, /expired on 2026-06-30/);
});
test('files on the expiry day or before it: the pack loads', () => {
  assert.equal(validatePack(pack(), '2026-06-30', ['Amazon.de']).ok, true);
  assert.equal(validatePack(pack(), '2026-03-01', ['Amazon.de']).ok, true);
});
