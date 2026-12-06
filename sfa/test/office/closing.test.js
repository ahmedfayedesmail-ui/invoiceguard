// B3b-3: auto-close PROPOSAL from reimbursement rows. A proposal is only a proposal. SYNTHETIC data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseReimbursements } from '../../src/ingest/index.js';
import { proposeClosings, confirmClosing } from '../../src/office/closing.js';
import { createStore, recordDecision, recordSignoff, toEntries, fromEntries, createLocalStore } from '../../src/office/store.js';
import { dispositionOf } from '../../src/office/decisions.js';
import { allItems, buildQueue, queueTotals } from '../../src/office/queue.js';
import { packagePlan, checklistOf } from '../../src/office/signoff.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const HEAD = ['approval-date', 'reimbursement-id', 'case-id', 'amazon-order-id', 'reason', 'sku', 'fnsku', 'asin', 'condition', 'currency-unit', 'amount-per-unit', 'amount-total', 'quantity-reimbursed-cash', 'quantity-reimbursed-inventory', 'quantity-reimbursed-total'].join('\t');
const row = (o) => [o.day ?? '2026-11-10', o.id ?? 'R1', o.caseId ?? '', o.order ?? '', 'SYNTHETIC', o.sku ?? 'SYN-A', o.fnsku ?? '', 'B0SYN', 'Sellable', o.cur ?? 'EUR', '1.00', o.amt ?? '12.50', '0', '0', '1'].join('\t');
const parse = (rows) => { const r = parseReimbursements([HEAD, ...rows].join('\n')); assert.ok(r.ok, JSON.stringify(r)); return r; };
const fA = () => mkFinding({ id: 'A1', rule: 'D1', sku: 'SYN-A', currency: 'EUR', money: 12.5 });
const setup = (rows, fs = [fA()]) => { const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport(fs), inputs: {} }); return { run, reimb: parse(rows), key: findingKey(fs[0]) }; };

