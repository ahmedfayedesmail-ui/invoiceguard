// Pain records answered: R1#2 (one list across all clients and periods), R2#7 narrowed, R3#1+#2 (state, reason, notes per item),
// R4#1 (each session during close: inference). Built against the PROPOSED F1 check shape and the gate findings shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeItems, itemsFromChecks, coverageFromChecks, itemsFromPortfolio, DEFAULT_NEXT_STEP } from '../../src/office/attention-items.js';
import { buildInbox, SORT_KEY_TEXT, NOTHING_NEEDS_YOU_TEXT } from '../../src/office/attention-inbox.js';
import { makeCaseEvent } from '../../src/office/case-state.js';
import { mkItem, mkCheck, needsHumanCheck, T } from './helpers.js';
import { demoWorkspace } from '../../web/office/portfolio-demo.js';

const ctx = { clientId: 'C-007', clientLabel: 'Synthetic seven', periodId: '2026-10', periodLabel: '2026-10', runId: 'run-9' };
const inbox = (items, extra = {}) => buildInbox({ items, events: [], ...extra });

test('item validation: bad items are listed as rejected with a reason, never dropped silently', () => {
  const good = mkItem();
  const r = normalizeItems([good, { ...mkItem(), evidence: 'safe' }, { ...mkItem(), amount: { minor: -5, currency: 'EUR' } }, { ...mkItem(), amount: { minor: 1.5, currency: 'EUR' } }, { ...mkItem(), amount: { minor: 5 } }, { ...mkItem(), clientId: '' }, null, { ...mkItem(), extra: 1 }]);
  assert.equal(r.items.length, 1); assert.equal(r.rejected.length, 7); assert.ok(r.rejected.every((x) => x.reason.length > 5));
});

test('an unsafe amount keeps the item and no number: { minor: null, unsafe: true }', () => {
  const r = normalizeItems([mkItem({ amount: { minor: null, currency: 'EUR', unsafe: true } })]); assert.equal(r.items.length, 1);
  const t = inbox(r.items).totalsByCurrency.EUR.confirmed; assert.equal(t.minor, null); assert.equal(t.unsafe, true); assert.equal(t.count, 1);
});

test('the same issue twice in one client and period is ambiguous: both set aside and listed', () => {
  const a = mkItem({ itemId: 'dup' }); const r = normalizeItems([a, { ...a }]); assert.equal(r.items.length, 0); assert.equal(r.rejected.length, 2); assert.match(r.rejected[0].reason, /more than once/);
});

test('one list across clients and periods; every row names finding, client, period, amount, confidence, next step', () => {
  const items = [mkItem({ clientId: 'C-001', periodId: '2026-10' }), mkItem({ clientId: 'C-002', periodId: '2026-11' }), mkItem({ clientId: 'C-003', periodId: '2026-09', evidence: 'needs_review', confidence: 'medium', amount: null, nextStep: undefined })];
  const b = inbox(items); assert.equal(b.needsYou.length, 3);
  for (const r of b.needsYou) { assert.ok(r.item.title && r.item.clientId && r.item.periodId && r.item.confidence && r.nextStep); }
  assert.equal(b.needsYou.find((r) => r.item.clientId === 'C-003').nextStep, DEFAULT_NEXT_STEP.needs_review);
});

test('order: evidence strength, then confidence, never amount (permuting amounts leaves the order unchanged)', () => {
  const mk = (evidence, confidence, minor, id) => mkItem({ itemId: id, evidence, confidence, amount: minor == null ? null : { minor, currency: 'EUR' } });
  const items = [mk('estimate', 'high', 9e9, 'e'), mk('needs_review', 'high', 5, 'n-high'), mk('confirmed', 'low', 1, 'c-low'), mk('confirmed', 'high', 1, 'c-high'), mk('needs_review', 'low', 9e8, 'n-low'), mk('not_checked', 'unknown', null, 'nc'), mk('confirmed', 'medium', 99, 'c-med')];
  const ids = (b) => b.needsYou.map((r) => r.item.itemId);
  assert.deepEqual(ids(inbox(items)), ['c-high', 'c-med', 'c-low', 'n-high', 'n-low', 'nc', 'e']);
  const swapped = items.map((x, i) => ({ ...x, amount: x.amount ? { ...x.amount, minor: ((i * 7919) % 1000) + 1 } : null }));
  assert.deepEqual(ids(inbox(swapped)), ids(inbox(items)));
  assert.deepEqual(ids(inbox([...items].reverse())), ids(inbox(items)), 'input order does not matter');
  assert.match(SORT_KEY_TEXT, /not by amount/i);
});

test('counts show confirmed and needs-review apart; estimates and not-checked are their own counts', () => {
  const items = [mkItem({ evidence: 'confirmed' }), mkItem({ evidence: 'confirmed' }), mkItem({ evidence: 'needs_review' }), mkItem({ evidence: 'estimate' }), mkItem({ evidence: 'not_checked', amount: null })];
  assert.deepEqual(inbox(items).counts.needsYou, { confirmed: 2, needsReview: 1, notChecked: 1, estimate: 1 });
});

