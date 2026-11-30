// Round 2, item 3: a pair seen in a cited secondary source (worked example) is known as observed_other; pairs with no source stay held. Nothing here is a fee rule and nothing is authoritative.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPairDetailed, classifyPair, HELD_UNKNOWN_VALUE, PAIR_SUPPLEMENT } from '../../src/ingest/dictionary.js';
test('ItemWithheldTax | MarketplaceFacilitatorVAT-Principal is known, observed_other, not authoritative, with a source', () => {
  const r = classifyPairDetailed('ItemWithheldTax', 'MarketplaceFacilitatorVAT-Principal');
  assert.equal(r.known, true); assert.equal(r.cls, 'observed_other'); assert.equal(r.authoritative, false);
  const e = PAIR_SUPPLEMENT.find((x) => x.pair === 'itemwithheldtax|marketplacefacilitatorvat-principal');
  assert.match(e.url, /^https:\/\//); assert.ok(e.evidence);
});
test('pairs without a cited source stay held', () => {
  for (const [t, d] of [['Promotion', 'Principal'], ['ItemFees', 'FuelAndLogisticsSurcharge'], ['ItemWithheldTax', 'Commission'], ['ItemFees', 'MarketplaceFacilitatorVAT-Shipping2']]) assert.equal(classifyPair(t, d), HELD_UNKNOWN_VALUE, t + '|' + d);
});
