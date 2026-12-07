// Item 3 trace: a claimable figure of 1.005 EUR (not exact in minor units) beside an exact 10 EUR, through each reducer.
// Rule: a refused figure makes a total unknown or is named in words. It never lowers a total and never reads as 0. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, queueTotals } from '../../src/office/queue.js';
import { buildPortfolioQueue, BAD_AMOUNT_TEXT } from '../../src/office/portfolio-queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { compare } from '../../src/office/compare.js';
import { preflight } from '../../src/report/integrity.js';
import { keyOf } from '../../src/report/text.js';
import { mkFinding, mkReport, NOW } from './helpers.js';

const mk = () => mkReport([mkFinding({ id: 'OK', sku: 'OK', money: 10, refs: [{ file: 0, line: 2 }], refsTotal: 1 }), mkFinding({ id: 'BAD', sku: 'BAD', money: 1.005, refs: [{ file: 0, line: 3 }], refsTotal: 1 })]);
const client = (rep) => ({ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: rep });

test('RT-1 queue.js queueTotals: a refused figure makes the claimable sum unknown (null plus flag), not 1000', () => {
  const q = buildQueue({ clients: [client(mk())], decisions: {} }, { currency: 'EUR', lane: 'review' });
  const t = queueTotals(q.items).EUR;
  assert.equal(t.claimable, null); assert.equal(t.claimableUnsafe, true);
  assert.ok(q.items.some((i) => i.valueRefused === true), 'the refused item is marked');
});
test('RT-2 portfolio-queue.js: a refused figure is set aside with the words, and is in no total', () => {
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mk() }] }], decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(q.totalsByCurrency.EUR.claimable, { minor: 1000, count: 1 });
  const held = JSON.stringify(q.held ?? q);
  assert.ok(held.includes(BAD_AMOUNT_TEXT.slice(0, 40)), 'the refused item must appear in the held list with the reason');
});
test('RT-3 signoff.js packagePlan: an accepted refused figure makes the package total unknown, not 1000', () => {
  const run = { runId: 'r1', ruleVersion: 'rv1', report: mk() }; let list = []; let i = 0;
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'r', by: 'J' }, at: NOW(i++) }));
  const p = packagePlan({ run, decisions: list });
  assert.equal(p.totals.EUR.claimable, null); assert.equal(p.totals.EUR.claimableUnsafe, true);
});
test('RT-4 compare.js: a refused figure makes the period total and the delta unknown, not a smaller number', () => {
  const P = (id, rep) => ({ periodId: id, findings: rep.findings, ruleVersion: 'rv1' });
  const c = compare(P('a', mk()), P('b', mkReport([])));
  assert.equal(c.periodTotals.a.EUR.total, null); assert.equal(c.periodTotals.a.EUR.unsafe, true);
  assert.equal(c.moneyDeltaMinorByCurrency.EUR, null); assert.equal(c.moneyDeltaUnsafeByCurrency.EUR, true);
});
test('RT-5 integrity.js preflight: a refused claimable figure is a FATAL issue, the export stops', () => {
  const rep = mkReport([mkFinding({ id: 'BAD', sku: 'BAD', money: 1.005, claimState: 'claimable', refs: [{ file: 0, line: 3 }], refsTotal: 1 })]);
  let out; try { out = preflight(rep, null, {}); } catch (e) { out = e; }
  assert.match(JSON.stringify(out?.issues ?? out), /MONEY_NOT_IN_MINOR_UNITS/);
});
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';
import { clientReportModel } from '../../src/package/client-report.js';
const cl = () => mkReport([mkFinding({ id: 'OK', sku: 'OK', money: 10, claimState: 'claimable', refs: [] }), mkFinding({ id: 'BAD', sku: 'BAD', money: 1.005, claimState: 'claimable', refs: [] })]);
test('RT-6 totals.js deriveTotals: a refused claimable figure is listed in excluded with its own currency, refused:true, minor null and the EUR claimable total is unavailable, never the exact 10 EUR alone (parent ruling 10:57 PM)', () => {
  const t = deriveTotals(cl());
  assert.equal(t.byCurrency.EUR.claimable.minor, null); assert.equal(t.byCurrency.EUR.claimable.unsafe, true); assert.notEqual(t.byCurrency.EUR.claimable.minor, 1000);
  assert.deepEqual(t.excluded.map((e) => [e.id, e.currency, e.minor, e.refused]), [['BAD', 'EUR', null, true]]);
});
test('RT-7 package client-report.js: a refused figure reads as a plain sentence in the amount cell, never blank and never 0', () => {
  const book = { all: () => [], byFile: () => null, entries: [] };
  const rep = cl(); const m = clientReportModel(rep, { totals: resolveTotals(rep), book, generatedAt: '2026-12-02T00:00:00Z', meta: { clientRef: 'C1', period: 'P1', grade: 'full' } });
  const rows = m.groups.flatMap((g) => g.rows); const bad = rows.find((r) => /BAD/.test(r.sku));
  assert.match(bad.amount, /cannot be stated exactly \(EUR\), so no amount is given/);
  assert.doesNotMatch(bad.amount, /minor|0\.00/);
});
import { reportJson } from '../../src/report/report-json.js';
test('RT-8 report-json.js / reproduce.js: a refused figure has moneyMinor null beside the stored amount and is listed in totals.excluded, with the EUR claimable total unavailable (parent ruling 10:57 PM)', () => {
  const j = reportJson(cl(), { generatedAt: '2026-12-02T00:00:00Z' });
  // The client file names a finding by finding_key and carries no engine id (F1), so the same two findings are located by
  // the key of the id they had in memory: this test is about the figure, not about the name.
  assert.deepEqual(j.findings.map((f) => [f.finding_key, f.moneyMinor]), [[keyOf('OK'), 1000], [keyOf('BAD'), null]]);
  // totals.excluded keeps its entry under `id`, and the scrub only rewrites an id in the engine's grammar; these synthetic ids
  // ('OK', 'BAD') are not in it, so the entry still names the finding by that id.
  assert.ok(j.totals.excluded.some((e) => e.id === 'BAD' && e.refused === true));
  const c = j.totals.byCurrency.EUR.claimable; assert.equal(c.minor, null); assert.equal(c.unsafe, true); assert.notEqual(c.minor, 1000);
});
import { itemsFromPortfolio } from '../../src/office/attention-items.js';
import { newWs } from '../b2-workspace/fixtures.js';
test('RT-10 signoff.js included[].valueMinor: a refused figure carries a word beside the null, and the package total is unavailable', () => {
  const run = { runId: 'r1', ruleVersion: 'rv1', report: mk() }; let list = []; let i = 0;
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'r', by: 'J' }, at: NOW(i++) }));
  const p = packagePlan({ run, decisions: list });
  const bad = p.included.find((x) => x.valueMinor == null); const ok = p.included.find((x) => x.valueMinor === 1000);
  assert.match(bad.valueNote, /not exact in whole minor units, so no amount is given/); assert.equal(Object.hasOwn(ok, 'valueNote'), false);
});
test('RT-11 workspace.js:285/:341: a refused figure stores minor null (never 0) in the open list and the client currency total is unavailable', async () => {
  const ws = newWs(); const a = ws.addClient('A');
  const rep = mkReport([mkFinding({ id: 'OK', sku: 'OK', money: 10, claimState: 'claimable', refs: [] }), mkFinding({ id: 'BAD', sku: 'BAD', money: 1.005, claimState: 'claimable', refs: [] })]);
  await ws.addPeriod(a, { label: '2026-10', report: rep, sources: [{ source: 'settlement', text: 'x\n' }], acceptDuplicates: true });
  const r = ws.list().find((x) => x.id === a);
  assert.deepEqual(r.open.map((o) => o.minor).sort(), [1000, null]); assert.ok(r.open.every((o) => o.minor !== 0));
  assert.deepEqual(r.byCurrency.EUR.claimable, { minor: null, count: 2, unsafe: true });
});
test('RT-12 attention-items.js:167: a refused amount becomes {minor:null, unsafe:true} with its currency, never 0 and never absent', () => {
  const { items } = itemsFromPortfolio([{ clientId: 'C', periods: [{ periodId: 'p', order: 1, state: 'clean', report: mk() }] }]);
  const amounts = items.map((x) => x.amount).sort((p, q) => String(p.minor).localeCompare(String(q.minor)));
  assert.deepEqual(amounts, [{ minor: 1000, currency: 'EUR' }, { minor: null, currency: 'EUR', unsafe: true }]);
});
test('RT-13 compare.js levelOf:39: a refused per-unit level is said in words on the removed entry, not left as a bare removal', () => {
  const A = { periodId: 'a', ruleVersion: 'rv1', findings: [mkFinding({ id: 'L', sku: 'L', rule: 'D1', newPerUnit: 3.005, money: 10 })] };
  const c = compare(A, { periodId: 'b', ruleVersion: 'rv1', findings: [] });
  assert.equal(c.removed.length, 1); assert.equal(c.removed[0].levelNotComparable, true); assert.match(c.removed[0].text, /per-unit level is not an exact amount/);
});
import { settlementChecks } from '../../src/report/settlement-check.js';
import { settlementText } from '../b2-workspace/r1-fp-helper.js';
test('RT-14 settlement-check.js:227,249-251: one line with a sub-minor amount (-2.255) means no sum and no tie result, said in words; the exact twin ties', async () => {
  const L = (n, amount) => ({ orderId: '111-' + n, orderItemCode: 'I' + n, shipmentId: 'S', sku: 'K', amountType: 'ItemFees', desc: 'Commission', amount, qty: 1, day: '2026-01-05' });
  const good = settlementText({ rows: [L(1, -1.5), L(2, -2.25)] });
  const g = (await settlementChecks({ files: [{ text: good }] }))[0];
  assert.equal(g.ties.status, 'yes'); assert.equal(g.ties.computedMinor, -375);
  const b = (await settlementChecks({ files: [{ text: good.replace('-2.25', '-2.255') }] }))[0];
  assert.equal(b.ties.status, 'unknown'); assert.equal(b.ties.computedMinor, null); assert.equal(b.ties.diffMinor, null);
  assert.deepEqual(b.categories.map((c) => [c.minor, c.unsafe]), [[null, true]]); assert.deepEqual(g.categories.map((c) => [c.minor, c.unsafe === true]), [[-375, false]]);
  assert.match(b.ties.reason, /more decimal places than their currency's smallest unit, so no exact sum exists and nothing was compared/);
});
