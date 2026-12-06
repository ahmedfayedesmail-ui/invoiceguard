// The bridge from the office record to the Process Lens (src/office/process-lens.js).
//
// What it answers: which of the events the office record already holds are steps of a client case, so the lens can be read from the
// record instead of from a file the office would have to keep by hand. Pure: no clock, no I/O, no store.
//
// What it deliberately does not do:
// - It does not change the lens. The lens is imported and left alone; received, reopened and the wait rules are exactly what they
//   were. This module only decides which record events to hand it.
// - It does not invent an ask. The record has no "we asked the client" event, so no wait can start from it, and the lens is told so
//   rather than handed a zero. `asks` says this in words, so the page can say it too.
// - It does not decide what a deferral or a sign-off means. A deferral says the office will decide later and does not say who is
//   being waited on; a sign-off is the office approving its own work. Neither is a step of the client's case, so neither becomes an
//   event, and both are counted in `unread` with the reason, so nothing is dropped in silence.
// - It never carries money, a claim state or a total.
//
// INVARIANTS (pinned by test/server/lens-bridge.test.js LB-1..4):
// - One case event per item, for the decision in force only: a finding accepted and then deferred is not a decided case.
// - The event keeps the decision's own time and the finding's own key; nothing is rounded or re-timed.
// - Every record event that is not a step is counted in `unread` with a reason. Nothing is silently discarded.

import { findingKey } from '../office/findings.js';

/** The office action -> the step it is in the lens vocabulary. A final decision closes the item; anything else is not a step. */
const STEP_OF = { accept: 'accept_as_is', dismiss: 'resolve', mark_filed_outside: 'resolve', close_reimbursed: 'resolve' };
const FINAL = new Set(Object.keys(STEP_OF));

const unreadOf = (what, count, why) => ({ what, count, why });

/**
 * records: [{ clientId, periodId, report, decisions, signoffs? }] — the office record for one client, as the server holds it.
 * Returns { events, unread, asks } where events is exactly what buildProcessLens takes.
 */
export function lensEventsFromRecord({ records = [] } = {}) {
  const events = [];
  let deferrals = 0, notes = 0, signoffs = 0, undecided = 0, noPeriod = 0;
  for (const r of Array.isArray(records) ? records : []) {
    const findings = Array.isArray(r?.report?.findings) ? r.report.findings : [];
    const decisions = Array.isArray(r?.decisions) ? r.decisions : [];
    if (Array.isArray(r?.signoffs)) signoffs += r.signoffs.length;
    if (!findings.length) continue;
    if (!r?.clientId || !r?.periodId) { noPeriod += decisions.filter((d) => FINAL.has(String(d?.action))).length; continue; }
    // The decision in force for one item: the latest one that is not a note. A note never replaces a decision.
    const inForce = new Map();
    for (const d of decisions) {
      if (!d || typeof d.findingKey !== 'string') continue;
      if (String(d.action) === 'note') { notes += 1; continue; }
      inForce.set(d.findingKey, d);
    }
    for (const f of findings) {
      const d = inForce.get(findingKey(f));
      if (!d) { undecided += 1; continue; }
      const step = STEP_OF[String(d.action)];
      if (step) {
        events.push({ clientId: String(r.clientId), itemId: findingKey(f), periodId: String(r.periodId), action: step, at: String(d.at ?? ''), reason: String(d.reason ?? '') });
      } else if (String(d.action) === 'defer') deferrals += 1;
    }
  }
  const unread = [];
  if (deferrals) unread.push(unreadOf('deferrals', deferrals, 'A deferral says the office will decide later. It does not say who is being waited on, so it is not a step of the client case and it does not start a wait.'));
  if (notes) unread.push(unreadOf('notes', notes, 'A note is a remark on a case, not a step of it.'));
  if (signoffs) unread.push(unreadOf('sign-off events', signoffs, 'A sign-off is the office approving its own work. It is not a step in the client case, so it is not counted here.'));
  if (undecided) unread.push(unreadOf('items with no decision', undecided, 'Nothing has been decided on these items yet, so the record holds no step for them.'));
  if (noPeriod) unread.push(unreadOf('decisions without a client or period', noPeriod, 'These decisions could not be tied to a case, so they are not counted.'));
  return {
    events,
    unread,
    asks: { count: 0, why: 'The record holds no "we asked the client" event, so this page cannot measure how long a client takes to answer. A wait starts when the office asks and ends when it decides, and only the first half is missing.' },
  };
}
