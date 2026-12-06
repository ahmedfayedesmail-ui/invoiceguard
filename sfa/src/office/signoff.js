// Sign-off state machine and the package plan (docs/ACCOUNTING-WORKFLOW.md 4.6, 4.8). Pure. Labels only: there is no login, so this is a four-eyes prompt, not a control.
// INVARIANT: nothing here changes a finding. The package plan reads claimState and money from the gate and only filters by decision.
import { clean } from '../report/text.js';
import { toMinor } from '../report/money.js';
import { figureFor } from '../report/figure.js';
// Fail closed (NS): a package total that crosses the exact range becomes null plus an Unsafe flag, never a rounded Number, and never a sign-off amount.
import { hashValue } from './canon.js';
import { findingKey, fingerprint, indexFindings } from './findings.js';
import { dispositionOf } from './decisions.js';

export const SIGNOFF_ACTIONS = ['request_review', 'sign_off', 'request_changes', 'reopen', 'invalidate'];
const REVIEWABLE = new Set(['claimable', 'needs_review']);
const HELD = new Set(['unreliable_file', 'unverified_file']);
const HOLD_RESOLVED = new Set(['deferred', 'dismissed', 'filed_outside', 'closed_reimbursed']);
const WINDOW_RESOLVED = new Set(['dismissed', 'filed_outside', 'closed_reimbursed']); // deferred and accepted do not answer an expired claim-by date
const FIELDS = ['id', 'clientId', 'periodId', 'at', 'state', 'action', 'runId', 'ruleVersion', 'snapshotHash', 'checklist', 'warnings', 'note', 'preparedBy', 'reviewedBy'];

