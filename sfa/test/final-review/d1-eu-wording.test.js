// Round 2: the ES/EU D1 next step does not state a claim route or window as fact. It says what the fee step may be, what to compare,
// what the documented EU route is, and that refunds of past fees are not documented. Sources live in docs/research, not in browser-loadable code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextStep } from '../../src/report/next-step.js';
const f = (extra = {}) => ({ rule: 'D1', claimState: 'claimable', currency: 'EUR', money: 14, sku: 'S1', ...extra });
for (const mk of ['ES', 'FR', 'IT', 'UK']) {
  test(`D1 on ${mk}: the six statements, and no route or window stated as fact`, () => {
    const a = nextStep(f(), { rank: 1, state: 'claimable', marketplace: mk }).action;
    assert.ok(a.startsWith(`We have not verified how to file this on the ${mk} marketplace, so no filing step is given here. This fee step may be a measurement or size-tier effect`), a);
    assert.match(a, /compare your measurements with the dimensions Amazon used/i);
    assert.match(a, /the remeasure widget described in Amazon's EU policy documents \(for dimensions and size tier only(?:;|\))/);
    assert.match(a, /for the EU stores we found no public Amazon source, in anything we could read, on refunds of past fees or how far back/i);
    assert.doesNotMatch(a, /documented by Amazon in anything publicly readable/);
    assert.match(a, /may also be a published rate-card change/);
    assert.doesNotMatch(a, /\b\d+ days\b|within \d+|you can claim|ask Seller Support to correct|will be refunded/i, a);
    assert.doesNotMatch(a, /https?:|\.pdf/i, 'no source in the text');
    assert.match(a, /type "remeasure" into the search bar/); assert.doesNotMatch(a, /Seller Central search/, 'the source sentence does not say Seller Central');
  });
}
test('D1 with no marketplace, other EU rules and the US keep their text', () => {
  assert.match(nextStep(f(), { rank: 1, state: 'claimable', marketplace: '' }).action, /could not tell which marketplace/);
  assert.match(nextStep(f({ rule: 'D4' }), { rank: 1, state: 'claimable', marketplace: 'ES' }).action, /not verified how to file this on the ES marketplace/);
  assert.match(nextStep(f(), { rank: 1, state: 'claimable', marketplace: 'Amazon.com' }).action, /Then ask Seller Support to check the fulfilment fee/);
});
test('the sources are in docs/research and no URL for them is in browser-loadable code', () => {
  assert.match(readFileSync(new URL('../../docs/research/eu-fba-fee-dispute-routes.md', import.meta.url), 'utf8'), /phase-3policy\.pdf/);
  assert.doesNotMatch(readFileSync(new URL('../../src/report/next-step.js', import.meta.url), 'utf8'), /phase-3policy|Certification_policy/);
});

test('a store the cited policy does not cover (DE is held back by the owner scope note; NL, PL, SE, BE, IE have no source) gets only the not-verified line, no widget clause', () => {
  for (const mk of ['DE', 'NL', 'PL', 'SE', 'BE', 'IE']) {
    const a = nextStep(f(), { rank: 1, state: 'claimable', marketplace: mk }).action;
    assert.equal(a, `We have not verified how to file this on the ${mk} marketplace, so no filing step is given here.`);
    assert.doesNotMatch(a, /remeasure/i);
  }
});
test('the doc quotes the two source sentences for the covered stores', () => {
  const d = readFileSync(new URL('../../docs/research/eu-fba-fee-dispute-routes.md', import.meta.url), 'utf8');
  assert.ok(d.includes('typing \\"remeasure\\" into the search bar') || d.includes('typing \\\\"remeasure\\\\" into the search bar') || /typing .{0,3}remeasure.{0,3} into the search bar/.test(d));
  assert.match(d, /phase-3policy\.pdf/); assert.match(d, /Certification_policy\.pdf/);
});
