// NS slice 3 red-first: office reducers (signoff packagePlan, portfolio-queue, queueTotals, compare)
// and their views fail closed above 2^53-1. Synthetic Technical validation only.
// The RN2b reviewer's D1-CONSUMER-3/4/5 tests pin the same three reducers; these add flags, views and compare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { buildQueue, queueTotals } from '../../src/office/queue.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { compare } from '../../src/office/compare.js';
import { mkFinding, mkReport, NOW } from '../office/helpers.js';

const HUGE = [4503599627370497, 4503599627370497, 4503599627370497].map((m) => m / 100); // 2^52+1 minor each, sum 1.35e16 > 2^53 (synthetic)
const bigReport = () => mkReport(HUGE.map((m, i) => mkFinding({ id: 'H' + i, sku: 'H' + i, money: m, refs: [{ file: 0, line: i + 2 }], refsTotal: 1 })));

test('NS3-1 portfolio-queue totalsByCurrency: unsafe sum -> {minor:null,count,unsafe:true}, safe path untouched', () => {
  const rep = bigReport();
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: rep }] }], decisions: {} }, { currency: 'EUR' });
  const b = q.totalsByCurrency.EUR.claimable;
  assert.equal(b.minor, null); assert.equal(b.unsafe, true); assert.equal(b.count, 3);
  const safe = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport([mkFinding({ id: 'S1', money: 10, refs: [{ file: 0, line: 2 }] })]) }] }], decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(safe.totalsByCurrency.EUR.claimable, { minor: 1000, count: 1 });
});

test('NS3-2 queueTotals: unsafe sum -> null slot plus Unsafe flag, never a rounded Number', () => {
  const rep = bigReport();
  const q = buildQueue({ clients: [{ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: rep }], decisions: {} }, { currency: 'EUR', lane: 'review' });
  const t = queueTotals(q.items).EUR;
  assert.equal(t.claimable, null);
  assert.equal(t.claimableUnsafe, true);
  const safeQ = buildQueue({ clients: [{ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: mkReport([mkFinding({ id: 'S1', money: 5, refs: [{ file: 0, line: 2 }] })]) }], decisions: {} }, { currency: 'EUR', lane: 'review' });
  assert.deepEqual(queueTotals(safeQ.items), { EUR: { claimable: 500 } });
});

test('NS3-3 signoff packagePlan.totals: unsafe sum -> null slot plus Unsafe flag; safe shape unchanged', () => {
  const run = { runId: 'r1', ruleVersion: 'rv1', report: bigReport() };
  let list = [];
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'x', by: 'L' }, at: NOW(1) }));
  const t = packagePlan({ run, decisions: list }).totals.EUR;
  assert.equal(t.claimable, null);
  assert.equal(t.claimableUnsafe, true);
});

test('NS3-4 signoff-view renders the unavailable sentence, never 0.00 or blank', async () => {
  const { signoffView } = await import('../../web/office/signoff-view.js');
  const run = { runId: 'r1', ruleVersion: 'rv1', report: bigReport() };
  let list = [];
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'x', by: 'L' }, at: NOW(1) }));
  const v = signoffView({ client: { clientId: 'c1', label: 'L', periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: run.report }, decisions: list, signoffs: [] });
  const totalsRow = v.totals.find((r) => r.currency === 'EUR');
  assert.equal(totalsRow.claimable, UNSAFE_TOTAL_TEXT);
});

test('NS3-5 portfolio-view totals row shows the unavailable sentence for an unsafe bucket', async () => {
  const { portfolioView } = await import('../../web/office/portfolio-view.js');
  const rep = bigReport();
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: rep }] }], decisions: {} }, { currency: 'EUR' });
  const v = portfolioView({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: rep }] }], decisions: {} }, { currency: 'EUR' });
  const txt = JSON.stringify(v.totals);
  assert.match(txt, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(txt, /13510798888982140|1\.351079888898214/);
});

test('NS3-6 compare: a period total that crosses 2^53 is unavailable, and its delta is unavailable, never a Number', async () => {
  const a = bigReport();
  const b = mkReport([mkFinding({ id: 'S1', money: 5, refs: [{ file: 0, line: 2 }] })]);
  const c = compare(
    { periodId: 'A', ruleVersion: 'v', findings: a.findings },
    { periodId: 'B', ruleVersion: 'v', findings: b.findings },
  );
  const ta = c.periodTotals.a.EUR;
  assert.equal(ta.total, null); assert.equal(ta.unsafe, true);
  assert.equal(c.moneyDeltaMinorByCurrency.EUR, null);
  assert.equal(c.moneyDeltaUnsafeByCurrency.EUR, true);
});

test('NS3-7 compare-view prints the unavailable sentence for an unsafe delta, never a signed Number', async () => {
  const { compareView } = await import('../../web/office/compare-view.js');
  const a = bigReport();
  const b = mkReport([mkFinding({ id: 'S1', money: 5, refs: [{ file: 0, line: 2 }] })]);
  const c = compare(
    { periodId: 'A', ruleVersion: 'v', findings: a.findings },
    { periodId: 'B', ruleVersion: 'v', findings: b.findings },
  );
  const v = compareView(c);
  const txt = JSON.stringify(v.totals);
  assert.match(txt, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(txt, /135107988889821/);
});
