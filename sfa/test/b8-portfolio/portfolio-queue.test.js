// B8 portfolio queue: behaviour tests. SYNTHETIC data only. Red-first: written before src/office/portfolio-queue.js.
// The contract under test (a proposal to the integration lead):
//   buildPortfolioQueue({ clients, decisions?, clockFor? }, { currency? } )
//   clients: [{ clientId, label?, periods: [{ periodId, label?, runId, ruleVersion, snapshot: 'full'|'pruned', prunedReason?, report }] }]
//   decisions: { [clientId]: Decision[] }   (the office store shape)
//   clockFor:  ({ clientId, periodId, findingKey, state }) => claim-clock result | null   (optional)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPortfolioQueue, SORT_KEY_TEXT, WINDOW_NOT_VERIFIED_TEXT } from '../../src/office/portfolio-queue.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { claimClock } from '../../src/office/claim-clock.js';
import { createStore, recordDecision, createLocalStore } from '../../src/office/store.js';
import { toMinor } from '../../src/report/money.js';
import { mkFinding, mkReport, deepFreeze, NOW } from '../office/helpers.js';

const VERIFIED_WINDOW = { market: 'ES', days: 45, sourceId: 'syn.test', source: ['https:', '', 'example.invalid', 'synthetic-test-window'].join('/'), status: 'official-read', reviewedOn: '2026-12-01' };

function mkPeriod(over = {}) { return { periodId: '2026-10', label: '2026-10', runId: 'run-1', ruleVersion: 'rv1', snapshot: 'full', report: mkReport([]), ...over }; }
function mkClient(over = {}) { return { clientId: 'C-001', label: 'Acme (synthetic)', periods: [mkPeriod()], ...over }; }

function world() {
  // Two clients, three periods between them, every lane and two currencies represented.
  const a1 = mkFinding({ id: 'A1', money: 500, claimState: 'claimable' }); // older period, smaller
  const a2 = mkFinding({ id: 'A2', money: 9120, claimState: 'claimable' }); // latest period, largest claimable
  const a3 = mkFinding({ id: 'A3', money: 7400, claimState: 'needs_review', reasons: [{ code: 'X', text: 'One condition needs a person.' }] });
  const a4 = mkFinding({ id: 'A4', money: null, extraMoney: 900, claimState: 'estimate_only', rule: 'D9' });
  const a5 = mkFinding({ id: 'A5', money: 60, claimState: 'unreliable_file' });
  const a6 = mkFinding({ id: 'A6', money: null, claimState: 'listing_only', currency: null });
  const b1 = mkFinding({ id: 'B1', money: 8000, claimState: 'claimable' });
  const b2 = mkFinding({ id: 'B2', money: 50, claimState: 'claimable', currency: 'GBP' });
  const cA = mkClient({
    clientId: 'C-014', label: 'Acme (synthetic)',
    periods: [mkPeriod({ periodId: '2026-08', label: '2026-08', runId: 'rA0', report: mkReport([a1]) }), mkPeriod({ periodId: '2026-10', label: '2026-10', runId: 'rA1', report: mkReport([a2, a3, a4, a5, a6]) })],
  });
  const cB = mkClient({ clientId: 'C-007', label: 'Bolt (synthetic)', periods: [mkPeriod({ periodId: '2026-10', label: '2026-10', runId: 'rB1', report: mkReport([b1, b2]) })] });
  const cC = mkClient({ clientId: 'C-031', label: 'Cato (synthetic)', periods: [mkPeriod({ periodId: '2026-09', label: '2026-09', runId: 'rC1', snapshot: 'pruned', prunedReason: 'retention: only the latest 3 periods are kept in full', report: null })] });
  const clients = deepFreeze([cA, cB, cC]);
  return { clients, findings: { a1, a2, a3, a4, a5, a6, b1, b2 } };
}