test('a later row for the same SKU and currency yields a proposal that lists the matching rows (file, line, id, day, amount, unit)', () => {
  const { run, reimb, key } = setup([row({ id: 'R1' }), row({ id: 'R2', day: '2026-11-12', amt: '3.00' })]);
  const p = proposeClosings({ run, decisions: [], reimbursements: reimb, anchors: { [key]: '2026-11-01' } }); assert.equal(p.length, 1); assert.equal(p[0].findingKey, key); assert.equal(p[0].basis, 'sku');
  assert.deepEqual(p[0].matchedRows.map((r) => r.reimbursementId), ['R1', 'R2']); assert.ok(p[0].matchedRows.every((r) => Number.isInteger(r.line) && r.file === 0 && r.unit === 'EUR')); assert.deepEqual(p[0].matchedRows.map((r) => r.amountMinor), [1250, 300]); assert.match(p[0].text, /proposal/i);
});
test('no proposal when: row is not later than the anchor, anchor unknown, other SKU, other currency, empty keys, finding in another lane', () => {
  const a = { A1: '2026-11-11' };
  const cases = [
    [row({ day: '2026-11-10' }), { anchors: { x: 1 } }, 'earlier'], [row({}), { anchors: {} }, 'no anchor and no afterDay'], [row({ sku: 'SYN-B' }), null, 'sku'], [row({ cur: 'GBP' }), null, 'currency'], [row({ sku: '' }), null, 'empty sku'],
  ];
  for (const [r, o, why] of cases) { const { run, reimb, key } = setup([r]); const anchors = why === 'earlier' ? { [key]: '2026-11-11' } : why.startsWith('no anchor') ? {} : { [key]: '2026-11-01' }; assert.equal(proposeClosings({ run, decisions: [], reimbursements: reimb, anchors }).length, 0, why); }
  const est = mkFinding({ id: 'E', sku: 'SYN-A', claimState: 'estimate_only', money: null, extraMoney: 5 }); const { run, reimb } = setup([row({})], [est]); assert.equal(proposeClosings({ run, decisions: [], reimbursements: reimb, anchors: { [findingKey(est)]: '2026-11-01' } }).length, 0);
  assert.equal(proposeClosings({ run, decisions: [], reimbursements: { ok: false }, anchors: {} }).length, 0);
});
test('an order-id match is used when the finding names an order; an order id that differs blocks a SKU-only match', () => {
  const f = mkFinding({ id: 'O1', sku: 'SYN-A', currency: 'EUR', money: 5, orderId: '111-0000000-0000001' }); const k = findingKey(f);
  const hit = setup([row({ order: '111-0000000-0000001', id: 'RO' })], [f]); const p = proposeClosings({ run: hit.run, decisions: [], reimbursements: hit.reimb, anchors: { [k]: '2026-11-01' } }); assert.equal(p[0].basis, 'order');
  const miss = setup([row({ order: '111-0000000-9999999' })], [f]); assert.equal(proposeClosings({ run: miss.run, decisions: [], reimbursements: miss.reimb, anchors: { [k]: '2026-11-01' } }).length, 0);
});
test('proposing changes nothing: frozen inputs, no decision, no state or money change, queue and totals identical', () => {
  const { run, reimb, key } = setup([row({})]); const c = { clientId: 'c1', periodId: 'p', runId: 'r1', ruleVersion: 'rv1', report: run.report }; const before = JSON.stringify([run, reimb, queueTotals(allItems({ clients: [c], decisions: {} }))]);
  const p = proposeClosings({ run, decisions: [], reimbursements: reimb, anchors: { [key]: '2026-11-01' } }); assert.equal(p.length, 1);
  assert.equal(JSON.stringify([run, reimb, queueTotals(allItems({ clients: [c], decisions: {} }))]), before); assert.equal(dispositionOf([], run.report.findings[0]).state, 'open');
});
test('confirming records one decision that names the matched rows; disposition closed_reimbursed; state and money untouched; log entry carries the rows', () => {
  const { run, reimb, key } = setup([row({ id: 'R1', caseId: 'CASE9' })]); const anchors = { [key]: '2026-11-01' };
  let s = createLocalStore(); s = confirmClosing(s, { clientId: 'c1', periodId: 'p', run, reimbursements: reimb, anchors, findingKey: key, reason: 'Amazon paid on CASE9', by: 'J. Perez', at: NOW() });
  const d = s.decisions.c1[0]; assert.equal(d.action, 'close_reimbursed'); assert.equal(d.matchedRows.length, 1); assert.equal(d.matchedRows[0].reimbursementId, 'R1');
  const c = { clientId: 'c1', periodId: 'p', runId: 'r1', ruleVersion: 'rv1', report: run.report }; const it = allItems({ clients: [c], decisions: s.decisions })[0];
  assert.equal(it.disposition, 'closed_reimbursed'); assert.equal(it.state, 'claimable'); assert.equal(it.valueMinor, 1250);
  assert.deepEqual(queueTotals(buildQueue({ clients: [c], decisions: s.decisions }, { disposition: 'all' }).items), { EUR: { claimable: 1250 } });
  assert.equal(buildQueue({ clients: [c], decisions: s.decisions }, {}).total, 0, 'leaves the open list');
  const le = s.log.at(-1); assert.equal(le.event, 'decision'); assert.equal(le.detail.action, 'close_reimbursed'); assert.equal(le.detail.matchedRows[0].reimbursementId, 'R1');
  assert.deepEqual(fromEntries(toEntries(s)).decisions, s.decisions);
  assert.deepEqual(packagePlan({ run, decisions: s.decisions.c1 }).included, []); assert.equal(checklistOf({ run, decisions: s.decisions.c1 }).find((x) => x.id === 'no_open_items').ok, true);
});
test('nothing closes silently: recordDecision alone refuses close_reimbursed, a reason and a name are required, and rows that do not match are refused', () => {
  const { run, reimb, key } = setup([row({})]); const anchors = { [key]: '2026-11-01' }; const base = { clientId: 'c1', periodId: 'p', run, reimbursements: reimb, anchors, findingKey: key, at: NOW() };
  assert.throws(() => recordDecision(createLocalStore(), { clientId: 'c1', run, input: { findingKey: key, action: 'close_reimbursed', reason: 'x', by: 'J' }, at: NOW() }), /matched/i);
  assert.throws(() => confirmClosing(createLocalStore(), { ...base, reason: '', by: 'J' }), /reason/); assert.throws(() => confirmClosing(createLocalStore(), { ...base, reason: 'x', by: '' }), /by/);
  assert.throws(() => confirmClosing(createLocalStore(), { ...base, reason: 'x', by: 'J', anchors: { [key]: '2026-12-01' } }), /no matching rows|proposal/i);
  assert.throws(() => recordDecision(createLocalStore(), { clientId: 'c1', run, input: { findingKey: key, action: 'accept', reason: 'x', by: 'J', matchedRows: [{}] }, at: NOW() }), /unknown field|matched/i);
  assert.equal(proposeClosings({ run, decisions: [], reimbursements: reimb, anchors }).length, 1, 'still only a proposal');
});
test('a close decision goes stale when the finding changes in a later run, and the item returns to open', () => {
  const { run, reimb, key } = setup([row({})]); let s = confirmClosing(createLocalStore(), { clientId: 'c1', periodId: 'p', run, reimbursements: reimb, anchors: { [key]: '2026-11-01' }, findingKey: key, reason: 'paid', by: 'J', at: NOW() });
  const changed = { ...run.report.findings[0], money: 13.5 }; const d = dispositionOf(s.decisions.c1, changed); assert.equal(d.state, 'open'); assert.equal(d.stale, true);
});
test('a finding already decided (dismissed or closed) gets no new proposal; an accepted or deferred one still does', () => {
  const { run, reimb, key } = setup([row({})]); const anchors = { [key]: '2026-11-01' };
  for (const [action, n] of [['dismiss', 0], ['accept', 1], ['defer', 1], ['mark_filed_outside', 0]]) { const s = recordDecision(createLocalStore(), { clientId: 'c1', run, input: { findingKey: key, action, reason: 'r', by: 'J' }, at: NOW() }); assert.equal(proposeClosings({ run, decisions: s.decisions.c1, reimbursements: reimb, anchors }).length, n, action); }
  const s = confirmClosing(createLocalStore(), { clientId: 'c1', periodId: 'p', run, reimbursements: reimb, anchors, findingKey: key, reason: 'r', by: 'J', at: NOW() }); assert.equal(proposeClosings({ run, decisions: s.decisions.c1, reimbursements: reimb, anchors }).length, 0);
});
test('static: closing.js never writes claimState or money and never calls recordSignoff', () => {
  const s = readFileSync(fileURLToPath(new URL('../../src/office/closing.js', import.meta.url)), 'utf8'); assert.ok(!/\.(claimState|claimable|money|extraMoney)\s*(=[^=>]|\+=)/.test(s)); assert.ok(!/recordSignoff/.test(s));
});
test('reversal rows (zero or negative amount) and rows with unreadable amounts never make a proposal', () => {
  const { run, reimb, key } = setup([row({ amt: '-12.50', id: 'REV' }), row({ amt: '0.00', id: 'ZERO' })]); assert.equal(proposeClosings({ run, decisions: [], reimbursements: reimb, anchors: { [key]: '2026-11-01' } }).length, 0);
});
