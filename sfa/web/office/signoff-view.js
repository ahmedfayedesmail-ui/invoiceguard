// Pure view model for the Sign-off screen. Reads the gate's numbers, the decisions and the sign-off events. It never computes a verdict and never changes a finding.
import { checklistOf, signoffState, packagePlan } from '../../src/office/signoff.js';
import { moneyText, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { clean } from '../../src/report/text.js';

export const STATE_TEXT = { draft: 'Draft', ready_for_review: 'Ready for review', changes_requested: 'Changes requested', signed_off: 'Signed off', invalidated: 'Invalidated: the period changed after sign-off' };
export const ACTION_LABEL = { request_review: 'Request review', sign_off: 'Sign off', request_changes: 'Request changes', reopen: 'Reopen as draft' };
const ALLOWED = { draft: ['request_review'], ready_for_review: ['sign_off', 'request_changes'], changes_requested: ['reopen'], invalidated: ['reopen'], signed_off: [] };
export const CHECK_TEXT = { claim_window_open: 'A claim-by date has passed for an item that is not dismissed, filed outside or closed as reimbursed.', claim_window_unverified: 'Claim-by window not verified for some items. No date is shown for them.' };
export const SIGNOFF_NOTE = 'A sign-off records that a person typed a name and clicked. It is not a login and not a legal signature. The date and time come from this computer\'s clock.';

export function signoffView({ client, decisions = [], signoffs = [], clocks }) {
  const run = { runId: client.runId, ruleVersion: client.ruleVersion, report: client.report };
  const cur = signoffState(signoffs, { periodId: client.periodId, run, decisions }); const checklist = checklistOf({ run, decisions, clocks });
  const blockers = checklist.filter((c) => c.blocker && !c.ok); const plan = packagePlan({ run, decisions });
  const totals = Object.entries(plan.totals).sort().map(([cur2, t]) => ({ currency: cur2, claimable: t.claimableUnsafe ? UNSAFE_TOTAL_TEXT : t.claimable != null ? moneyText(t.claimable, cur2) : null, needsReview: t.needsReviewUnsafe ? UNSAFE_TOTAL_TEXT : t.needsReview != null ? moneyText(t.needsReview, cur2) : null }));
  const excl = {}; for (const x of plan.excluded) excl[x.reason] = (excl[x.reason] ?? 0) + 1;
  const sameLabelWarning = cur.event?.warnings?.includes('same_person_label') ?? false;
  return {
    clientId: client.clientId, label: clean(client.label ?? '', 80), periodId: client.periodId, runId: client.runId, ruleVersion: client.ruleVersion,
    state: cur.state, stateText: STATE_TEXT[cur.state] ?? cur.state, preparedBy: cur.preparedBy, reviewedBy: cur.event?.reviewedBy ?? null,
    checklist: checklist.map((c) => ({ id: c.id, ok: c.ok, blocker: c.blocker, count: c.count, text: CHECK_TEXT[c.id] ?? c.text, statusText: c.ok ? 'Done' : c.blocker ? 'Blocks sign-off' : 'Note' })),
    blockerCount: blockers.length, actions: ALLOWED[cur.state].map((a) => ({ action: a, label: ACTION_LABEL[a], enabled: a === 'request_review' || a === 'sign_off' ? blockers.length === 0 : true, needsNote: a === 'request_changes' })),
    unsigned: cur.state !== 'signed_off', packageNote: cur.state === 'signed_off' ? 'Package for this period is signed off.' : 'A package built now is stamped UNSIGNED DRAFT.',
    included: plan.included.length, excluded: Object.entries(excl).sort().map(([reason, n]) => ({ reason, count: n })), totals, estimatesNote: plan.estimatesNote, sameLabelWarning, note: SIGNOFF_NOTE,
    history: signoffs.filter((s) => s.periodId === client.periodId).map((s) => ({ id: s.id, at: s.at, state: STATE_TEXT[s.state] ?? s.state, by: clean(s.reviewedBy ?? s.preparedBy ?? 'system', 80), note: clean(s.note ?? '', 500) })),
  };
}