test('portfolio: one ranked list across all clients and all periods, claimable group first by money, then needs-review', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(q.ranked.map((r) => [r.state, r.valueMinor]), [
    ['claimable', 912000], ['claimable', 800000], ['claimable', 50000], // claimable first, largest first, across clients and periods
    ['needs_review', 740000], // needs-review never ranks above a claimable item
    ['listing_only', null], // no amount: last
  ]);
  assert.deepEqual(q.ranked.map((r) => [r.clientId, r.periodId]).slice(0, 4), [['C-014', '2026-10'], ['C-007', '2026-10'], ['C-014', '2026-08'], ['C-014', '2026-10']]);
});

test('portfolio: every ranked row names client, period, rule, rows and state', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  for (const r of q.ranked) {
    assert.ok(r.clientId && typeof r.clientLabel === 'string', 'client named');
    assert.ok(r.periodId, 'period named');
    assert.ok(typeof r.rule === 'string' && r.rule, 'rule named');
    assert.ok(Number.isInteger(r.refsTotal) && r.refsTotal >= 0, 'rows named');
    assert.ok(typeof r.state === 'string' && typeof r.stateText === 'string' && r.stateText, 'state named in words');
  }
});

test('portfolio: the sort key is stated in plain words and names the currency separation', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  assert.equal(q.sortKey, SORT_KEY_TEXT);
  assert.match(q.sortKey, /largest first/i);
  assert.match(q.sortKey, /client/i);
  assert.ok(!/ owes|owed by amazon|recover /i.test(q.sortKey), 'no verdict words in the sort key');
});

test('portfolio: estimates are a separate list, never in the ranked queue, never in claimable totals', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  assert.ok(q.ranked.every((r) => r.state !== 'estimate_only'));
  assert.deepEqual(q.estimates.map((r) => [r.state, r.valueMinor, r.valueKind]), [['estimate_only', 90000, 'extraMoney']]);
  assert.equal(q.totalsByCurrency.EUR.claimable.minor, 912000 + 800000 + 50000);
  assert.equal(q.totalsByCurrency.EUR.estimate.minor, 90000);
  assert.ok(!('estimate' in q.totalsByCurrency.EUR.claimable), 'claimable total carries no estimate part');
});

test('portfolio: held and unknown items are listed separately with the reason and no amount; pruned periods are listed, not dropped', () => {
  const { clients } = world();
  const weird = mkFinding({ id: 'W1', money: 5, claimState: 'something_new' });
  const cs = deepFreeze([...clients.slice(0, 2), clients[2], mkClient({ clientId: 'C-099', periods: [mkPeriod({ runId: 'rW', report: mkReport([weird]) })] })]);
  const q = buildPortfolioQueue({ clients: cs, decisions: {} }, { currency: 'EUR' });
  const held = q.held;
  const unreliable = held.find((h) => h.state === 'unreliable_file');
  assert.ok(unreliable); assert.match(unreliable.reason, /does not add up|not counted/i); assert.equal(unreliable.valueMinor, null);
  const unknown = held.find((h) => h.state === 'something_new');
  assert.ok(unknown, 'an unrecognised state is held, not ranked'); assert.match(unknown.reason, /not recognised/i); assert.equal(unknown.valueMinor, null);
  const pruned = held.find((h) => h.kind === 'period');
  assert.ok(pruned, 'a pruned period is listed'); assert.equal(pruned.clientId, 'C-031'); assert.match(pruned.reason, /pruned|summary only/i); assert.equal(pruned.valueMinor, null);
  assert.ok(q.ranked.every((r) => r.state !== 'unreliable_file' && r.state !== 'something_new'));
});

test('portfolio: per currency, never summed across currencies', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(Object.keys(q.totalsByCurrency).sort(), ['EUR', 'GBP']);
  assert.equal(q.totalsByCurrency.GBP.claimable.minor, 5000);
  assert.ok(q.ranked.every((r) => r.currency === 'EUR' || r.currency === null), 'the EUR list shows EUR and no-currency rows only');
  assert.equal(q.otherCurrencies.GBP, 1);
  const g = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'GBP' });
  assert.deepEqual(g.ranked.map((r) => r.currency).filter((c) => c === 'GBP'), ['GBP'], 'the GBP view lists the GBP item (plus any no-currency rows)');
  assert.ok(!('total' in q) && !('grandTotal' in q), 'no cross-currency figure exists to be mistaken for a total');
});

