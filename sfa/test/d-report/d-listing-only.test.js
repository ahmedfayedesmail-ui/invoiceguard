// A finding with no money figure is a list to review. It gets no claim-steps hold and no sentence about money being reported as found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { claimChecklist } from '../../src/report/index.js';

test('a listing-only finding with no money has no claim-steps hold and no "money is reported as found"', () => {
  const lo = { rule: 'D8', marketplace: 'ES', claimable: false, claimState: 'listing_only', extraMoney: 3.1, currency: 'EUR' };
  assert.ok(!blindSpotsOf({ findings: [lo] }, {}).some((b) => b.code === 'CLAIM_STEPS_NOT_RESEARCHED'), 'a claim-steps hold on a finding with no money');
  for (const m of ['US', 'ES', 'FR']) assert.ok(!/reported as found/.test(claimChecklist({ ...lo, marketplace: m }, { marketplace: m }).note), `${m}: a sentence about money on a finding with none`);
  const withMoney = { ...lo, money: 3.1, claimable: true, claimState: 'claimable', marketplace: 'FR' };
  assert.ok(blindSpotsOf({ findings: [withMoney] }, {}).some((b) => b.code === 'CLAIM_STEPS_NOT_RESEARCHED') || /reported as found/.test(claimChecklist({ ...withMoney, marketplace: 'JP' }, { marketplace: 'JP' }).note), 'vacuous: a finding with money never gets the sentence either');
});
