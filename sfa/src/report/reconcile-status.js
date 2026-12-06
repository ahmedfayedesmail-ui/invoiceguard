// One status map for every settlement reconcile state this tool writes, and the only place a state is
// turned into a sentence. The states are written by src/ingest/settlement.js, src/ingest/stream-settlement.js
// and src/engine/derive/load.js (the split holds); they are read by report/blindspots.js,
// report/settlement-check.js, office/not-checked.js and office/month-close.js.
//
// Why one map: each of those four readers used to keep its own allowlist of the states it knew, and each
// had a false default for the ones it did not. A state nobody listed was described as a settlement that
// "could not be checked against a stated total" with "no readable summary row" - three false sentences
// about a file whose row exists and whose lines tied (red team B1: ok_after_duplicate_collapse), and on
// the settlement card an unknown state with a stated total fell through every branch into the ordinary
// comparison and could be reported as "does not add up" (red team B4). A state this map does not know
// now says so in words that assume nothing, and test/contracts/reconcile-status-map.test.js fails as soon
// as the engine writes a state the map has no entry for, so the next state cannot inherit a sentence.
//
// Entry fields:
//   silent      the "not checked" ledger and the blind spots say nothing about this state: the settlement
//               was compared with the total it states, or a person confirmed that the files are all of it.
//               Every other field is required on a state that is not silent (the contract test checks it).
//   severity    the blind spot's severity.
//   sentence    the "not checked" ledger's sentence for one file.
//   remedy      what would unlock the blind spot: the step a person can take.
//   blindWhat   the clause after "file 1: settlement 1 ..." in the blind spot.
//   blindWhy    the blind spot's "why": a string, or a function of { rec, sums, splitRec, confirmedRec }.
//   month       the clause month-close reads after "the month cannot be tied out from this settlement as
//               read: ...". No clause means month-close does not name the state.
//   card        the settlement card's reason for not comparing the lines with the stated total, or null
//               when the card goes on to compare them. Given the same context as blindWhy plus
//               whoConfirmed and dayOf, so the card's sentences about a person stay in one place.
import { clean } from './text.js';

// A number as a sentence prints it: the record's own figure, or "?" when it carries none. Never a guess.
const num = (v) => (Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? String(Number(v)) : '?');

