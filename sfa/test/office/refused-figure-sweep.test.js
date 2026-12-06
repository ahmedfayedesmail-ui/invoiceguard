// The refused-figure sweep: the second class of refusal, which the RT trace did not cover. RT-1..RT-14 use a 1.005 EUR figure that toMinor
// cannot hold. These use a finding whose two money figures disagree (money 5, extraMoney 6): every reducer that used to read the raw money
// field with its own toMinor counted it as 5.00, while the report's own totals refused it (owner ruling 10:57 PM: a refused figure makes its
// currency total unavailable and is never counted). Each test below fails on the pre-sweep code (ad760bd's parent) and passes after it.
// FIXTURE CHANGE (parent ruling 12:10, Dec 6): figure.js (parent ruling 06:08) no longer refuses a claimable row because extraMoney differs from money, so the
// original money 5 / extraMoney 6 fixture stopped being refused and these tests stopped testing a refusal. TWO now carries money '5' (a string, which is
// still refused as "not a number"); SWB-1 and SWB-3 repeat the queue and trend checks with a sub-minor amount (1.005 EUR). Every money assertion is unchanged;
// only the reason wording in SW-4 and SW-9 follows the reason figure.js now gives.
// SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, queueTotals } from '../../src/office/queue.js';
import { buildPortfolioQueue, BAD_AMOUNT_TEXT } from '../../src/office/portfolio-queue.js';
import { clientTrend } from '../../src/office/portfolio.js';
import { packagePlan } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { compare } from '../../src/office/compare.js';
import { itemsFromPortfolio } from '../../src/office/attention-items.js';
import { proposeClosings } from '../../src/office/closing.js';
import { clientReportModel } from '../../src/package/client-report.js';
import { resolveTotals } from '../../src/report/totals.js';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport, NOW } from './helpers.js';

const TWO = () => mkReport([
  mkFinding({ id: 'OK', sku: 'OK', rule: 'D1', money: 10, claimState: 'claimable', refs: [{ file: 0, line: 2 }], refsTotal: 1 }),
  mkFinding({ id: 'TWO', sku: 'TWO', rule: 'D2', money: '5', claimState: 'claimable', refs: [{ file: 0, line: 3 }], refsTotal: 1 }),
]);
const client = (rep) => ({ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: rep });

test('SW-1 queue.js: a finding with two different amounts is refused, and the claimable sum is unavailable, never 10.00', () => {
  const q = buildQueue({ clients: [client(TWO())], decisions: {} }, { currency: 'EUR', lane: 'review' });
  const two = q.items.find((i) => i.findingKey === findingKey(TWO().findings[1]));
  assert.equal(two.valueMinor, null, 'the refused item carries no number');
  assert.equal(two.valueRefused, true, 'the refused item is marked');
  const t = queueTotals(q.items).EUR;
  assert.equal(t.claimable, null); assert.equal(t.claimableUnsafe, true);
});

test('SW-2 portfolio-queue.js: the refused item is set aside with the words and is in no total', () => {
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: TWO() }] }], decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(q.totalsByCurrency.EUR.claimable, { minor: 1000, count: 1 });
  const held = JSON.stringify(q.held ?? q);
  assert.ok(held.includes(BAD_AMOUNT_TEXT.slice(0, 40)), 'the refused item appears in the held list with the reason');
});

test('SW-3 portfolio.js: a refused figure makes that rule cell unavailable, never a smaller sum', () => {
  const t = clientTrend({ clientId: 'C', periods: [{ periodId: 'p', order: 1, state: 'clean', findings: TWO().findings }] });
  const row = t.rows[0];
  assert.equal(row.byCurrency.EUR.D1, 1000, 'the readable rule keeps its exact figure');
  assert.ok(!('D2' in row.byCurrency.EUR), 'the refused rule has no number');
  assert.ok(row.unsafeCells.some((u) => u.currency === 'EUR' && u.rule === 'D2'), 'the refused cell is flagged, not dropped in silence');
});

test('SW-4 signoff.js: a refused figure carries no number, a word beside it, and the package total is unavailable', () => {
  const run = { runId: 'r1', ruleVersion: 'rv1', report: TWO() }; let list = []; let i = 0;
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'r', by: 'J' }, at: NOW(i++) }));
  const p = packagePlan({ run, decisions: list });
  assert.equal(p.totals.EUR.claimable, null); assert.equal(p.totals.EUR.claimableUnsafe, true);
  const bad = p.included.find((x) => x.valueMinor == null);
  assert.match(bad.valueNote, /cannot be used as stored.*a money figure that is not a number/);
});