test('portfolio: claim-by clock shows a date only from a verified clock; unverified means no date and no day count', () => {
  const { clients } = world();
  const clocks = new Map(); // findingKey -> claim-clock result, built by the real claim-clock module
  for (const c of clients) for (const p of c.periods) {
    if (p.snapshot !== 'full') continue;
    for (const f of p.report.findings) {
      const verified = c.clientId === 'C-014';
      clocks.set(findingKey(f), claimClock({ market: 'ES', window: verified ? VERIFIED_WINDOW : { market: 'ES', days: 45 }, anchorDay: '2026-10-01', asOf: '2026-12-01' }));
    }
  }
  const q = buildPortfolioQueue({ clients, decisions: {}, clockFor: (r) => clocks.get(r.findingKey) ?? null }, { currency: 'EUR' });
  const withDate = q.ranked.filter((r) => r.clock?.verified);
  assert.ok(withDate.length >= 2, 'verified clocks attach to claimable and needs-review rows');
  for (const r of withDate) { assert.match(r.clock.deadlineDay, /^\d{4}-\d{2}-\d{2}$/); assert.ok(Number.isInteger(r.clock.daysLeft)); assert.ok(!/days left/i.test(r.clock.text)); }
  assert.ok(q.ranked.find((r) => r.state === 'listing_only').clock === null, 'a no-amount listing carries no clock at all');
  const unverified = q.ranked.filter((r) => r.clock && !r.clock.verified);
  assert.ok(unverified.length >= 1, 'C-007 items have no verified window');
  for (const r of unverified) {
    assert.equal(r.clock.deadlineDay, undefined); assert.equal(r.clock.daysLeft, undefined);
    assert.equal(r.clock.text, WINDOW_NOT_VERIFIED_TEXT); assert.match(r.clock.text, /window not verified/i); assert.ok(!/\d{4}-\d{2}-\d{2}/.test(r.clock.text));
  }
});

test('portfolio: a hostile or broken clock result can never leak a date into an unverified row', () => {
  const { clients } = world();
  // a clockFor that lies: status not_verified but carries date fields anyway
  const evil = () => ({ status: 'not_verified', deadlineDay: '2027-01-15', daysLeft: 44, text: 'window not verified' });
  const q = buildPortfolioQueue({ clients, decisions: {}, clockFor: evil }, { currency: 'EUR' });
  for (const r of q.ranked) { if (r.clock === null) continue; assert.equal(r.clock.verified, false); assert.equal(r.clock.deadlineDay, undefined); assert.equal(r.clock.daysLeft, undefined); }
  // no clockFor at all: every row is "window not verified", no date anywhere
  const q2 = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  for (const r of q2.ranked) { if (r.clock === null) continue; assert.equal(r.clock.verified, false); assert.equal(r.clock.deadlineDay, undefined); assert.equal(r.clock.text, WINDOW_NOT_VERIFIED_TEXT); }
});

