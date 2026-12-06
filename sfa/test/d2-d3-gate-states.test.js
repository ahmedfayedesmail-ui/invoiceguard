// Behaviour guard for X03 and X06. A D3 dimension mismatch carries no money and is a finding to review, not a listing.
// A D2 account-wide schedule change is a listing, and the seller must read the listing reason, not a zero-amount reason.
// SYNTHETIC fixtures from the g-quality harness. Mutations X03 and X06 flip the rule's proposal; the gate then reports a
// different state or a different reason code for the same finding, which is what these assertions name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runAudit } from '../src/engine.js';

const FX = new URL('./g-quality/harness/fixtures/', import.meta.url);
const run = (name) => {
  const dir = new URL(name + '/', FX); const rd = (f) => readFileSync(new URL(f, dir), 'utf8');
  const inp = JSON.parse(rd('input.json'));
  const settlements = readdirSync(dir).filter((f) => /^settlement-/.test(f)).sort().map(rd);
  return runAudit({ settlements, feePreview: rd('feepreview.txt'), declared: inp.declared });
};
test('D3 dimension mismatch is needs_review with the review reason, not a listing and never claimable', () => {
  const f = run('s06-dimensions-remeasured').findings.find((x) => x.rule === 'D3');
  assert.ok(f, 'the fixture must produce a D3 finding, or this test is vacuous');
  assert.equal(f.claimState, 'needs_review');
  assert.equal(f.claimable, false);
  assert.deepEqual(f.reasons.map((r) => r.code), ['NEEDS_REVIEW']);
});
test('D2 account-wide fee change is a listing with the listing reason, not a zero-amount reason', () => {
  const f = run('s05-global-fee-schedule-change').findings.find((x) => x.rule === 'D2');
  assert.ok(f, 'the fixture must produce a D2 finding, or this test is vacuous');
  assert.equal(f.claimState, 'listing_only');
  assert.equal(f.claimable, false);
  assert.deepEqual(f.reasons.map((r) => r.code), ['LISTING_ONLY']);
  assert.match(f.reasons[0].text, /Amazon announcements/);
});
