import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, queueTotals, caseStage } from '../../src/office/queue.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { toMinor } from '../../src/report/money.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

function world() {
  const A = [mkFinding({ id: 'A1', money: 9120, claimState: 'claimable' }), mkFinding({ id: 'A2', money: 7400, claimState: 'needs_review' }), mkFinding({ id: 'A3', money: null, claimState: 'listing_only', currency: null }), mkFinding({ id: 'A4', money: 50, claimState: 'claimable', currency: 'GBP' }),
    mkFinding({ id: 'A5', money: null, extraMoney: 900, claimState: 'estimate_only', rule: 'D9' }), mkFinding({ id: 'A6', money: 5, claimState: 'unreliable_file' })];
  const B = [mkFinding({ id: 'B1', money: 9120, claimState: 'claimable' }), mkFinding({ id: 'B2', money: 12.34, claimState: 'claimable' })];
  const clients = deepFreeze([{ clientId: 'c-014', label: 'Acme', periodId: '2026-10', runId: 'rA', ruleVersion: 'rv1', report: mkReport(A) }, { clientId: 'c-007', label: 'Bolt', periodId: '2026-10', runId: 'rB', ruleVersion: 'rv1', report: mkReport(B) }]);
  return { clients, A, B };
}
test('queue: money-descending within the review lane, ties by client id then finding key; no-value items last; held and estimate items are in their own lanes', () => {
  const { clients } = world(); const q = buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'review' });
  assert.deepEqual(q.items.map((i) => i.valueMinor), [912000, 912000, 740000, 1234, null]);
  assert.deepEqual(q.items.slice(0, 2).map((i) => i.clientId), ['c-007', 'c-014'], 'tie on value breaks by client id');
  assert.equal(q.items.at(-1).state, 'listing_only');
  assert.deepEqual(buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'estimates' }).items.map((i) => [i.state, i.valueMinor, i.valueKind]), [['estimate_only', 90000, 'extraMoney']]);
  const held = buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'held' }).items; assert.equal(held.length, 1); assert.equal(held[0].valueMinor, null, 'a held item shows no number');
});
test('queue never mixes currencies: GBP items are counted in the footer, not in the EUR list', () => {
  const { clients } = world(); const q = buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'review' });
  assert.ok(q.items.every((i) => i.currency === 'EUR' || i.currency === null)); assert.equal(q.otherCurrencies.GBP, 1);
  assert.equal(buildQueue({ clients, decisions: {} }, { currency: 'GBP', lane: 'review' }).items.filter((i) => i.currency === 'GBP').length, 1);
});
test('queue default currency is explicit in the result and chosen deterministically', () => {
  const { clients } = world(); assert.equal(buildQueue({ clients, decisions: {} }, {}).currency, 'EUR');
});
test('queue values equal the gate money, and totals per currency and state equal an independent sum', () => {
  const { clients, A, B } = world(); const items = [];
  for (const lane of ['review', 'estimates', 'held']) items.push(...buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane }).items);
  const t = queueTotals(items); const ind = [...A, ...B].filter((f) => f.claimState === 'claimable' && f.currency === 'EUR').reduce((s, f) => s + toMinor(f.money, 'EUR'), 0);
  assert.equal(t.EUR.claimable, ind); assert.equal(t.EUR.estimate_only, 90000); assert.equal(t.EUR.unreliable_file, undefined, 'held items add to no total');
});
test('disposition filter: open includes stale items with history; accepted items leave the open list', () => {
  const { clients, A } = world(); const rA = { runId: 'rA', ruleVersion: 'rv1', report: clients[0].report };
  const f = A[0]; let l = [];
  l = appendDecision(l, makeDecision({ decisions: l, clientId: 'c-014', run: rA, input: { findingKey: findingKey(f), action: 'accept', reason: 'ok', by: 'J' }, at: NOW() }));
  const open = (cs) => buildQueue({ clients: cs, decisions: { 'c-014': l } }, { currency: 'EUR', lane: 'review', disposition: 'open' }).items;
  assert.equal(open(clients).filter((i) => i.clientId === 'c-014').length, 2, 'A2 and the listing item remain; A1 is accepted and gone');
  assert.ok(!open(clients).some((i) => i.findingKey === findingKey(f)));
  // re-run changes A1's money: it returns to the queue, marked stale, with its history
  const re = deepFreeze([{ ...clients[0], runId: 'rA2', report: mkReport(A.map((x) => (x.id === 'A1' ? { ...x, money: 9121 } : x))) }, clients[1]]);
  const back = open(re).find((i) => i.findingKey === findingKey(f)); assert.ok(back); assert.equal(back.stale, true); assert.equal(back.hasHistory, true); assert.equal(back.stage, 'in_review');
  const acc = buildQueue({ clients, decisions: { 'c-014': l } }, { currency: 'EUR', lane: 'review', disposition: 'accepted' }).items; assert.equal(acc.length, 1);
});
test('case stages: discovered -> in_review -> decided -> closed', () => {
  assert.equal(caseStage({ state: 'open', stale: false, notes: [] }), 'discovered');
  assert.equal(caseStage({ state: 'open', stale: false, notes: [{}] }), 'in_review');
  assert.equal(caseStage({ state: 'open', stale: true, notes: [] }), 'in_review');
  assert.equal(caseStage({ state: 'deferred', stale: false, notes: [] }), 'in_review');
  for (const s of ['accepted', 'dismissed', 'filed_outside']) assert.equal(caseStage({ state: s, stale: false, notes: [] }), 'decided');
  assert.equal(caseStage({ state: 'accepted', stale: false, notes: [] }, 'signed_off'), 'closed');
  assert.equal(caseStage({ state: 'deferred', stale: false, notes: [] }, 'signed_off'), 'in_review', 'a deferred item is never closed by a sign-off');
  assert.equal(caseStage({ state: 'accepted', stale: false, notes: [] }, 'invalidated'), 'decided');
});
test('a finding with an unknown claim state goes to the held lane with no value (fail closed, never guessed)', () => {
  const clients = deepFreeze([{ clientId: 'c1', periodId: 'p', runId: 'r', ruleVersion: 'v', report: mkReport([mkFinding({ id: 'U', claimState: 'mystery' })]) }]);
  assert.equal(buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'held' }).items[0].valueMinor, null);
});