test('portfolio: items with a decision leave the queue and stay in the log; deferred stays, marked; a stale decision returns', () => {
  const { clients, findings } = world();
  const cA = clients[0]; const run = (p) => ({ runId: p.runId, ruleVersion: p.ruleVersion, report: p.report });
  const latest = cA.periods[1];
  let store = createLocalStore();
  const decide = (p, f, action, extra = {}) => { store = recordDecision(store, { clientId: cA.clientId, periodId: p.periodId, run: run(p), input: { findingKey: findingKey(f), action, reason: 'synthetic reason', by: 'J', ...extra }, at: NOW(store.log.length) }); };
  decide(latest, findings.a2, 'dismiss');
  decide(latest, findings.a4, 'mark_filed_outside');
  decide(latest, findings.a3, 'defer');
  decide(latest, findings.a5, 'close_reimbursed', { matchedRows: [{ file: 0, line: 99, reimbursementId: 'SYN', approvalDay: '2026-12-01', amountMinor: 100, unit: 'EUR' }] });
  const logBefore = store.log.length;
  const q = buildPortfolioQueue({ clients, decisions: store.decisions }, { currency: 'EUR' });
  const keys = q.ranked.map((r) => r.findingKey);
  assert.ok(!keys.includes(findingKey(findings.a2)), 'dismissed leaves the queue');
  assert.ok(!q.estimates.some((r) => r.findingKey === findingKey(findings.a4)), 'filed-outside leaves the estimates list');
  assert.ok(q.estimates.length === 0, 'no estimates remain open');
  const deferred = q.ranked.find((r) => r.findingKey === findingKey(findings.a3));
  assert.ok(deferred, 'deferred stays in the queue'); assert.equal(deferred.disposition, 'deferred');
  assert.deepEqual(q.decidedCounts, { accepted: 0, dismissed: 1, filed_outside: 1, closed_reimbursed: 0 }, 'decided items are counted where they went (a close on a held item does not move it)');
  assert.equal(store.log.length, logBefore, 'building the queue writes nothing');
  assert.equal(store.log.filter((e) => e.event === 'decision').length, 4, 'every decision stays in the log');
  // totals shrink exactly by the dismissed claimable amount; the filed-outside estimate leaves the estimate total
  assert.equal(q.totalsByCurrency.EUR.claimable.minor, 800000 + 50000);
  assert.equal(q.totalsByCurrency.EUR.estimate.minor, 0);
  // a re-run that changes A2's money makes its decision stale: the item returns to the queue
  const rerun = deepFreeze(clients.map((c) => (c.clientId !== 'C-014' ? c : { ...c, periods: c.periods.map((p) => (p.periodId !== '2026-10' ? p : { ...p, runId: 'rA2', report: mkReport(p.report.findings.map((f) => (f.id === 'A2' ? { ...f, money: 9121 } : f))) })) })));
  const q2 = buildPortfolioQueue({ clients: rerun, decisions: store.decisions }, { currency: 'EUR' });
  const back = q2.ranked.find((r) => r.findingKey === findingKey(findings.a2));
  assert.ok(back, 'changed numbers bring the item back'); assert.equal(back.stale, true); assert.equal(back.disposition, 'open');
});

test('portfolio: accepted items also leave the queue (decided work), counted separately', () => {
  const { clients, findings } = world();
  const cA = clients[0]; const latest = cA.periods[1];
  const run = { runId: latest.runId, ruleVersion: latest.ruleVersion, report: latest.report };
  let list = [];
  list = appendDecision(list, makeDecision({ decisions: list, clientId: 'C-014', run, input: { findingKey: findingKey(findings.a2), action: 'accept', reason: 'reviewed', by: 'J' }, at: NOW() }));
  const q = buildPortfolioQueue({ clients, decisions: { 'C-014': list } }, { currency: 'EUR' });
  assert.ok(!q.ranked.some((r) => r.findingKey === findingKey(findings.a2)));
  assert.equal(q.decidedCounts.accepted, 1);
});

test('portfolio: ambiguous findings (duplicate identity in one run) are held with a reason, never silently picked', () => {
  const f = mkFinding({ id: 'DUP', money: 100, claimState: 'claimable' });
  const c = mkClient({ periods: [mkPeriod({ report: mkReport([f, f]) })] }); // same object twice: same key
  const q = buildPortfolioQueue({ clients: deepFreeze([c]), decisions: {} }, { currency: 'EUR' });
  assert.equal(q.ranked.length, 0);
  assert.equal(q.held.filter((h) => h.kind === 'finding').length, 2, 'both copies are listed');
  assert.match(q.held[0].reason, /more than once|ambiguous/i);
});

test('portfolio: completeness, nothing silently dropped, stated on the result', () => {
  const { clients } = world();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  const placed = q.completeness.ranked + q.completeness.estimates + q.completeness.heldFindings + q.completeness.decided;
  assert.equal(placed, q.completeness.findings, 'every finding in every full period lands in exactly one place');
  assert.equal(q.completeness.findings, 8);
  assert.equal(q.completeness.prunedPeriods, 1);
});
