import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { checklistOf, snapshotHash, makeSignoff, appendSignoff, signoffState, packagePlan } from '../../src/office/signoff.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const mkRun = (findings, runId = 'r1', over = {}) => deepFreeze({ runId, ruleVersion: 'rv1', report: mkReport(findings, over) });
function decideAll(run, actions = {}, list = []) {
  let i = 0; for (const f of run.report.findings) { const a = actions[f.id] ?? 'accept'; if (a === 'none') continue; list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: a, reason: 'r', by: 'J' }, at: NOW(i++) })); }
  return list;
}
const so = (signoffs, run, decisions, action, by, note, i = 50) => makeSignoff({ signoffs, clientId: 'c1', periodId: 'p1', action, by, note, run, decisions, at: NOW(i) });
const F = () => [mkFinding({ id: 'F1', money: 10 }), mkFinding({ id: 'F2', money: 20, claimState: 'needs_review' })];

test('checklist blockers: an open claimable or needs-review item, a held file, an undecided needs-review item', () => {
  const run = mkRun(F()); const none = checklistOf({ run, decisions: [] }); assert.ok(none.find((c) => c.id === 'no_open_items').blocker && !none.find((c) => c.id === 'no_open_items').ok);
  assert.equal(none.find((c) => c.id === 'review_items_decided').count, 1);
  const all = decideAll(run); assert.ok(checklistOf({ run, decisions: all }).filter((c) => c.blocker).every((c) => c.ok));
  const held = mkRun([...F(), mkFinding({ id: 'H', claimState: 'unreliable_file' })]); assert.equal(checklistOf({ run: held, decisions: decideAll(held, { H: 'none' }) }).find((c) => c.id === 'files_reconcile').ok, false);
  assert.equal(checklistOf({ run: mkRun(F(), 'r', { reliable: false }), decisions: all }).find((c) => c.id === 'files_reconcile').ok, false);
});
test('a stale decision counts as open for the checklist', () => {
  const run = mkRun(F()); const d = decideAll(run); const changed = mkRun(F().map((f) => ({ ...f })).map((f, i) => ({ ...f, id: ['F1', 'F2'][i], money: f.money + 1 })), 'r2');
  assert.equal(checklistOf({ run: changed, decisions: d }).find((c) => c.id === 'no_open_items').ok, false);
});
test('a gate hold blocks sign-off unless the item was deferred, dismissed or filed outside', () => {
  const held = { claimHold: [{ code: 'HELD_CLAIM_REPORT_MISSING', text: 't' }] };
  const run = mkRun([mkFinding({ id: 'K', ...held })]); const find = (d) => checklistOf({ run, decisions: d }).find((c) => c.id === 'claim_holds_handled');
  assert.equal(find(decideAll(run)).ok, false); for (const a of ['defer', 'dismiss', 'mark_filed_outside']) assert.equal(find(decideAll(run, { K: a })).ok, true, a);
});
test('estimates are a warning, never a blocker', () => {
  const run = mkRun([mkFinding({ id: 'E', claimState: 'estimate_only', money: null, extraMoney: 5 })]); const c = checklistOf({ run, decisions: [] }).find((x) => x.id === 'estimates_present');
  assert.equal(c.blocker, false); assert.equal(c.count, 1);
});
test('state machine: draft -> ready -> signed_off, refused while a blocker stands', () => {
  const run = mkRun(F()); assert.throws(() => so([], run, [], 'request_review', 'Prep'), /not ready yet/); // the refusal is a sentence now, not the checklist id (UX-3)
  const d = decideAll(run); let s = []; const r = so(s, run, d, 'request_review', 'Prep'); assert.equal(r.state, 'ready_for_review'); assert.equal(r.preparedBy, 'Prep'); s = appendSignoff(s, r);
  const g = so(s, run, d, 'sign_off', 'Rev'); assert.equal(g.state, 'signed_off'); assert.equal(g.reviewedBy, 'Rev'); assert.deepEqual(g.warnings, []); s = appendSignoff(s, g);
  assert.equal(signoffState(s, { periodId: 'p1', run, decisions: d }).state, 'signed_off');
});
test('state machine refuses illegal moves', () => {
  const run = mkRun(F()); const d = decideAll(run);
  assert.throws(() => so([], run, d, 'sign_off', 'Rev'), /from draft/); assert.throws(() => so([], run, d, 'request_changes', 'Rev', 'n'), /from draft/); assert.throws(() => so([], run, d, 'reopen', 'x'), /from draft/);
  assert.throws(() => so([], run, d, 'finish', 'x'), /action/);
  const s = appendSignoff([], so([], run, d, 'request_review', 'Prep')); assert.throws(() => so(s, run, d, 'request_review', 'Prep'), /from ready_for_review/);
  assert.throws(() => so(s, run, d, 'request_changes', 'Rev', ''), /note/);
});
test('request_changes -> reopen -> draft again', () => {
  const run = mkRun(F()); const d = decideAll(run); let s = appendSignoff([], so([], run, d, 'request_review', 'P'));
  s = appendSignoff(s, so(s, run, d, 'request_changes', 'R', 'check F2')); assert.equal(signoffState(s, { periodId: 'p1', run, decisions: d }).state, 'changes_requested');
  s = appendSignoff(s, so(s, run, d, 'reopen', 'P')); assert.equal(signoffState(s, { periodId: 'p1', run, decisions: d }).state, 'draft');
});
test('same label for preparer and reviewer is a warning on the record, not a block (a prompt, not a control)', () => {
  const run = mkRun(F()); const d = decideAll(run); let s = appendSignoff([], so([], run, d, 'request_review', ' j perez ')); const g = so(s, run, d, 'sign_off', 'J Perez'); assert.deepEqual(g.warnings, ['same_person_label']);
});
test('INVALIDATION: after sign-off, a new decision, a new run, a rule version change or a changed finding each make the sign-off invalid', () => {
  const run = mkRun(F()); const d = decideAll(run); let s = appendSignoff([], so([], run, d, 'request_review', 'P')); s = appendSignoff(s, so(s, run, d, 'sign_off', 'R'));
  const st = (r, dd) => signoffState(s, { periodId: 'p1', run: r, decisions: dd }).state; assert.equal(st(run, d), 'signed_off');
  const f1 = run.report.findings[0]; const late = appendDecision(d, makeDecision({ decisions: d, clientId: 'c1', run, input: { findingKey: findingKey(f1), action: 'note', reason: 'late note', by: 'x' }, at: NOW(80) })); assert.equal(st(run, late), 'invalidated');
  assert.equal(st({ ...run, runId: 'r2' }, d), 'invalidated'); assert.equal(st({ ...run, ruleVersion: 'rv2' }, d), 'invalidated');
  assert.equal(st(mkRun(F().map((f, i) => ({ ...f, id: ['F1', 'F2'][i], money: f.money + 1 }))), d), 'invalidated');
  assert.throws(() => so(s, run, late, 'request_review', 'P'), /from /, 'cannot request review straight from an invalid sign-off; reopen first');
});
test('sign_off is refused if the snapshot changed after review was requested', () => {
  const run = mkRun(F()); const d = decideAll(run); const s = appendSignoff([], so([], run, d, 'request_review', 'P'));
  assert.throws(() => so(s, { ...run, runId: 'r9' }, d, 'sign_off', 'R'), /changed/);
});
test('snapshotHash is deterministic and ignores decisions on other periods\' findings', () => {
  const run = mkRun(F()); const d = decideAll(run); const other = mkRun([mkFinding({ id: 'ZZ' })], 'rz'); const d2 = decideAll(other, {}, d);
  assert.equal(snapshotHash({ run, decisions: d }), snapshotHash({ run, decisions: d2 })); assert.notEqual(snapshotHash({ run, decisions: d }), snapshotHash({ run, decisions: [] }));
});
test('PACKAGE PLAN: accepting an estimate or a held item never puts it in the claimable figure; needs-review stays separate', () => {
  const run = mkRun([mkFinding({ id: 'C', money: 10 }), mkFinding({ id: 'N', money: 20, claimState: 'needs_review' }), mkFinding({ id: 'E', claimState: 'estimate_only', money: null, extraMoney: 500 }), mkFinding({ id: 'H', claimState: 'unreliable_file', money: 7 }), mkFinding({ id: 'D', money: 99 })]);
  const d = decideAll(run, { D: 'dismiss' }); const p = packagePlan({ run, decisions: d });
  assert.deepEqual(p.totals, { EUR: { claimable: 1000, needsReview: 2000 } }); assert.deepEqual(p.included.map((x) => x.state).sort(), ['claimable', 'needs_review']);
  assert.deepEqual(Object.fromEntries(p.excluded.map((x) => [x.reason, 1])), { estimate_not_in_package: 1, held_file_not_in_package: 1, dismissed: 1 });
  assert.ok(p.estimatesNote.includes('outside'));
});

