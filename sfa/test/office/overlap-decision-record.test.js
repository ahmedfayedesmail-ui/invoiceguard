// The overlap decision is the act that lets a person lift a hold. It is recorded like a confirmation: named, timed, reasoned, withdrawable, and
// carrying the evidence the person saw. These guards cover the record itself; the page and the pack are covered by the server probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { append, stateOf, REASON_CAP } from '../../src/office/overlap-decisions.js';

const by = { accountId: 'acct-1', displayName: 'Reviewer One' };
const at = '2026-12-05T00:00:00.000Z';
const evidence = { key: 'order id, amount and day', shared: 20, of: 20, differing: [{ label: 'SKU', rows: 20 }], settlementIds: [['9001'], ['9001']] };
const base = { files: [0, 1], evidence, reason: 'same download session', by, at };

test('OVD-1 a decision needs a pair, a choice, an identity, a time, a reason and the evidence', () => {
  assert.equal(append([], { ...base, choice: 'one_settlement' }).ok, true);
  assert.equal(append([], { ...base, choice: 'one_settlement', files: [0] }).code, 'NO_PAIR');
  assert.equal(append([], { ...base, choice: 'maybe' }).code, 'UNKNOWN_CHOICE');
  assert.equal(append([], { ...base, choice: 'one_settlement', by: {} }).code, 'NO_IDENTITY');
  assert.equal(append([], { ...base, choice: 'one_settlement', at: 'not a time' }).code, 'NO_TIME');
  assert.equal(append([], { ...base, choice: 'one_settlement', reason: '   ' }).code, 'NO_REASON');
  assert.equal(append([], { ...base, choice: 'one_settlement', evidence: null }).code, 'NO_EVIDENCE');
});

test('OVD-2 different files must name the file that is kept', () => {
  assert.equal(append([], { ...base, choice: 'different_files' }).code, 'NO_FILE_KEPT');
  assert.equal(append([], { ...base, choice: 'different_files', keep: 7 }).code, 'NO_FILE_KEPT');
  const ok = append([], { ...base, choice: 'different_files', keep: 1 });
  assert.equal(ok.ok, true);
  assert.equal(ok.list.at(-1).keep, 1);
});

test('OVD-3 the evidence is kept with the act, and a reason over the bound is refused, not cut', () => {
  // Owner ruling: the record refuses anything over the bound rather than truncating it. A shortened reason is a different statement in a money record.
  const over = append([], { ...base, choice: 'one_settlement', reason: 'x'.repeat(2000) });
  assert.equal(over.ok, false);
  assert.equal(over.code, 'REASON_TOO_LONG');
  const atCap = append([], { ...base, choice: 'one_settlement', reason: 'y'.repeat(REASON_CAP) });
  assert.equal(atCap.ok, true);
  const e = atCap.list.at(-1);
  assert.equal(e.reason.length, REASON_CAP);
  assert.deepEqual(e.evidence.differing, [{ label: 'SKU', rows: 20 }]);
  assert.equal(e.evidence.key, 'order id, amount and day');
});

test('OVD-5 every supplied field is bounded at the record layer, and a file index that cannot exist is refused', () => {
  assert.equal(append([], { ...base, choice: 'one_settlement', files: [-1, 2] }).code, 'BAD_PAIR');
  assert.equal(append([], { ...base, choice: 'one_settlement', files: [0, 9999] }).code, 'BAD_PAIR');
  assert.equal(append([], { ...base, choice: 'one_settlement', by: { accountId: 'a'.repeat(200000), displayName: 'd' } }).code, 'IDENTITY_TOO_LONG');
  assert.equal(append([], { ...base, choice: 'one_settlement', by: { accountId: 'a', displayName: 'd'.repeat(200000) } }).code, 'IDENTITY_TOO_LONG');
  assert.equal(append([], { ...base, choice: 'one_settlement', evidence: { ...evidence, key: 'k'.repeat(200000) } }).code, 'EVIDENCE_TOO_LONG');
  assert.equal(append([], { ...base, choice: 'one_settlement', evidence: { ...evidence, differing: [{ label: 'L'.repeat(100000), rows: 1 }] } }).code, 'EVIDENCE_TOO_LONG');
  assert.equal(append([], { ...base, choice: 'one_settlement', evidence: { ...evidence, settlementIds: Array.from({ length: 100000 }, (_, i) => [String(i)]) } }).code, 'EVIDENCE_TOO_LONG');
});

test('OVD-4 a second decision waits until the first is withdrawn, and the withdrawal restores the hold', () => {
  const first = append([], { ...base, choice: 'one_settlement' });
  assert.equal(append(first.list, { ...base, choice: 'one_settlement' }).code, 'ALREADY_DECIDED');
  assert.equal(stateOf(first.list, [0, 1])?.choice, 'one_settlement');
  assert.equal(stateOf(first.list, [1, 0])?.choice, 'one_settlement', 'the pair reads the same in either order');
  const w = append(first.list, { ...base, choice: 'withdraw', reason: 'wrong pair' });
  assert.equal(w.ok, true);
  assert.equal(stateOf(w.list, [0, 1]), null, 'the pair is held again');
  assert.equal(append(w.list, { ...base, choice: 'withdraw' }).code, 'NOTHING_TO_WITHDRAW');
});
