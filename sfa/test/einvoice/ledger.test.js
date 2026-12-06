// The tracking ledger with two identities kept apart: an ATTEMPT is a file, named by the hash of its bytes, and an INVOICE is the
// number the file states. A refusal is recorded against the attempt and never consumes the number, so a corrected file with the same
// number still reaches tracked. Two files that claim one number are both recorded and the number is flagged, never blocked or merged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { append, stateOf, historyOf, standingOf, attemptsOf, acceptedAttemptsOf } from '../../src/einvoice/ledger.js';

const AT = '2026-12-05T10:00:00.000Z';
const BY = { accountId: 'u-owner', displayName: 'owner' };
const step = (list, attemptId, to, invoiceId = 'A-2026-0001', extra = {}) => {
  const r = append(list, { invoiceId, attemptId, to, by: BY, at: AT, ...extra });
  assert.equal(r.ok, true, `the ledger refused ${to} for ${attemptId}: ${r.message}`);
  return r.entries;
};

test('ES-7 a refused attempt does not consume the invoice number: the corrected file still reaches tracked', () => {
  let l = [];
  l = step(l, 'file:bad', 'received');
  l = step(l, 'file:bad', 'refused', 'A-2026-0001', { reason: 'The invoice says 120.00 for the invoice total, but its own parts come to 121.00.', code: 'ARITHMETIC_MISMATCH' });
  assert.equal(stateOf(l, 'file:bad'), 'refused', 'the refused attempt is not refused');
  // A refused attempt is where that attempt ends: it cannot go on to validated.
  assert.equal(append(l, { invoiceId: 'A-2026-0001', attemptId: 'file:bad', to: 'validated', by: BY, at: AT }).ok, false);
  // The same number, a different file: received, validated, tracked.
  l = step(l, 'file:good', 'received');
  l = step(l, 'file:good', 'validated');
  l = step(l, 'file:good', 'tracked');
  assert.equal(stateOf(l, 'file:good'), 'tracked');
  assert.equal(standingOf(l, 'A-2026-0001'), 'tracked', 'the invoice number did not recover after a refusal');
  assert.equal(historyOf(l, 'A-2026-0001').length, 5, 'the refusal is not kept beside the success');
  assert.deepEqual(attemptsOf(l, 'A-2026-0001').map((a) => a.state), ['refused', 'tracked']);
  assert.deepEqual(acceptedAttemptsOf(l, 'A-2026-0001'), ['file:good']);
  // The invoice's standing is what a file for it has reached, not the last thing that happened to any file: a later refusal on a
  // third file leaves the tracked file tracked, and the refusal is still in the steps.
  l = step(l, 'file:third', 'received');
  l = step(l, 'file:third', 'refused', 'A-2026-0001', { reason: 'MISSING_TAX_ID', code: 'MISSING_TAX_ID' });
  assert.equal(standingOf(l, 'A-2026-0001'), 'tracked');
  assert.equal(historyOf(l, 'A-2026-0001').length, 7);
});

test('ES-8 the same number in two files with different contents is recorded and flagged, never blocked or merged', () => {
  let l = [];
  for (const attempt of ['file:one', 'file:two']) { l = step(l, attempt, 'received'); l = step(l, attempt, 'validated'); l = step(l, attempt, 'tracked'); }
  assert.equal(standingOf(l, 'A-2026-0001'), 'tracked');
  assert.equal(historyOf(l, 'A-2026-0001').length, 6, 'the second file for one number was not recorded');
  assert.deepEqual(acceptedAttemptsOf(l, 'A-2026-0001'), ['file:one', 'file:two'], 'two accepted files for one number are not both visible');
  // One accepted file is not a duplicate, however many refused attempts surround it.
  let m = [];
  m = step(m, 'file:only', 'received'); m = step(m, 'file:only', 'validated'); m = step(m, 'file:only', 'tracked');
  m = step(m, 'file:other', 'received'); m = step(m, 'file:other', 'refused', 'A-2026-0001', { reason: 'ARITHMETIC_MISMATCH', code: 'ARITHMETIC_MISMATCH' });
  assert.deepEqual(acceptedAttemptsOf(m, 'A-2026-0001'), ['file:only']);
});

test('ES-9 a file that states no number has no invoice identity and is listed by its bytes', () => {
  let l = [];
  const r = append(l, { invoiceId: null, attemptId: 'file:9a758b49', to: 'received', by: BY, at: AT });
  assert.equal(r.ok, true, r.message);
  l = r.entries;
  l = step(l, 'file:9a758b49', 'refused', null, { reason: 'MISSING_TAX_ID', code: 'MISSING_TAX_ID' });
  assert.equal(stateOf(l, 'file:9a758b49'), 'refused');
  assert.equal(standingOf(l, 'file:9a758b49'), null, 'a file with no number was given an invoice standing');
  assert.equal(l[0].invoiceId, null);
  // An entry has to name the file it is about.
  assert.equal(append([], { invoiceId: 'A-1', attemptId: '', to: 'received', by: BY, at: AT }).ok, true, 'an entry with no attempt named should fall back to the invoice number');
  assert.equal(append([], { invoiceId: null, attemptId: '', to: 'received', by: BY, at: AT }).code, 'NO_ATTEMPT_ID');
});
