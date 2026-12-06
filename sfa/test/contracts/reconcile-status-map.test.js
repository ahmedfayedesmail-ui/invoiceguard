// Red team B4 (53b7278). Four readers each kept their own list of reconcile statuses and each had a false default for the
// statuses it did not know: office/not-checked.js:80 and report/blindspots.js:92-99 described an unknown status as a
// settlement that "could not be checked against a stated total" with "no readable summary row", office/month-close.js:85 as
// "it could not be checked against a stated total", and report/settlement-check.js:240-243 let an unknown status with a
// stated total fall through every branch into the ordinary comparison, where it could be reported as "does not add up".
// The fix is one map (report/reconcile-status.js) that every reader consumes. This test is the loud failure that map was
// missing: it fails when the engine writes a status the map has no entry for, and it fails when a reader invents a sentence
// about a missing total for a status nobody has taught it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECONCILE_STATUS, RECONCILE_STATUSES, reconcileStatusOf } from '../../src/report/reconcile-status.js';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { notCheckedLedger } from '../../src/office/not-checked.js';
import { monthCloseReadiness } from '../../src/office/month-close.js';
import { tieHoldReason } from '../../src/report/settlement-check.js';

// The files that write a reconcile status. load.js also writes other kinds of state (a hold, a confirmation, a void), which
// are not reconcile statuses and are named here so the scan does not read them as one.
const PRODUCERS = ['../../src/ingest/settlement.js', '../../src/ingest/stream-settlement.js', '../../src/engine/derive/load.js'];
const NOT_A_RECONCILE_STATUS = new Set(['held', 'confirmed', 'voided', 'refused', 'none', 'unknown']);
const writtenStatuses = () => {
  const out = new Set();
  for (const p of PRODUCERS) {
    const src = readFileSync(new URL(p, import.meta.url), 'utf8');
    for (const m of src.matchAll(/status: '([a-z_]+)'/g)) if (!NOT_A_RECONCILE_STATUS.has(m[1])) out.add(m[1]);
  }
  return out;
};
// The sentences this family exists to stop being told to a file that was checked: a missing total, a missing summary row,
// a re-download of a row that is already there, or a figure that does not add up.
const FALSE_ABOUT_A_MISSING_TOTAL = /could not be checked against a stated total|no readable summary row|download the settlement report again with its summary row|does not add up|no total for this settlement/i;

test('B4 every reconcile status the engine writes has one entry in the status map, and no other status does', () => {
  const written = writtenStatuses();
  assert.ok(written.has('ok_after_duplicate_collapse') && written.has('split_unverified') && written.has('split_confirmed'), 'the scan found the statuses it is meant to scan');
  assert.deepEqual([...written].sort(), [...RECONCILE_STATUSES].sort(), 'the map and the producers name the same statuses: a new status needs its own entry, not a default');
});

test('B4 every status that is not silent carries the sentence, the remedy and the clauses each reader reads', () => {
  for (const [status, entry] of Object.entries(RECONCILE_STATUS)) {
    assert.equal(typeof entry.silent, 'boolean', `${status} states whether it is silent`);
    assert.equal(typeof entry.card, 'function', `${status} states what the settlement card does with it`);
    if (entry.silent) continue;
    assert.equal(typeof entry.sentence, 'string', `${status} has its own ledger sentence`);
    assert.equal(typeof entry.remedy, 'string', `${status} has its own remedy`);
    assert.equal(typeof entry.blindWhat, 'string', `${status} has its own blind-spot clause`);
    assert.ok(typeof entry.blindWhy === 'string' || typeof entry.blindWhy === 'function', `${status} has its own blind-spot why`);
    assert.equal(typeof entry.month, 'string', `${status} has its own month-close clause`);
    assert.ok(['high', 'medium', 'low'].includes(entry.severity), `${status} has a severity`);
  }
});

// A status no producer writes yet, with a stated total beside it: the shape that used to reach the card's comparison.
const FUTURE = 'set_confirmed_by_both_accounts';
const fakeReport = { ok: true, reliable: true, completenessChecked: true, health: { files: [{ file: 0, reconcile: [{ settlementId: '9001', status: FUTURE, expected: 85, actual: 85 }] }] } };

