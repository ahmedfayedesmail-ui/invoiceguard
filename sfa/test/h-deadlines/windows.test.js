// Claim window rule: per claim type and marketplace, never one global number. Every expectation comes from the research data
// (docs/research/data/claim-windows-eu.json, claim-checklists.json, packs/us/claim-windows.json), not from the engine's output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveClaimWindow, safetSuggestion, marketCode, CLAIM_TYPE_OF_RULE, aggregate } from '../../src/engine/derive/windows.js';

const R = (claimType, marketplace, anchors, asOf) => resolveClaimWindow({ claimType, marketplace, anchors, asOf });

test('W1 conflict cells never produce one deadline (US lost/damaged, removal, SAFE-T)', () => {
  for (const t of ['lost-damaged', 'removal', 'safet']) {
    const w = R(t, 'US', { date: '2026-09-01', refund_charged: '2026-09-01' }, '2026-09-10');
    assert.equal(w.status, 'conflict', t); assert.equal(w.heldReason, 'HELD_CLAIM_WINDOW_CONFLICT'); assert.equal(w.deadline, null, t);
    assert.ok(w.candidates.length >= 2, t); assert.match(w.text, /disagree/);
  }
});

test('W2 ES SAFE-T: 60 days against 7 days, both shown with their ids and sources', () => {
  const w = R('safet', 'ES', { refund_charged: '2026-10-01' }, '2026-10-20');
  assert.deepEqual(w.candidates.map((c) => c.id), ['safet.ES.2025-09-23', 'safet.ES.2026-07-14']);
  assert.equal(w.deadline, null);
  for (const c of w.candidates) { assert.ok(c.sourceUrls[0].startsWith('https://sellercentral.amazon.es/')); assert.ok(c.publishedOn); }
  // 60-day candidate is open on 2026-10-20 (day 19). 7-day candidate cannot be measured: its anchor (return delivery) is not in a settlement.
  assert.equal(w.candidates[0].state, 'open'); assert.equal(w.candidates[1].state, 'undetermined'); assert.match(w.candidates[1].why, /not in your files/);
  assert.equal(w.state, 'possiblyOpen');
});

test('W3 possiblyExpired only when past EVERY candidate, and never while one cannot be measured', () => {
  // refund charged long ago: the 60-day candidate is past, the 7-day one has an anchor that is not in the files
  const w = R('safet', 'ES', { refund_charged: '2026-01-01' }, '2026-11-01');
  assert.equal(w.candidates[0].state, 'past'); assert.notEqual(w.state, 'possiblyExpired'); assert.equal(w.state, 'undetermined');
  assert.equal(aggregate([{ state: 'past' }, { state: 'past' }]), 'possiblyExpired');
  assert.equal(aggregate([{ state: 'past' }, { state: 'open' }]), 'possiblyOpen');
  assert.equal(aggregate([{ state: 'past' }, { state: 'notYetOpen' }]), 'notYetOpen');
  assert.equal(aggregate([]), 'undetermined');
});

test('W4 anchors that are not in a settlement are said to be missing, never replaced by the posting day', () => {
  for (const [t, m] of [['lost-damaged', 'US'], ['removal', 'US'], ['inbound', 'US'], ['inbound', 'UK'], ['removal', 'ES'], ['lost-damaged', 'DE']]) {
    const w = R(t, m, { date: '2026-09-01', fee_charged: '2026-09-01', refund_charged: '2026-09-01', refund_or_replacement: '2026-09-01' }, '2026-09-05');
    assert.equal(w.state, 'undetermined', t + m); assert.equal(w.deadline, null, t + m);
    assert.ok(w.candidates.every((c) => c.anchorInFile === false && !c.closesOn), t + m);
    assert.match(w.text, /not in your files/, t + m);
  }
});

test('W5 refund-posted anchors ARE in the file: customer return US is 60 days to 18 months after the refund', () => {
  const early = R('customer-return', 'US', { refund_or_replacement: '2026-06-01' }, '2026-07-15');
  assert.equal(early.candidates[0].state, 'notYetOpen'); assert.equal(early.candidates[0].opensOn, '2026-07-31'); assert.equal(early.candidates[0].closesOn, '2027-12-01');
  const mid = R('customer-return', 'US', { refund_or_replacement: '2026-06-01' }, '2026-09-01');
  assert.equal(mid.state, 'possiblyOpen'); assert.equal(mid.deadline.date, '2027-12-01'); assert.match(mid.candidates[0].monthsAssumption, /calendar months/);
  assert.equal(R('customer-return', 'US', { refund_or_replacement: '2024-01-31' }, '2026-01-01').candidates[0].closesOn, '2025-07-31');
  assert.equal(R('customer-return', 'US', { refund_or_replacement: '2024-08-31' }, '2026-01-01').candidates[0].closesOn, '2026-02-28', 'end of month clamps');
});

test('W6 no_window_stated: no deadline at all, even with a seller window and an as-of date', () => {
  const w = R('referral-dispute', 'US', { date: '2026-09-01' }, '2026-09-02');
  assert.equal(w.status, 'no_window_stated'); assert.equal(w.deadline, null); assert.equal(w.candidates.length, 0); assert.match(w.text, /no deadline is known/);
});

