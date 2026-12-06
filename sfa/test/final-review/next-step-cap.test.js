// The next step prints whole: report.md, evidence.txt and the page show the same sentence, so no rule or store may write
// one longer than the cap those two files cut at. A text that fits today but not tomorrow would be cut silently in the
// export and shown in full on the page, which is the disagreement S-18 forbids.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextStep, NEXT_STEP_CAP } from '../../src/report/next-step.js';

const RULES = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
const MARKETS = ['US', 'ES', 'FR', 'IT', 'UK', 'DE', 'NL', 'PL', 'SE', 'BE', 'IE', 'Amazon.es', 'Amazon.com', 'JP', '', null];
const finding = (rule, mk) => ({ rule, claimState: 'claimable', currency: 'EUR', money: 14.5, extraMoney: 3, sku: 'SKU-1', firstDay: '2026-09-01', lastDay: '2026-09-30', units: 12, orders: 4, marketplace: mk ?? undefined, deadline: { date: '2026-12-01', basis: 'a window the seller entered', sellerEntered: true } });

test('every rule on every marketplace writes a next step that fits the export cap', () => {
  for (const rule of RULES) for (const mk of MARKETS) {
    for (const state of ['claimable', 'needs_review', 'listing_only', 'advisory', 'estimate_only']) {
      const a = nextStep(finding(rule, mk), { rank: 1, state, fileNames: ['settlement.txt'], detailCap: 60 }).action;
      assert.ok(typeof a === 'string' && a.length > 0, `${rule}/${mk ?? 'none'}/${state} has no next step`);
      assert.ok(a.length <= NEXT_STEP_CAP, `${rule}/${mk ?? 'none'}/${state}: ${a.length} chars, cap ${NEXT_STEP_CAP}`);
    }
  }
});

test('the export and the evidence file cut at that same cap, so the page cannot disagree with them', () => {
  const md = readFileSync(new URL('../../src/report/report-md.js', import.meta.url), 'utf8');
  const ev = readFileSync(new URL('../../src/report/evidence.js', import.meta.url), 'utf8');
  assert.match(md, /mdText\(next\.action, NEXT_STEP_CAP\)/, 'report.md must use the shared cap');
  assert.match(ev, /clean\(next\.action, NEXT_STEP_CAP\)/, 'evidence.txt must use the shared cap');
  assert.doesNotMatch(md, /next\.action, 400\)/, 'a second, smaller cap for the next step would cut it again');
  assert.doesNotMatch(ev, /next\.action, 400\)/, 'a second, smaller cap for the next step would cut it again');
});

test('the cap is wide enough for the longest text the report can hold, and the page prints the whole one', () => {
  assert.ok(NEXT_STEP_CAP >= 600, 'the cap must leave room for the D1 EU sentence, which is the longest');
  const a = nextStep(finding('D1', 'ES'), { rank: 1, state: 'claimable' }).action;
  assert.match(a, /It may also be a published rate-card change, not an overcharge\.$/, 'the last sentence must survive whole');
  assert.ok(a.length <= NEXT_STEP_CAP);
});