test('B4 a status the map does not know is answered by every reader in words that assume nothing, never with a missing-total sentence', () => {
  // The map itself: the unknown entry exists, is not silent, and claims nothing about a total.
  const unknown = reconcileStatusOf(FUTURE);
  assert.equal(unknown.silent, false, 'an unknown status is not silently dropped');
  assert.equal(unknown.unknown, true);
  assert.doesNotMatch(`${unknown.sentence} ${unknown.remedy} ${unknown.blindWhat} ${unknown.blindWhy} ${unknown.month} ${unknown.card({ rec: { status: FUTURE } })}`, FALSE_ABOUT_A_MISSING_TOTAL);

  // blindspots.js: the file is named, and nothing is claimed about a summary row or a re-download of one.
  const spots = blindSpotsOf(fakeReport);
  const reconcileSpots = spots.filter((s) => s.code === 'FILE_RECONCILE');
  assert.equal(reconcileSpots.length, 1, 'the unknown status is still named, not dropped');
  assert.doesNotMatch(`${reconcileSpots[0].what} ${reconcileSpots[0].why} ${reconcileSpots[0].whatWouldUnlockIt}`, FALSE_ABOUT_A_MISSING_TOTAL);

  // office/not-checked.js: same record, same story, and not the no_summary sentence.
  const fileEntries = notCheckedLedger(fakeReport, null).entries.filter((e) => e.scope === 'file');
  assert.equal(fileEntries.length, 1);
  assert.doesNotMatch(fileEntries[0].reason, FALSE_ABOUT_A_MISSING_TOTAL);

  // office/month-close.js: named as a state the tool does not know, not as a settlement that could not be checked.
  const issues = monthCloseReadiness({ settlements: [{ id: '9001', startDay: '2026-10-01', endDay: '2026-11-01', marketplace: 'Amazon.es', reconcile: FUTURE }] }).issues.filter((i) => i.type === 'reconcile');
  assert.equal(issues.length, 1);
  assert.doesNotMatch(issues[0].reason, FALSE_ABOUT_A_MISSING_TOTAL);

  // report/settlement-check.js: the card does not fall through to the comparison, so it can never say the file does not add up.
  const cardReason = tieHoldReason({ status: FUTURE, expected: 85, actual: 85, diff: 0 });
  assert.equal(typeof cardReason, 'string', 'an unknown status never reaches the ordinary tie comparison');
  assert.doesNotMatch(cardReason, FALSE_ABOUT_A_MISSING_TOTAL);
});

test('B4 the settlement card compares the lines only for the statuses that mean the total was compared', () => {
  const whoConfirmed = () => 'a person';
  const dayOf = () => '01/01/2026';
  const ctx = { sums: [{ totalRaw: '85.00' }], whoConfirmed, dayOf };
  // Compared: the lines are held against the stated total.
  assert.equal(tieHoldReason({ status: 'ok', expected: 85, actual: 85, diff: 0 }, ctx), null);
  assert.equal(tieHoldReason({ status: 'ok_after_duplicate_collapse', expected: 85, actual: 85, diff: 0 }, ctx), null);
  assert.equal(tieHoldReason({ status: 'mismatch', expected: 85, actual: 80, diff: -5 }, ctx), null);
  // Not compared: each states why, in its own words.
  assert.match(tieHoldReason({ status: 'mismatch', expected: 85 }, ctx), /^The total could not be compared: /);
  assert.equal(tieHoldReason({ status: 'no_summary' }, ctx), 'The file has no total for this settlement.');
  assert.equal(tieHoldReason({ status: 'unreadable_total' }, ctx), 'The total this file states could not be read as a number.');
  assert.equal(tieHoldReason({ status: 'unreadable_total' }, { sums: [{ totalRaw: '' }] }), 'The file has no total for this settlement.');
  assert.match(tieHoldReason({ status: 'split_unverified' }, { splitRec: { splitAcrossFiles: '1 and 2' } }), /not checked against a settlement total/);
  assert.match(tieHoldReason({ status: 'split_confirmed' }, { confirmedRec: { splitAcrossFiles: '1 and 2', at: '2026-01-01T00:00:00Z' }, whoConfirmed, dayOf }), /confirmed on 01\/01\/2026/);
});
