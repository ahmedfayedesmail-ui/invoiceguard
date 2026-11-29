import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePack } from '../../src/rulepack.js';
// Held-pack reasons are engine-owned text: nothing the seller typed in a pack (tier name, marketplace pattern) is echoed back.
const T = (name, extra = {}) => ({ name, maxLongest: 30, maxMedian: 20, maxShortest: 10, maxWeight: 0.6, fee: 2.5, ...extra });
const base = { id: 'p', source: 'synthetic', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'zzmarker', tiers: [T('SELLERTEXT-A')] };
test('A pack reasons carry no seller-typed text', () => {
  const cases = [
    { ...base, tiers: [T('SELLERTEXT-A', { fee: -1 })] },
    { ...base, tiers: [T('SELLERTEXT-A', { fee: undefined, feeBands: [] })] },
    { ...base, tiers: [T('SELLERTEXT-A'), T('SELLERTEXT-B', { maxLongest: 10, maxMedian: 10, maxShortest: 5, maxWeight: 0.2 })] },
    { ...base, tiers: [T('SELLERTEXT-A', { feeBands: [{ overWeight: 0, upToWeight: 1, fee: 1 }] })] },
  ];
  for (const c of cases) { const r = validatePack(c, '2026-10-30', ['Amazon.es SELLERMKT']); assert.equal(r.ok, false); assert.ok(!/SELLERTEXT|SELLERMKT/.test(r.reason), r.reason); }
  const m = validatePack(base, '2026-10-30', ['Amazon.es SELLERMKT']); assert.equal(m.ok, false); assert.ok(!/zzmarker|SELLERMKT/.test(m.reason), m.reason);
  assert.match(validatePack(cases[0], '2026-10-30', ['x']).reason, /^Tier 1 /);
});