test('SW-5 attention-items.js: a refused amount is {minor:null, unsafe:true} with its currency, never 0 and never the stored 5.00', () => {
  const { items } = itemsFromPortfolio([{ clientId: 'C', periods: [{ periodId: 'p', order: 1, state: 'clean', report: TWO() }] }]);
  const amounts = items.map((x) => x.amount).sort((a, b) => String(a.minor).localeCompare(String(b.minor)));
  assert.deepEqual(amounts, [{ minor: 1000, currency: 'EUR' }, { minor: null, currency: 'EUR', unsafe: true }]);
});

test('SW-6 closing.js: the item value beside matched rows is null when the figure is refused, never 5.00', () => {
  const run = { runId: 'r', ruleVersion: 'v', report: mkReport([mkFinding({ id: 'T', sku: 'K', money: '5', claimState: 'claimable', currency: 'EUR' })]) };
  const f = run.report.findings[0];
  const reimbursements = { ok: true, rows: [{ file: 0, line: 2, sku: 'K', currency: 'EUR', amountTotal: 5, approvalDay: '2026-01-05', reimbursementId: 'R1' }] };
  const out = proposeClosings({ run, decisions: [], reimbursements, anchors: { [findingKey(f)]: '2026-01-01' } });
  assert.equal(out.length, 1, 'the proposal itself is still made from the loaded rows');
  assert.equal(out[0].findingValueMinor, null, 'the refused item value is not shown as a number');
});

test('SW-7 compare.js: a refused figure makes the period total and the delta unavailable, never a smaller number', () => {
  const P = (id, rep) => ({ periodId: id, findings: rep.findings, ruleVersion: 'rv1' });
  const c = compare(P('a', TWO()), P('b', mkReport([])));
  assert.equal(c.periodTotals.a.EUR.total, null); assert.equal(c.periodTotals.a.EUR.unsafe, true);
});

test('SW-8 workspace.js: a refused figure stores null (never 0, never 5.00) and the currency total is unavailable', async () => {
  const ws = newWs(); const a = ws.addClient('A');
  await ws.addPeriod(a, { label: '2026-10', report: TWO(), sources: [{ source: 'settlement', text: 'x\n' }], acceptDuplicates: true });
  const r = ws.list().find((x) => x.id === a);
  assert.deepEqual(r.open.map((o) => o.minor).sort(), [1000, null]);
  assert.ok(r.open.every((o) => o.minor !== 0));
  assert.deepEqual(r.byCurrency.EUR.claimable, { minor: null, count: 2, unsafe: true });
});

test('SW-9 package client-report.js: the amount cell says why in words, never prints the refused 5.00', () => {
  const book = { all: () => [], byFile: () => null, resolve: () => null, entries: [] };
  const rep = TWO();
  const m = clientReportModel(rep, { totals: resolveTotals(rep), book, generatedAt: '2026-12-02T00:00:00Z', meta: { clientRef: 'C1', period: 'P1', grade: 'full' } });
  const rows = m.groups.flatMap((g) => g.rows); const bad = rows.find((r) => r.sku === 'TWO');
  assert.match(bad.amount, /no amount is given: a money figure that is not a number/);
  assert.doesNotMatch(bad.amount, /5\.00|0\.00/);
});

const SUB = () => mkReport([
  mkFinding({ id: 'OK', sku: 'OK', rule: 'D1', money: 10, claimState: 'claimable', refs: [{ file: 0, line: 2 }], refsTotal: 1 }),
  mkFinding({ id: 'SUB', sku: 'SUB', rule: 'D2', money: 1.005, claimState: 'claimable', refs: [{ file: 0, line: 3 }], refsTotal: 1 }),
]);
test('SWB-1 queue.js: a sub-minor amount is refused and the claimable sum is unavailable, never 10.00', () => {
  const q = buildQueue({ clients: [client(SUB())], decisions: {} }, { currency: 'EUR', lane: 'review' });
  const sub = q.items.find((i) => i.findingKey === findingKey(SUB().findings[1]));
  assert.equal(sub.valueMinor, null); assert.equal(sub.valueRefused, true);
  const t = queueTotals(q.items).EUR; assert.equal(t.claimable, null); assert.equal(t.claimableUnsafe, true);
});
test('SWB-3 portfolio.js: a sub-minor amount makes that rule cell unavailable, never a smaller sum', () => {
  const row = clientTrend({ clientId: 'C', periods: [{ periodId: 'p', order: 1, state: 'clean', findings: SUB().findings }] }).rows[0];
  assert.equal(row.byCurrency.EUR.D1, 1000); assert.ok(!('D2' in row.byCurrency.EUR), 'the refused rule has no number');
  assert.ok(row.unsafeCells.some((u) => u.currency === 'EUR' && u.rule === 'D2'));
});
