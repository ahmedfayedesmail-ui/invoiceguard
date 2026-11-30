// Round 2, item 3: a pair seen in a cited secondary source (worked example) is known as observed_other; pairs with no source stay held. Nothing here is a fee rule and nothing is authoritative.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyPairDetailed, classifyPair, HELD_UNKNOWN_VALUE, PAIR_SUPPLEMENT } from '../../src/ingest/dictionary.js';
test('ItemWithheldTax | MarketplaceFacilitatorVAT-Principal is known, observed_other, not authoritative, with a source', () => {
  const r = classifyPairDetailed('ItemWithheldTax', 'MarketplaceFacilitatorVAT-Principal');
  assert.equal(r.known, true); assert.equal(r.cls, 'observed_other'); assert.equal(r.authoritative, false);
  const src = JSON.parse(readFileSync(new URL('../../docs/research/pair-supplement-sources.json', import.meta.url), 'utf8')).pairs;
  for (const x of PAIR_SUPPLEMENT) { const e = src.find((y) => y.pair === x.pair); assert.ok(e, 'cited: ' + x.pair); assert.match(e.url, /^https:\/\//); assert.ok(e.evidence); }
});
test('pairs without a cited source stay held', () => {
  for (const [t, d] of [['Promotion', 'Principal'], ['ItemFees', 'FuelAndLogisticsSurcharge'], ['ItemWithheldTax', 'Commission'], ['ItemFees', 'MarketplaceFacilitatorVAT-Shipping2']]) assert.equal(classifyPair(t, d), HELD_UNKNOWN_VALUE, t + '|' + d);
});
