// Workstream G: the absence half of the claims policy (docs/product/what-we-claim.md, refusal 5 and the
// "never use the US checklist for an EU store" rule). These are claims about what must NOT appear, so the
// test is written against our own data rather than against rendered strings: no researched US checklist and
// no stated window may reach an ES or DE case, whatever the rule.
//
// This one needs no policy list, so unlike the two sweeps beside it, it runs today.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimChecklist, statedWindow, STATED_WINDOWS } from '../../../src/report/index.js';
import { PACK_MARKETS } from '../../../src/report/claim-checklist.js';

const mk = (marketplace, rule) => ({ id: 'x', rule, marketplace, firstDay: '2026-08-01', money: 10, claimable: true });

test('no US checklist and no stated deadline reach an ES or DE case', () => {
  // The check has to be able to fail, so first prove the US side does carry both.
  const us = claimChecklist(mk('Amazon.com', 'D3'), {});
  assert.equal(us.loaded, true, 'the US case loads a researched checklist, so the negative below is not vacuous');
  // The window is stated only for an explicit checklist id: a rule alone no longer settles it (D1/D3/D9 ruling), so the positive probe names the pack.
  const usWindow = statedWindow({ ...mk('Amazon.com', 'D3'), checklistId: 'us-fba-fee-weight-dimensions' }, { asOf: '2026-10-20' });
  assert.ok(usWindow, 'and the US case with an explicit checklist id states a window');
  assert.equal(usWindow.id, 'us-fba-weight-dimensions-page'); assert.equal(usWindow.latestDate, null, 'no latest date is invented'); assert.ok(!('daysLeft' in usWindow), 'and it carries no day count');
  assert.equal(statedWindow(mk('Amazon.com', 'D3'), { asOf: '2026-10-20' }), null, 'a US D3 with no explicit checklist id states no window');

  for (const market of ['ES', 'DE', 'IT', 'FR', 'UK']) {
    for (const rule of ['D3', 'D5', 'D9']) {
      const f = mk(market, rule);
      assert.equal(claimChecklist(f, {}).loaded, false, `${market} ${rule} must not carry a US checklist`);
      assert.equal(statedWindow(f, { asOf: '2026-10-20' }), null, `${market} ${rule} must not state a deadline`);
    }
  }
});

test('every researched pack is US-sourced, and every stated window belongs to one of them', () => {
  assert.deepEqual([...new Set(Object.values(PACK_MARKETS))], ['US'], 'the researched packs are US documents');
  for (const id of Object.keys(STATED_WINDOWS)) assert.equal(PACK_MARKETS[id], 'US', `${id} has a stated window but is not a researched US pack`);
});