test('amounts are per currency, proven and needs-review are never summed together, estimates never added', () => {
  const m = (evidence, minor, currency) => mkItem({ evidence, amount: { minor, currency } });
  const b = inbox([m('confirmed', 1000, 'EUR'), m('confirmed', 250, 'EUR'), m('confirmed', 700, 'GBP'), m('needs_review', 40, 'EUR'), m('estimate', 9999, 'EUR')]);
  assert.deepEqual(b.totalsByCurrency.EUR, { confirmed: { minor: 1250, count: 2 }, needsReview: { minor: 40, count: 1 }, estimate: { minor: 9999, count: 1 } });
  assert.deepEqual(b.totalsByCurrency.GBP.confirmed, { minor: 700, count: 1 });
  const flat = JSON.stringify(b.totalsByCurrency); assert.ok(!/grand|overall|all_?currencies/i.test(flat));
  for (const cur of Object.values(b.totalsByCurrency)) assert.deepEqual(Object.keys(cur).sort(), ['confirmed', 'estimate', 'needsReview']);
});

test('case state moves rows between lists: asked-client waits, resolved and accepted-as-is are closed', () => {
  const a = mkItem(), b2 = mkItem(), c = mkItem(), d = mkItem(); const ev = (it, action, i) => makeCaseEvent({ item: it, input: { action, by: 'A', reason: 'r' }, at: T(i) });
  const b = buildInbox({ items: [a, b2, c, d], events: [ev(b2, 'ask_client', 1), ev(c, 'resolve', 2), ev(d, 'accept_as_is', 3)] });
  assert.equal(b.needsYou.length, 1); assert.equal(b.waiting.length, 1); assert.equal(b.closed.length, 2);
  assert.deepEqual(b.counts.closed, { resolved: 1, acceptedAsIs: 1 }); assert.equal(b.counts.waiting, 1);
  assert.equal(b.totalsByCurrency.EUR.confirmed.count, 1, 'totals cover what needs you, not closed items');
});

test('"nothing needs you" is a plain normal result and says what it is based on', () => {
  const b = buildInbox({ items: [], events: [], coverage: [{ clientId: 'C-001', clientLabel: 'One', periodId: '2026-10', periodLabel: '2026-10', settlementsChecked: 3, nothingFound: 3, notRead: 0 }] });
  assert.equal(b.nothingNeedsYou, true); assert.equal(b.nothingText, NOTHING_NEEDS_YOU_TEXT);
  assert.match(b.nothingText, /Nothing needs you/); assert.match(b.coverageText, /3 settlements/);
  assert.equal(b.checkedClean.length, 1);
});

test('nothing checked yet is not "nothing needs you"', () => {
  const b = buildInbox({ items: [], events: [], coverage: [] }); assert.equal(b.nothingNeedsYou, false); assert.equal(b.notCheckedYet, true); assert.match(b.coverageText, /Nothing has been checked/);
});

test('waiting-only is still nothing needs you, with the waiting count named', () => {
  const a = mkItem(); const e = makeCaseEvent({ item: a, input: { action: 'ask_client', by: 'A', reason: 'r' }, at: T() });
  const b = buildInbox({ items: [a], events: [e], coverage: [{ clientId: 'C-001', periodId: '2026-10', settlementsChecked: 1, nothingFound: 0, notRead: 0 }] });
  assert.equal(b.nothingNeedsYou, true); assert.match(b.nothingText, /1 .*waiting/);
});

test('age comes only from dates the person entered: asked-on gives a count, no date gives "no date recorded"', () => {
  const a = mkItem(), b2 = mkItem(); const e = makeCaseEvent({ item: a, input: { action: 'ask_client', by: 'A', reason: 'r', askedOn: '2026-11-20', followUpOn: '2026-12-10' }, at: T() });
  const r = buildInbox({ items: [a, b2], events: [e], asOf: '2026-12-02' });
  assert.equal(r.waiting[0].age.askedOn, '2026-11-20'); assert.equal(r.waiting[0].age.daysSinceAsked, 12); assert.equal(r.waiting[0].age.followUpOn, '2026-12-10');
  assert.equal(r.needsYou[0].age.askedOn, null); assert.equal(r.needsYou[0].age.text, 'No client date recorded');
  assert.equal(buildInbox({ items: [a], events: [e] }).waiting[0].age.daysSinceAsked, null, 'no asOf, no day count');
});

test('no urgency fields exist anywhere in a row or the result: no overdue, countdown, priority, severity, score', () => {
  const a = mkItem(); const e = makeCaseEvent({ item: a, input: { action: 'ask_client', by: 'A', reason: 'r', askedOn: '2026-01-01', followUpOn: '2026-01-02' }, at: T() });
  const text = JSON.stringify(buildInbox({ items: [a, mkItem()], events: [e], asOf: '2026-12-02' }));
  assert.ok(!/overdue|countdown|urgent|severity|score|late|critical|daysLeft|daysUntil/i.test(text), text.match(/overdue|countdown|urgent|severity|score|late|critical|daysLeft|daysUntil/i)?.[0]);
});