/** Hash over this run's findings (fingerprints) and every decision event on them. A new run, a new decision or note, a rule version change or a changed finding all change it. */
export function snapshotHash({ run, decisions }) {
  const { byKey } = indexFindings(run.report);
  const fp = [...byKey.entries()].map(([k, f]) => [k, fingerprint(f)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const dec = decisions.filter((d) => byKey.has(d.findingKey)).map((d) => hashValue(d));
  return hashValue({ runId: run.runId, ruleVersion: run.ruleVersion, findings: fp, decisions: dec });
}
/** What is wrong now, for an item that is not met. The item's own `text` is the requirement (what must be true); this is the cause.
 *  Bundle blocker: the page printed the requirement as if it were the cause, so a held file read "No file in this period is held
 *  (unreliable or unverified)." directly above a next step saying one was held. */
export const CAUSE = Object.freeze({
  no_open_items: 'A claimable or needs-review item has no decision on its current numbers.',
  review_items_decided: 'An item that needs review has no decision yet.',
  files_reconcile: 'A file in this period is held: either its own lines do not equal the total it states, or more than one file carries its settlement and nothing in them says they are all of it. For a file whose own lines do not equal its total, upload it again if it is wrong or bring the rest if it was cut short; for a settlement carried by more than one file, bring the other parts or confirm that these files are all of it.',
  files_reconcile_own: 'A file in this period is held: its own lines do not equal the total it states, so the file itself is wrong or was cut short. If the file is wrong, upload it again; if it was cut short, bring the rest of it.',
  files_reconcile_split: 'A file in this period is held: more than one file carries its settlement, and nothing in the files says they are all of it. Bring the other parts, or confirm that these files are all of it. Nothing here says a file is wrong, so re-uploading one would not change the hold.',
  claim_holds_handled: 'An item with a claim hold is not deferred, dismissed or filed outside.',
  estimates_present: 'This period holds estimates. They are outside every claimable figure and outside the package.',
  claim_window_open: 'An item is past its claim-by date and is not dismissed, filed outside or closed as reimbursed.',
  claim_window_unverified: 'The claim-by date of an item could not be verified, so no date is shown for it.',
});
export const FILES_HELD_OWN = 'files_reconcile_own';
export const FILES_HELD_SPLIT = 'files_reconcile_split';
/** Which hold a person is actually looking at. The two are different facts and get different words: a file whose own lines do not equal its total
 *  may be wrong or cut short, while a settlement carried by more than one file is not wrong at all and re-uploading one part changes nothing.
 *  A period with both keeps the combined sentence, which names each remedy against its own cause. */
export function filesReconcileCause(run) {
  const recs = (run?.report?.health?.files ?? []).flatMap((f) => (Array.isArray(f?.reconcile) ? f.reconcile : []));
  const own = recs.some((r) => r?.status === 'mismatch');
  const split = recs.some((r) => r?.status === 'split_unverified');
  if (own && !split) return CAUSE.files_reconcile_own;
  if (split && !own) return CAUSE.files_reconcile_split;
  return CAUSE.files_reconcile;
}
export function filesReconcileHelp(run) {
  const recs = (run?.report?.health?.files ?? []).flatMap((f) => (Array.isArray(f?.reconcile) ? f.reconcile : []));
  const own = recs.some((r) => r?.status === 'mismatch');
  const split = recs.some((r) => r?.status === 'split_unverified');
  if (own && !split) return BLOCKER_HELP.files_reconcile_own;
  if (split && !own) return BLOCKER_HELP.files_reconcile_split;
  return BLOCKER_HELP.files_reconcile;
}
export function checklistOf({ run, decisions, clocks }) {
  let windowExpired = 0, windowUnverified = 0;
  let open = 0, undecidedReview = 0, holds = 0, estimates = 0, heldItems = 0;
  for (const f of run.report?.findings ?? []) {
    const d = dispositionOf(decisions, f); const st = f.claimState;
    if (REVIEWABLE.has(st)) { if (d.state === 'open') { open++; if (st === 'needs_review') undecidedReview++; } if ((f.claimHold?.length ?? 0) > 0 && !HOLD_RESOLVED.has(d.state)) holds++; }
    if (clocks && REVIEWABLE.has(st)) { const c = clocks.get(findingKey(f)); if (c?.status === 'past' && !WINDOW_RESOLVED.has(d.state)) windowExpired++; if (c?.status === 'not_verified' && !WINDOW_RESOLVED.has(d.state)) windowUnverified++; }
    if (st === 'estimate_only') estimates++;
    if (HELD.has(st)) heldItems++;
  }
  const filesOk = run.report?.reliable !== false && run.report?.ok !== false && heldItems === 0;
  const win = clocks ? [
    { id: 'claim_window_open', blocker: true, ok: windowExpired === 0, count: windowExpired, text: 'No item in the package is past its claim-by date, unless the office dismissed it, filed it outside or closed it as reimbursed.' },
    { id: 'claim_window_unverified', blocker: false, ok: windowUnverified === 0, count: windowUnverified, text: 'Claim-by window not verified for some items. No date is shown for them.' },
  ] : [];
  const items = [
    { id: 'no_open_items', blocker: true, ok: open === 0, count: open, text: 'Every claimable or needs-review item has a decision on its current numbers.' },
    { id: 'review_items_decided', blocker: true, ok: undecidedReview === 0, count: undecidedReview, text: 'Every needs-review item has a decision.' },
    { id: 'files_reconcile', blocker: true, ok: filesOk, count: heldItems, text: 'No file in this period is held (unreliable or unverified).' },
    { id: 'claim_holds_handled', blocker: true, ok: holds === 0, count: holds, text: 'Every item with a claim hold is deferred, dismissed or filed outside.' },
    { id: 'estimates_present', blocker: false, ok: estimates === 0, count: estimates, text: 'Estimates are present. They are outside every claimable figure and outside the package.' },
    ...win,
  ];
  // An unmet item carries what is wrong now beside its requirement, and the cause is part of the record, not something the page invents
  // at render time. A met item carries none: there is nothing wrong with it.
  return items.map((c) => (c.ok ? c : (CAUSE[c.id] ? { ...c, cause: c.id === 'files_reconcile' ? filesReconcileCause(run) : CAUSE[c.id] } : c)));
}
/** Plain words for what stands in the way and what to do about it. The ids are the checklist's own; a person never reads one.
 *  UX review MEDIUM 3: the page listed the blockers and the API refused with "signoff: blocker stands: files_reconcile", which is
 *  the id, not an instruction, so a held file was a dead end. */
export const BLOCKER_HELP = {
  no_open_items: 'Every claimable or needs-review item needs a decision first: record one on each of those items.',
  review_items_decided: 'Every item that needs review needs a decision first: record one on each of those items.',
  files_reconcile: 'A file in this period is held: either its own lines do not equal the total it states, or more than one file carries its settlement and nothing in them says they are all of it. For a file whose own lines do not equal its total, upload it again if it is wrong or bring the rest if it was cut short; for a settlement carried by more than one file, bring the other parts or confirm that these files are all of it.',
  files_reconcile_own: 'A file in this period is held: its own lines do not equal the total it states, so the file itself is wrong or was cut short. If the file is wrong, upload it again; if it was cut short, bring the rest of it.',
  files_reconcile_split: 'A file in this period is held: more than one file carries its settlement, and nothing in the files says they are all of it. Bring the other parts, or confirm that these files are all of it. Nothing here says a file is wrong, so re-uploading one would not change the hold.',
  claim_holds_handled: 'An item with a claim hold needs a decision first: defer it, dismiss it, or record that it was filed outside.',
  claim_window_open: 'An item is past its claim-by date: dismiss it, record that it was filed outside, or close it as reimbursed.',
};
const blockerWords = (blockers, run) => blockers.map((b) => (b.id === 'files_reconcile' ? filesReconcileHelp(run) : BLOCKER_HELP[b.id]) ?? 'Something in this period is not ready yet.').join(' ');

export function signoffState(signoffs, { periodId, run, decisions }) {
  const evs = signoffs.filter((s) => s.periodId === periodId); const last = evs.at(-1);
  if (!last) return { state: 'draft', event: null, preparedBy: null };
  if (last.state === 'signed_off' && last.snapshotHash !== snapshotHash({ run, decisions })) return { state: 'invalidated', event: last, preparedBy: last.preparedBy ?? null };
  return { state: last.state, event: last, preparedBy: last.preparedBy ?? null };
}
const sameLabel = (a, b) => String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function makeSignoff({ signoffs, clientId, periodId, action, by, note, run, decisions, at, clocks }) {
  if (!SIGNOFF_ACTIONS.includes(action)) throw new TypeError('signoff: action must be one of ' + SIGNOFF_ACTIONS.join(', '));
  const label = clean(by, 80).trim(); if (!label) throw new TypeError('signoff: by (who) is required');
  if (typeof at !== 'string' || !at) throw new TypeError('signoff: at is required (the caller supplies the clock)');
  const cur = signoffState(signoffs, { periodId, run, decisions }); const S = cur.state; const nowHash = snapshotHash({ run, decisions });
  const refuse = () => { throw new TypeError(`signoff: ${action} is not allowed from ${S}`); };
  const checklist = checklistOf({ run, decisions, clocks }); const blockers = checklist.filter((c) => c.blocker && !c.ok);
  const e = { id: 'S-' + (signoffs.length + 1), clientId, periodId, at, action, runId: run.runId, ruleVersion: run.ruleVersion, snapshotHash: nowHash, checklist, warnings: [] };
  const n = clean(note, 500).trim(); if (n) e.note = n;
  if (cur.preparedBy) e.preparedBy = cur.preparedBy;
  if (action === 'request_review') {
    if (S !== 'draft') refuse(); if (blockers.length) throw new TypeError('This period is not ready yet. ' + blockerWords(blockers, run));
    e.state = 'ready_for_review'; e.preparedBy = label;
  } else if (action === 'sign_off') {
    if (S !== 'ready_for_review') refuse(); if (cur.event.snapshotHash !== nowHash) throw new TypeError('signoff: the period changed since review was requested; request review again');
    if (blockers.length) throw new TypeError('This period is not ready yet. ' + blockerWords(blockers, run));
    e.state = 'signed_off'; e.reviewedBy = label; if (sameLabel(label, cur.preparedBy)) e.warnings.push('same_person_label');
  } else if (action === 'request_changes') {
    if (S !== 'ready_for_review') refuse(); if (!n) throw new TypeError('signoff: a note is required to request changes');
    e.state = 'changes_requested'; e.reviewedBy = label;
  } else if (action === 'reopen') {
    if (S !== 'changes_requested' && S !== 'invalidated') refuse(); e.state = 'draft'; delete e.preparedBy;
  } else { // invalidate: only to record what signoffState already reports
    if (S !== 'invalidated' || cur.event?.state !== 'signed_off') refuse(); e.state = 'invalidated';
  }
  return e;
}
export function appendSignoff(list, e) {
  for (const k of Object.keys(e ?? {})) if (!FIELDS.includes(k)) throw new TypeError('signoff: unknown field ' + k);
  if (list.some((x) => x.id === e.id)) throw new TypeError('signoff: duplicate id ' + e.id);
  return [...list, e];
}
/** What a client package would contain: accepted claimable and needs-review items only. Estimates, held items and items without an amount are never included, whatever was decided. */
export function packagePlan({ run, decisions }) {
  const included = [], excluded = []; const totals = {};
  for (const f of run.report?.findings ?? []) {
    const key = findingKey(f); const d = dispositionOf(decisions, f); const st = f.claimState;
    const ex = (reason) => excluded.push({ findingKey: key, state: st, reason });
    if (st === 'estimate_only') { ex('estimate_not_in_package'); continue; }
    if (HELD.has(st) || !REVIEWABLE.has(st) && !['listing_only', 'advisory'].includes(st)) { ex('held_file_not_in_package'); continue; }
    if (st === 'listing_only' || st === 'advisory') { ex('no_amount_item'); continue; }
    if (d.state !== 'accepted') { ex(d.state === 'open' ? (d.stale ? 'stale_decision' : 'open') : d.state); continue; }
    /* extraMoney is an estimate figure and never becomes package money (N2, RN2 D2) */ const v = f.money;
    // The amount is figure.js's decision: a figure it refuses (two different amounts, a money field that is not a number, a bad currency, not exact
    // in minor units) carries no number here, and the package total becomes unavailable, never smaller. (Same defect class as the 3:45 AM packet one.)
    const fg = v == null ? null : figureFor(f, st); const exact = v == null ? null : toMinor(v, f.currency);
    const minor = fg && fg.status === 'ok' && Number.isSafeInteger(fg.minor) ? fg.minor : null;
    const valueNote = v != null && minor == null ? (exact === null ? 'The amount is not exact in whole minor units, so no amount is given and the package total is unavailable.' : `The amount cannot be used as stored: ${fg.why}. No amount is given and the package total is unavailable.`) : null;
    included.push({ findingKey: key, state: st, currency: f.currency ?? null, valueMinor: minor, ...(valueNote ? { valueNote } : {}), decisionId: d.decision.id });
    if (f.currency && (st === 'claimable' || st === 'needs_review') && v != null) {
      const t = (totals[f.currency] ??= {}); const k = st === 'claimable' ? 'claimable' : 'needsReview';
      // A figure too large to hold exactly makes the package total unknown: null plus the Unsafe flag, never dropped quietly.
      if (!t[k + 'Unsafe']) { const sum = minor == null ? null : (t[k] ?? 0) + minor; if (sum == null || !Number.isSafeInteger(sum)) { t[k] = null; t[k + 'Unsafe'] = true; } else t[k] = sum; }
    }
  }
  return { included, excluded, totals, estimatesNote: 'Estimates are outside the claimable figure and are not part of this package.' };
}
