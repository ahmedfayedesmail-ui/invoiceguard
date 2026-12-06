// N2: pins the RN2 D2 behaviour in the three places that read a needs-review item's amount. SYNTHETIC data only.
// A needs_review finding that carries only extraMoney (the estimate field) has NO needs-review figure: it is listed without a number and nothing is added.
// Written after the fix; the red run was the pre-fix behaviour (value 5000 kind extraMoney in queue.js and portfolio-queue.js, valueMinor 5000 in the package plan).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue } from '../../src/office/queue.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { mkFinding, mkReport, deepFreeze, NOW } from '../office/helpers.js';

const F = () => [mkFinding({ id: 'NR', money: null, extraMoney: 50, claimState: 'needs_review' }), mkFinding({ id: 'NR2', money: 20, claimState: 'needs_review' })];
test('D2 queue.js: extraMoney on a needs-review item gets no value', () => {
  const clients = deepFreeze([{ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: mkReport(F()) }]);
  const q = buildQueue({ clients, decisions: {} }, { currency: 'EUR', lane: 'review' });
  assert.deepEqual(q.items.map((i) => [i.valueMinor, i.valueKind]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), [[2000, 'money'], [null, null]]);
});
test('D2 portfolio-queue.js: extraMoney on a needs-review item gets no value and is not added to the needs-review total', () => {
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport(F()) }] }], decisions: {} }, { currency: 'EUR' });
  const nr = q.ranked.find((r) => r.state === 'needs_review' && r.valueMinor === null); assert.ok(nr, 'the item is listed with no number'); assert.equal(q.ranked.filter((r) => r.valueKind === 'extraMoney').length, 0);
  assert.equal(q.totalsByCurrency.EUR?.needsReview?.minor ?? 0, 2000);
});
test('D2 signoff package plan: an accepted needs-review item with only extraMoney adds nothing to the package total', () => {
  const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport(F()) }); let list = [];
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: (await_key(f)), action: 'accept', reason: 'x', by: 'L' }, at: NOW(1) }));
  const p = packagePlan({ run, decisions: list }); assert.deepEqual(p.totals, { EUR: { needsReview: 2000 } }); assert.equal(p.included.find((x) => x.valueMinor === 5000), undefined);
});
import { findingKey as await_key } from '../../src/office/findings.js';
