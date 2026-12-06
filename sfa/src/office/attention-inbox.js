// The Attention Inbox: one list across ALL clients and periods, ordered by how strong the evidence is, not by how big the amount is.
// Pain records answered: R1#2, R2#7 narrowed, R3#1 and R3#2, R4#1 ("each session during close", an inference).
// Pure: no clock (the caller passes asOf, a day), no I/O, no network. Read-only over items and case events; it writes nothing.
//
// Rules this module keeps, and the tests that pin them (test/attention/):
// - Order: evidence class (confirmed, needs review, not checked, estimate), then confidence, then client, period, issue id. Amount is not in the key.
// - Counts keep confirmed and needs-review apart. Estimates and not-checked items are their own counts. Amounts are totalled per currency,
//   per class; proven and needs-review are never summed together; an estimate is never added to anything.
// - "Nothing needs you" is a normal result and names what it rests on. "Nothing checked yet" is a different result.
// - Age comes only from days the person typed (asked on, follow-up). No overdue, no countdown, no urgency field of any kind.
import { addToBucket } from '../report/money.js';
import { dayNumber } from './claim-clock.js';
import { DEFAULT_NEXT_STEP } from './attention-items.js';
import { caseOf, caseKey, rowKey } from './case-state.js';

export const SORT_KEY_TEXT = 'Ordered by how strong the evidence is: arithmetic on the client\'s own rows first, then items that need a person\'s decision, then things that could not be checked, then estimates. Within each, higher confidence first. Not by amount. Ties go to client, period and item id, so the same data always gives the same order.';
export const NOTHING_NEEDS_YOU_TEXT = 'Nothing needs you right now.';
const RANK = { confirmed: 0, needs_review: 1, not_checked: 2, estimate: 3 };
const CONF = { high: 0, medium: 1, low: 2, unknown: 3 };
const str = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cmp = (a, b) => (RANK[a.item.evidence] - RANK[b.item.evidence]) || (CONF[a.item.confidence] - CONF[b.item.confidence]) || str(a.item.clientId, b.item.clientId) || str(a.item.periodId, b.item.periodId) || str(a.item.itemId, b.item.itemId);
const BUCKET = { confirmed: 'confirmed', needs_review: 'needsReview', estimate: 'estimate' };

function ageOf(c, asOf) {
  const asked = c.askedOn, today = typeof asOf === 'string' ? dayNumber(asOf) : null, a = asked ? dayNumber(asked) : null;
  const days = a !== null && today !== null && today >= a ? today - a : null; // a future asked-on date gives no count, never a negative one
  return { askedOn: asked, followUpOn: c.followUpOn, daysSinceAsked: days, text: asked ? `Asked on ${asked}` + (days !== null ? ` (${days} ${days === 1 ? 'day' : 'days'} ago)` : '') : 'No client date recorded' };
}

/** world = { items, events, coverage?, asOf? } -> the inbox. items must already be normalized (attention-items.js). */
export function buildInbox({ items, events = [], coverage = [], asOf = null }) {
  const rows = items.map((item) => { const c = caseOf(events, item); return { key: rowKey(item), item, case: c, nextStep: item.nextStep ?? DEFAULT_NEXT_STEP[item.evidence] ?? '', age: ageOf(c, asOf), reopened: !!c.reopened }; });
  const needsYou = rows.filter((r) => r.case.state === 'new').sort(cmp), waiting = rows.filter((r) => r.case.state === 'asked_client').sort(cmp);
  const closed = rows.filter((r) => r.case.state === 'resolved' || r.case.state === 'accepted_as_is').sort(cmp);
  const counts = { needsYou: { confirmed: 0, needsReview: 0, notChecked: 0, estimate: 0 }, waiting: waiting.length, closed: { resolved: 0, acceptedAsIs: 0 } };
  const totalsByCurrency = {};
  for (const r of needsYou) {
    const e = r.item.evidence; counts.needsYou[e === 'confirmed' ? 'confirmed' : e === 'needs_review' ? 'needsReview' : e === 'estimate' ? 'estimate' : 'notChecked'] += 1;
    const a = r.item.amount; if (!a || !BUCKET[e]) continue;
    const cur = (totalsByCurrency[a.currency] ??= { confirmed: { minor: 0, count: 0 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } }); addToBucket(cur[BUCKET[e]], a.minor);
  }
  for (const r of closed) counts.closed[r.case.state === 'resolved' ? 'resolved' : 'acceptedAsIs'] += 1;
  const present = new Set(items.map(rowKey)); const presentIssue = new Set(items.map(caseKey));
  const gone = new Set(); for (const e of events) if (e.action !== 'note' && !present.has(rowKey(e)) && !presentIssue.has(caseKey(e))) gone.add(rowKey(e));
  const cov = (Array.isArray(coverage) ? coverage : []);
  const sum = (k) => cov.reduce((s, c) => s + (c[k] ?? 0), 0);
  const settlements = sum('settlementsChecked'), clean0 = sum('nothingFound'), notRead = sum('notRead'), couldNotTie = sum('couldNotTie'), dupes = sum('duplicateCopies');
  const clients = new Set(cov.map((c) => c.clientId)).size, periods = new Set(cov.map((c) => JSON.stringify([c.clientId, c.periodId]))).size;
  const notCheckedYet = cov.length === 0 && items.length === 0;
  const coverageText = notCheckedYet ? 'Nothing has been checked yet, so there is nothing to say about any client.'
    : cov.length === 0 ? `${items.length} ${items.length === 1 ? 'item' : 'items'} loaded. No record of what was checked came with them.`
    : `Based on ${clients} ${clients === 1 ? 'client' : 'clients'} and ${periods} ${periods === 1 ? 'period' : 'periods'}: ${settlements} ${settlements === 1 ? 'settlement' : 'settlements'} checked, ${clean0} with nothing found${couldNotTie ? `, ${couldNotTie} could not tie to a stated total` : ''}${notRead ? `, ${notRead} could not be read` : ''}${dupes ? `, ${dupes} repeated ${dupes === 1 ? 'file' : 'files'} counted once` : ''}.`;
  const nothingNeedsYou = needsYou.length === 0 && !notCheckedYet;
  const nothingText = nothingNeedsYou ? NOTHING_NEEDS_YOU_TEXT + (waiting.length ? ` ${waiting.length} ${waiting.length === 1 ? 'item is' : 'items are'} waiting on a client.` : '') : null;
  return { needsYou, waiting, closed, counts, totalsByCurrency, nothingNeedsYou, nothingText, notCheckedYet, coverage: cov, coverageText, checkedClean: cov.filter((c) => c.nothingFound > 0), casesWithoutItem: gone.size, sortKey: SORT_KEY_TEXT };
}