// SIGN-CAUSE (bundle blocker): "What stands in the way" printed a checklist item's requirement sentence as if it were the cause, so a
// held file read "No file in this period is held (unreliable or unverified)." directly above a next step saying one was held. The
// requirement sentence stays where it is; an unmet item now also carries what is wrong now, and it is in the record.
test('SIGN-CAUSE an unmet checklist item carries what is wrong now, and a met one carries none', () => {
  const heldRun = mkRun([...F(), mkFinding({ id: 'H', claimState: 'unreliable_file' })]);
  const held = checklistOf({ run: heldRun, decisions: decideAll(heldRun, { H: 'none' }) });
  const files = held.find((c) => c.id === 'files_reconcile');
  assert.equal(files.ok, false);
  assert.equal(files.text, 'No file in this period is held (unreliable or unverified).', 'the requirement sentence changed');
  assert.match(String(files.cause ?? ''), /^A file in this period is held: either its own lines do not equal the total it states, or more than one file carries its settlement/, 'the unmet item does not say what is wrong now');
  for (const c of held.filter((x) => !x.ok)) assert.ok(typeof c.cause === 'string' && c.cause.trim().length > 10, c.id + ' is not met and says nothing about what is wrong');
  const metRun = mkRun(F()); const met = checklistOf({ run: metRun, decisions: decideAll(metRun) });
  assert.ok(met.some((c) => c.ok), 'no item is met, so this proves nothing');
  for (const c of met.filter((x) => x.ok)) assert.equal(c.cause, undefined, c.id + ' is met but carries a cause');
  // The cause travels: a sign-off line keeps it, so the client record and the evidence pack carry it too.
  const estRun = mkRun([...F(), mkFinding({ id: 'E', claimState: 'estimate_only', money: null, extraMoney: 5 })]);
  const line = so([], estRun, decideAll(estRun, { E: 'none' }), 'request_review', 'Prep');
  const kept = appendSignoff([], line).at(-1);
  const est = kept.checklist.find((c) => c.id === 'estimates_present');
  assert.equal(est.ok, false, 'the fixture no longer has an unmet non-blocker to check');
  assert.ok(String(est.cause ?? '').length > 10, 'the cause is not in the persisted sign-off line');
});