export const RECONCILE_STATUS = Object.freeze({
  // Checked: the lines add up to the total the file states.
  ok: Object.freeze({ silent: true, card: () => null }),
  // Checked after one or more exact duplicate lines were removed, and the removal is reported as a data
  // quality note and a collapsed-row blind spot of its own. The settlement itself tied: nothing is missing.
  ok_after_duplicate_collapse: Object.freeze({ silent: true, card: () => null }),
  // A person confirmed the files are all of one settlement, so the set is complete by that person's word.
  // The ledger and the blind spots leave it out (the confirmation is named on the settlement card), while
  // month-close still names it: a month cannot be tied out from one part of a set, confirmed or not.
  split_confirmed: Object.freeze({
    silent: true,
    month: 'more than one file carries part of it, and a person confirmed that those files are all of it',
    card: ({ confirmedRec, whoConfirmed, dayOf }) => `The settlement is carried by more than one file (files ${confirmedRec?.splitAcrossFiles ?? 'more than one'}), and ${whoConfirmed(confirmedRec)} confirmed on ${dayOf(confirmedRec?.at)} that those files are all of it. The files' own lines add to the total they state, so this file was checked against it.`,
  }),
  // A part of a settlement that more than one file carries, with nothing in the files saying they are all
  // of it. Not a file with a missing summary row, and not a file that does not add up: a hold.
  split_unverified: Object.freeze({
    silent: false,
    severity: 'medium',
    sentence: 'A settlement in this file is carried by more than one file, and nothing in the files says they are all of it, so rows may be missing.',
    remedy: 'Bring the rest of the settlement, or confirm that these files are all of it.',
    blindWhat: 'is carried by more than one file, and nothing in the files says they are all of it',
    blindWhy: 'Another file carries part of this settlement. Until someone confirms that the files are all of it, missing rows cannot be ruled out.',
    month: 'more than one file carries part of it, and nothing in the files says they are all of it',
    card: ({ splitRec }) => `The settlement is carried by more than one file (files ${splitRec?.splitAcrossFiles ?? 'more than one'}), so this file was not checked against a settlement total. Nothing in the files says they are all of it, so the settlement is held as unverified, not called wrong.`,
  }),
  // The file states a total and its own lines do not add up to it.
  mismatch: Object.freeze({
    silent: false,
    severity: 'high',
    sentence: 'A settlement in this file does not add up to its own stated total, so rows may be missing or unreadable.',
    remedy: 'Download the settlement report again with its summary row.',
    blindWhat: 'does not add up to its own stated total',
    blindWhy: ({ rec }) => `Rows add to ${num(rec?.actual)} but the file states ${num(rec?.expected)}, so rows may be missing.`,
    month: 'its lines do not add up to the total it states',
    card: ({ rec }) => (rec?.diff === undefined ? `The total could not be compared: ${clean(String(rec?.reason ?? 'the file states it in a way that cannot be compared'), 200)}.` : null),
  }),
  // The file has rows for this settlement and no summary row for it.
  no_summary: Object.freeze({
    silent: false,
    severity: 'medium',
    sentence: 'A settlement in this file could not be checked against a stated total, so rows may be missing.',
    remedy: 'Download the settlement report again with its summary row.',
    blindWhat: 'could not be checked against a stated total',
    blindWhy: 'There is no readable summary row, so missing rows cannot be ruled out.',
    month: 'it states no readable total',
    card: () => 'The file has no total for this settlement.',
  }),
  // The summary row is there and its total cell could not be read as a number.
  unreadable_total: Object.freeze({
    silent: false,
    severity: 'medium',
    sentence: 'A settlement in this file could not be checked against a stated total, so rows may be missing.',
    remedy: 'Download the settlement report again with its summary row.',
    blindWhat: 'could not be checked against a stated total',
    blindWhy: 'There is no readable summary row, so missing rows cannot be ruled out.',
    month: 'the total it states could not be read as a number',
    card: ({ sums }) => ((Array.isArray(sums) ? sums : []).some((x) => String(x?.totalRaw ?? '').trim() === '') ? 'The file has no total for this settlement.' : 'The total this file states could not be read as a number.'),
  }),
});

/**
 * The entry for one reconcile state. A state the map does not know is answered, not inherited: every
 * surface says the record's state is not one this build knows, and none of them claims anything about a
 * stated total, a summary row or a figure that does not add up. A test fails when the engine writes a
 * state that has no entry here, so this answer is a safety net, not a place for a new state to live.
 */
export const UNKNOWN_RECONCILE_STATUS = Object.freeze({
  silent: false,
  unknown: true,
  severity: 'medium',
  sentence: 'A settlement in this file is in a state this tool does not know, so it was not checked.',
  remedy: 'Send this report to the tool\'s maintainer: nothing was assumed about this settlement.',
  blindWhat: 'is in a state this tool does not know, so it was not checked',
  blindWhy: 'The record carries a state this tool does not know, so nothing was assumed about its total.',
  month: 'the tool does not know the state its record carries',
  card: () => 'The settlement record carries a state this page does not know, so nothing was compared.',
});

export const RECONCILE_STATUSES = Object.freeze(Object.keys(RECONCILE_STATUS));

/** The entry for a status value, or the stated unknown entry. Never null, never a sentence borrowed from another state. */
export function reconcileStatusOf(status) {
  return typeof status === 'string' && Object.prototype.hasOwnProperty.call(RECONCILE_STATUS, status) ? RECONCILE_STATUS[status] : UNKNOWN_RECONCILE_STATUS;
}