test('W7 nothing researched for a marketplace or claim type: no deadline, said plainly, nothing borrowed from the US', () => {
  for (const [t, m] of [['fee-weight-dimensions', 'ES'], ['fee-weight-dimensions', 'DE'], ['safet', 'UK'], ['fee-weight-dimensions', null]]) {
    const w = R(t, m, { date: '2026-09-01' }, '2026-09-02');
    assert.equal(w.status, 'not_researched', t + m); assert.equal(w.deadline, null); assert.match(w.text, /No claim window was researched/);
  }
  const es = R('inbound', 'ES', {}, '2026-09-02');
  assert.equal(es.status, 'not_published'); assert.equal(es.candidates.length, 0);
  assert.deepEqual(es.otherMarketplace.map((c) => c.marketplace).sort(), ['DE', 'UK']); assert.ok(es.otherMarketplace.every((c) => c.shownOnlyNotApplied));
});

test('W7b markets with only another marketplace post are not_published, and a possibly superseded post gives no single deadline', () => {
  for (const [t, m] of [['safet', 'IT'], ['lost-damaged', 'FR']]) { const w = R(t, m, { date: '2026-09-01' }, '2026-09-02'); assert.equal(w.status, 'not_published'); assert.equal(w.deadline, null); assert.ok(w.otherMarketplace.length >= 1 && w.otherMarketplace.every((c) => c.shownOnlyNotApplied)); }
  const fr = R('safet', 'FR', { date: '2026-09-01' }, '2026-09-02');
  assert.equal(fr.status, 'single_source_may_be_superseded'); assert.equal(fr.deadline, null); assert.equal(fr.candidates.length, 1);
});

test('W8 candidates from another marketplace are shown, labelled, and never counted', () => {
  const w = R('lost-damaged', 'ES', {}, '2026-09-02');
  assert.equal(w.candidates.length, 1); assert.equal(w.candidates[0].marketplace, 'ES');
  assert.deepEqual(w.otherMarketplace.map((c) => [c.marketplace, c.id]), [['UK', 'lost-damaged.UK.2026-04-06']]);
  assert.equal(w.sourceStatus, 'single_source_may_be_superseded'); assert.match(w.text, /may be out of date/);
});

test('W9 US fee error (itemised): 90 days from the fee charge is read from an undated search excerpt with no quote, so it is shown as a candidate and never as one deadline', () => {
  const w = R('fee-weight-dimensions', 'US', { fee_charged: '2026-09-01' }, '2026-10-01');
  assert.equal(w.status, 'excerpt_unquoted'); assert.equal(w.deadline, null, 'no single deadline while no quoted sentence confirms it');
  assert.equal(w.candidates[0].closesOn, '2026-11-30', 'the candidate is still computed and shown'); assert.equal(w.state, 'possiblyOpen');
  assert.match(w.text, /search excerpt of an Amazon help page that has no date, and no quoted sentence confirms it/); assert.match(w.text, /not treated as settled/);
  assert.ok(w.candidates[0].sourceUrls.some((u) => u.includes('GL7U4JFSDXUTQAJ')));
  const past = R('fee-weight-dimensions', 'US', { fee_charged: '2026-09-01' }, '2026-12-01');
  assert.equal(past.state, 'possiblyExpired'); assert.equal(past.deadline, null);
  const noAsOf = R('fee-weight-dimensions', 'US', { fee_charged: '2026-09-01' }, null);
  assert.equal(noAsOf.state, 'undetermined'); assert.equal(noAsOf.deadline, null);
});

test('W10 UK customer return: 105 days against 18 months. Past 105 days is NOT expired while 18 months is open', () => {
  const w = R('customer-return', 'UK', { refund_or_replacement: '2026-01-01' }, '2026-09-01');
  assert.equal(w.status, 'conflict'); assert.equal(w.deadline, null);
  assert.equal(w.candidates[0].state, 'past'); assert.equal(w.candidates[1].state, 'open'); assert.equal(w.state, 'possiblyOpen');
});

test('W11 APRL: from 2026-12-10 no SAFE-T suggestion for UK, DE, FR, IT, ES; before that date no suggestion and a stated reason', () => {
  for (const m of ['UK', 'DE', 'FR', 'IT', 'ES']) {
    const on = safetSuggestion({ marketplace: m, returnDate: '2026-12-10' });
    assert.equal(on.suggest, false); assert.equal(on.reasonKey, 'aprl2026_12_10'); assert.equal(on.stringKey, 'banner'); assert.equal(on.exceptionKey, 'exceptionLine');
    const before = safetSuggestion({ marketplace: m, returnDate: '2026-12-09' });
    assert.equal(before.suggest, false); assert.equal(before.stringKey, 'beforeDate'); assert.ok(before.note);
    assert.equal(safetSuggestion({ marketplace: m }).stringKey, 'beforeDate', 'unknown date: no suggestion either');
    assert.equal(safetSuggestion({ marketplace: m, returnDate: '2027-01-02', aprl: false }).suggest, null, 'not a prepaid-label return: change does not apply');
  }
  assert.equal(safetSuggestion({ marketplace: 'Amazon.com', returnDate: '2026-12-20' }).suggest, null);
});

test('W12 marketplace names map to codes; unknown names are never guessed', () => {
  assert.equal(marketCode('Amazon.de'), 'DE'); assert.equal(marketCode(' amazon.co.uk '), 'UK'); assert.equal(marketCode('Amazon.com'), 'US');
  assert.equal(marketCode('Amazon.es (SYNTHETIC)'), 'ES'); assert.equal(marketCode('Amazon.ca'), 'CA'); assert.equal(marketCode('Amazon.xx'), null); assert.equal(marketCode(null), null);
});

test('W13 only rules whose finding IS a claim type map to one', () => {
  assert.deepEqual(Object.keys(CLAIM_TYPE_OF_RULE).sort(), ['D3', 'D5', 'D9']);
});