test('reopened rows keep their place by the same order and are flagged with the earlier decision', () => {
  const old = mkItem({ periodId: '2026-10' }); const cur = { ...old, periodId: '2026-11', runId: 'r2' };
  const e = makeCaseEvent({ item: old, input: { action: 'accept_as_is', by: 'A', reason: 'known fee' }, at: T() });
  const b = buildInbox({ items: [old, cur], events: [e] });
  const row = b.needsYou[0]; assert.equal(row.item.periodId, '2026-11'); assert.equal(row.case.reopened.why, 'new_period'); assert.equal(row.case.reopened.previous.reason, 'known fee');
  assert.equal(b.closed.length, 1);
});

test('cases with no matching item are counted, not dropped', () => {
  const gone = mkItem(); const e = makeCaseEvent({ item: gone, input: { action: 'resolve', by: 'A', reason: 'r' }, at: T() });
  assert.equal(buildInbox({ items: [mkItem()], events: [e] }).casesWithoutItem, 1);
});

test('F1 check adapter: needs-human and not-checked checks become items, passed checks do not, nothing_found is a normal coverage row', () => {
  const checks = [needsHumanCheck(), mkCheck(), mkCheck({ status: 'not_read', checks: [], cannotTell: [{ code: 'NOT_COMPARED_TO_BANK', text: 'generic caveat, not a reason' }] })];
  const items = itemsFromChecks(checks, ctx); const cov = coverageFromChecks(checks, ctx);
  assert.deepEqual(items.map((i) => [i.evidence, i.itemId]).sort(), [['needs_review', 'check:dupes:needs_human'], ['not_checked', 'check:not_read'], ['not_checked', 'check:refunds:not_checked']].sort());
  assert.ok(items.every((i) => normalizeItems([i]).items.length === 1), 'every adapted item passes validation');
  assert.ok(items.every((i) => i.amount === null && i.confidence === 'unknown'), 'a check card carries no per-issue amount or confidence, so none is invented');
  assert.deepEqual(cov, { clientId: 'C-007', clientLabel: 'Synthetic seven', periodId: '2026-10', periodLabel: '2026-10', settlementsChecked: 2, nothingFound: 1, notRead: 1, couldNotTie: 0, duplicateCopies: 0 });
  assert.equal(items.find((i) => i.itemId === 'check:dupes:needs_human').rowsTotal, 3);
});

test('F1 check adapter: two settlements in one period with the same check are one item that lists both sources', () => {
  const items = itemsFromChecks([needsHumanCheck(), needsHumanCheck()], ctx); const d = items.find((i) => i.itemId === 'check:dupes:needs_human');
  assert.equal(d.rowsTotal, 6); assert.equal(d.sources.length, 2);
});

test('F1 check adapter: findings counts become confirmed and needs-review items, never summed together', () => {
  const items = itemsFromChecks([mkCheck({ status: 'needs_review', findings: { claimable: { count: 2, lines: 5 }, needsReview: { count: 1, lines: [1, 2] }, estimate: { count: 1, lines: 3 }, other: { count: 2, lines: 4 } } })], ctx);
  assert.deepEqual(items.map((i) => [i.itemId, i.evidence, i.rowsTotal]).sort(), [['check:findings:claimable', 'confirmed', 5], ['check:findings:estimate', 'estimate', 3], ['check:findings:needs_review', 'needs_review', 2], ['check:findings:other', 'needs_review', 4]]);
  assert.ok(items.every((i) => i.amount === null), 'finding counts carry no amount');
});

test('F1 check adapter: a hostile or malformed check is skipped with a count, never trusted', () => {
  const r = itemsFromChecks([null, { schema: 'other' }, mkCheck({ status: 'verified_ok' })], ctx, { withSkipped: true });
  assert.equal(r.items.length, 0); assert.equal(r.skipped, 3);
});

test('gate-finding adapter: the portfolio demo workspace produces items with exact amounts and nothing disappears', () => {
  const clients = demoWorkspace(); const r = itemsFromPortfolio(clients); const v = normalizeItems(r.items);
  assert.equal(v.rejected.length, 0); assert.ok(r.items.length > 8);
  const ev = new Set(r.items.map((i) => i.evidence)); assert.ok(ev.has('confirmed') && ev.has('needs_review'));
  assert.ok(r.items.every((i) => i.confidence === 'unknown'), 'the gate gives no confidence, none is invented');
  let findings = 0; for (const c of clients) for (const p of c.periods) findings += p.report?.findings?.length ?? 0;
  assert.equal(r.items.length + r.skipped.total + r.rejected.length, findings, 'every finding is an item, a counted skip or a counted rejection');
  assert.ok(r.periodsNotChecked.length >= 1, 'the pruned period is named, not dropped');
});
