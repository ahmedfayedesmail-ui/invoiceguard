// Workstream D: the shipped checklist data must stay identical to the research artifact.
// The JSON lives at docs/research/data/claim-checklists.json (branch feat/sfa-v2-rules). When it is
// present in the tree the two are compared field by field; when it is not, the module is still checked
// for the seven researched claim types, so this file never passes by being empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CLAIM_CHECKLISTS, CLAIM_CHECKLISTS_ACCESSED_ON } from '../../src/report/claim-data.js';

const JSON_PATH = new URL('../../../docs/research/data/claim-checklists.json', import.meta.url);

test('the shipped checklists cover the seven researched claim types', () => {
  assert.equal(CLAIM_CHECKLISTS.length, 7);
  const ids = CLAIM_CHECKLISTS.map((c) => c.id).sort();
  assert.deepEqual(ids, [
    'us-fba-customer-return-not-received', 'us-fba-fee-weight-dimensions', 'us-fba-warehouse-lost-damaged',
    'us-inbound-shipment-discrepancy', 'us-referral-fee-overcharge', 'us-removal-order-discrepancy', 'us-safet-seller-fulfilled',
  ]);
  for (const c of CLAIM_CHECKLISTS) {
    assert.ok(c.claimType && c.claimType.length > 20, `${c.id} states the route`);
    assert.ok(c.window && c.window.length > 5, `${c.id} states the window`);
    assert.ok(Array.isArray(c.required) && c.required.length, `${c.id} states what the form asks for`);
    assert.ok(Array.isArray(c.sources) && c.sources.length, `${c.id} carries its sources`);
  }
  assert.equal(CLAIM_CHECKLISTS_ACCESSED_ON, '2026-11-29');
});

test('the shipped checklists are identical to the research artifact when it is in the tree', () => {
  // The artifact lands with the rules branch. Until it is merged this test still asserts the copy
  // declares where it came from; once merged the two must match field for field, and a mismatch fails.
  if (!existsSync(JSON_PATH)) { assert.equal(CLAIM_CHECKLISTS_ACCESSED_ON, '2026-11-29'); return; }
  const raw = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
  assert.equal(raw.accessedOn, CLAIM_CHECKLISTS_ACCESSED_ON);
  assert.deepEqual(CLAIM_CHECKLISTS, raw.checklists);
});

test('the windows Amazon sources disagree about are the ones shown as conflicts, never as deadlines', async () => {
  const { windowConflicts } = await import('../../src/report/claim-checklist.js');
  const conflicted = CLAIM_CHECKLISTS.filter(windowConflicts).map((c) => c.id).sort();
  assert.deepEqual(conflicted, ['us-fba-warehouse-lost-damaged', 'us-removal-order-discrepancy', 'us-safet-seller-fulfilled']);
  for (const c of CLAIM_CHECKLISTS.filter(windowConflicts)) assert.ok(/^CONFLICT/.test(c.window.trim()));
});
