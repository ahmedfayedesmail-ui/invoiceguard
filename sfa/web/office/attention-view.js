// Pure view model for the Attention Inbox screen. No DOM, no I/O, no clock (asOf is passed in). It reads the inbox and returns display strings.
// Every amount is the item's own, with its own currency; proven and needs-review are shown apart; an estimate carries a * and is never added.
import { buildInbox } from '../../src/office/attention-inbox.js';
import { moneyText, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { clean } from '../../src/report/text.js';

export const EVIDENCE_LABEL = { confirmed: 'Checked against the rows in your file', needs_review: 'Needs a person\'s decision', not_checked: 'Could not be checked', estimate: 'Estimate (needs a table you loaded)' };
export const CONFIDENCE_LABEL = { high: 'Confidence: high', medium: 'Confidence: medium', low: 'Confidence: low', unknown: 'Confidence: not given' };
export const STATE_LABEL = { new: 'New', asked_client: 'Asked client', resolved: 'Resolved', accepted_as_is: 'Accepted as is' };
export const ACTIONS = { ask_client: 'Ask client', resolve: 'Mark resolved', accept_as_is: 'Accept as is', note: 'Add note', reopen: 'Reopen' };
export const ACTION_HELP = {
  ask_client: 'You asked the client about this. The item moves to Waiting on client. The date is one you type.',
  resolve: 'This was dealt with outside this page. The reason is kept. This page cannot check it.',
  accept_as_is: 'You looked at it and are leaving it as it is. The reason is kept, and the item comes back if the same issue shows up in a later period or the evidence changes.',
  note: 'A note only. The item stays where it is.',
  reopen: 'Put this back in the list for you, with a reason.',
};
export const SORT_LINE = 'Sorted by kind of evidence first, then the confidence listed on each item. Not by amount.';
export const STATE_WHERE = 'Your triage states (asked client, resolved, accepted as is) and notes are kept in the status file you save from this page. They are not in the workspace.';
export const NOTES = {
  estimate: 'Estimates need a table you loaded. They are never added to any figure and never ranked above something that is arithmetic on rows.',
  state: 'Your own record for this browser session. Save the status file to keep it.',
};
export const periodOf = (i) => clean(i.periodLabel ?? i.periodId, 40);
const clientName = (i) => clean(i.clientLabel ? `${i.clientId} ${i.clientLabel}` : i.clientId, 80);

export function amountText(i) {
  const a = i.amount; if (!a) return 'No amount';
  if (a.unsafe || a.minor === null) return UNSAFE_TOTAL_TEXT;
  return moneyText(a.minor, a.currency) + (i.evidence === 'estimate' ? '*' : '');
}
function reopenedText(c) {
  if (!c.reopened) return null; const p = c.reopened.previous; const day = p.at.slice(0, 10);
  const what = `${STATE_LABEL[p.state]} on ${day}: "${clean(p.reason, 200)}"`;
  return c.reopened.why === 'new_period' ? `Came back in a later period. Earlier (${clean(p.periodId, 40)}): ${what}` : `Came back because the evidence changed. Earlier: ${what}`;
}
export function rowOf(r) {
  const i = r.item, c = r.case;
  return { key: r.key, clientId: i.clientId, periodId: i.periodId, itemId: i.itemId, title: clean(i.title, 300), evidence: i.evidence, evidenceLabel: EVIDENCE_LABEL[i.evidence], confidence: i.confidence, confidenceLabel: CONFIDENCE_LABEL[i.confidence],
    client: clientName(i), period: periodOf(i), amountText: amountText(i), hasAmount: !!i.amount, rowsText: `${i.rowsTotal} ${i.rowsTotal === 1 ? 'row' : 'rows'}`, nextStep: clean(r.nextStep, 300),
    state: c.state, stateLabel: STATE_LABEL[c.state], reopenedText: reopenedText(c), ageText: r.age.text, followUpText: r.age.followUpOn ? `Follow-up date you set: ${r.age.followUpOn}` : null,
    decisionText: c.decision ? `${STATE_LABEL[c.state]} by ${clean(c.decision.by, 80)}: ${clean(c.decision.reason, 300)}` : null, notes: c.notes.map((n) => ({ by: clean(n.by, 80), at: n.at.slice(0, 10), text: clean(n.note, 400) })),
    sourcesText: i.sources ? `${i.sources.length} ${i.sources.length === 1 ? 'settlement' : 'settlements'}` : null, checkedOnText: i.checkedOn ? `Check run on ${i.checkedOn}` : null };
}

/** world = { items, events, coverage, rejected?, asOf? }; filters = { clientId?, evidence? } */
export function attentionView(world, filters = {}) {
  const inbox = buildInbox(world);
  const keep = (r) => (!filters.clientId || r.item.clientId === filters.clientId) && (!filters.evidence || r.item.evidence === filters.evidence);
  const n = inbox.counts.needsYou;
  const money = (b, cur, star) => (b && (b.count || isUnsafeBucket(b)) ? (isUnsafeBucket(b) ? UNSAFE_TOTAL_TEXT : moneyText(b.minor, cur) + (star ? '*' : '')) + ` (${b.count} ${b.count === 1 ? 'item' : 'items'} with an amount)` : null);
  const currencyLines = Object.keys(inbox.totalsByCurrency).sort().map((cur) => { const t = inbox.totalsByCurrency[cur];
    return { currency: cur, confirmed: money(t.confirmed, cur), needsReview: money(t.needsReview, cur), estimate: money(t.estimate, cur, true) }; });
  const head = inbox.nothingNeedsYou ? inbox.nothingText : inbox.notCheckedYet ? 'Nothing has been checked yet.' : 'Items that need a person';
  const clients = [...new Map(world.items.map((i) => [i.clientId, clientName(i)])).entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    headline: head, nothingNeedsYou: inbox.nothingNeedsYou, notCheckedYet: inbox.notCheckedYet,
    splitText: `Confirmed ${n.confirmed} · Needs review ${n.needsReview}`, otherCountsText: `Could not be checked ${n.notChecked} · Rough estimates ${n.estimate}, not added to any amount`,
    currencyLines, coverageText: inbox.coverageText, sortKey: inbox.sortKey, clients,
    needs: inbox.needsYou.filter(keep).map(rowOf), waiting: inbox.waiting.filter(keep).map(rowOf), closed: inbox.closed.filter(keep).map(rowOf),
    waitingText: `${inbox.counts.waiting} waiting on a client`, closedText: `${inbox.counts.closed.resolved} resolved, ${inbox.counts.closed.acceptedAsIs} accepted as is`,
    checkedClean: inbox.checkedClean.map((c) => ({ key: c.clientId + '|' + c.periodId, text: `${clean(c.clientLabel ? c.clientId + ' ' + c.clientLabel : c.clientId, 80)}, ${clean(c.periodLabel ?? c.periodId, 40)}: ${c.nothingFound} of ${c.settlementsChecked} ${c.settlementsChecked === 1 ? 'settlement' : 'settlements'} with nothing found.` })),
    rejectedText: (world.rejected?.length ?? 0) ? `${world.rejected.length} ${world.rejected.length === 1 ? 'item' : 'items'} could not be read and ${world.rejected.length === 1 ? 'is' : 'are'} not in the list. They are not counted anywhere.` : null,
    orphanText: inbox.casesWithoutItem ? `${inbox.casesWithoutItem} saved ${inbox.casesWithoutItem === 1 ? 'case has' : 'cases have'} no matching item in what is loaded now. ${inbox.casesWithoutItem === 1 ? 'It is' : 'They are'} kept in the status file.` : null,
    sortLine: SORT_LINE, stateWhereText: STATE_WHERE, notes: NOTES,
  };
}
