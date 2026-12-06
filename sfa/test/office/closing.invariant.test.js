// Extends the "decisions never change money" proof (invariant.test.js) to the close-as-reimbursed path. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReimbursements } from '../../src/ingest/index.js';
import { proposeClosings, confirmClosing } from '../../src/office/closing.js';
import { createStore, recordDecision, recordSignoff, toEntries, fromEntries, createLocalStore } from '../../src/office/store.js';
import { allItems, buildQueue, queueTotals } from '../../src/office/queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const HEAD = 'approval-date\treimbursement-id\tcase-id\tamazon-order-id\treason\tsku\tfnsku\tasin\tcondition\tcurrency-unit\tamount-per-unit\tamount-total\tquantity-reimbursed-total';
for (const seed of [11, 12, 13, 14, 15, 16]) test(`property (seed ${seed}): proposing and confirming closings never changes any claim state, amount, total or the package amounts of other items`, () => {
  const r = rng(seed); const states = ['claimable', 'needs_review', 'estimate_only', 'listing_only', 'unreliable_file'];
  const fs = Array.from({ length: 20 }, (_, i) => { const st = states[Math.floor(r() * states.length)]; return mkFinding({ id: `P${seed}-${i}`, sku: 'SK' + (i % 7), claimState: st, money: ['listing_only', 'unreliable_file'].includes(st) ? null : Math.round(r() * 1e5) / 100, extraMoney: st === 'estimate_only' ? 7.5 : undefined, currency: r() < 0.7 ? 'EUR' : 'GBP' }); });
  const rows = Array.from({ length: 90 }, () => ['2026-11-' + String(1 + Math.floor(r() * 28)).padStart(2, '0'), 'RB' + Math.floor(r() * 1e6), '', '', 'SYN', 'SK' + Math.floor(r() * 7), '', 'B', 'S', r() < 0.7 ? 'EUR' : 'GBP', '1', (Math.round(r() * 5000) / 100 - 2).toFixed(2), '1'].join('\t'));
  const reimb = parseReimbursements([HEAD, ...rows].join('\n')); assert.ok(reimb.ok);
  const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport(fs), inputs: {} }); const c = { clientId: 'c1', periodId: 'p', runId: 'r1', ruleVersion: 'rv1', report: run.report };
  const anchors = Object.fromEntries(fs.map((f) => [findingKey(f), '2026-11-' + String(1 + Math.floor(r() * 20)).padStart(2, '0')]));
  const totalsBefore = JSON.stringify(queueTotals(allItems({ clients: [c], decisions: {} }))); const stateBefore = JSON.stringify(run);
  let s = createLocalStore(); let t = 0; const props = proposeClosings({ run, decisions: [], reimbursements: reimb, anchors }); assert.ok(props.length >= 1, 'seed produces at least one proposal (else the property is vacuous)');
  assert.equal(JSON.stringify(run), stateBefore); assert.ok(typeof s.decisions === 'object' && s.decisions !== null, 'shape: s.decisions is a real object, so a missing key is a missing key'); assert.equal(s.decisions.c1, undefined, 'proposals create no decision');
  for (const p of props.slice(0, 6)) {
    s = confirmClosing(s, { clientId: 'c1', periodId: 'p', run, reimbursements: reimb, anchors, findingKey: p.findingKey, reason: 'reviewed rows', by: 'T', at: NOW(t++) });
    try { s = recordSignoff(s, { clientId: 'c1', periodId: 'p', run, action: 'request_review', by: 'P', at: NOW(t++) }); } catch { /* blockers expected */ }
    assert.equal(JSON.stringify(run), stateBefore);
    const items = allItems({ clients: [c], decisions: s.decisions }); const closed = items.filter((i) => i.disposition === 'closed_reimbursed');
    assert.ok(closed.every((i) => ['claimable', 'needs_review'].includes(i.state)), 'only review-lane items can be closed');
    assert.equal(JSON.stringify(queueTotals(items)), totalsBefore, 'totals identical after closings');
    for (const q of buildQueue({ clients: [c], decisions: s.decisions }, { disposition: 'all', lane: 'review' }).items) assert.equal(q.state, run.report.findings.find((f) => findingKey(f) === q.findingKey).claimState);
    assert.ok(packagePlan({ run, decisions: s.decisions.c1 }).included.every((x) => !closed.some((i) => i.findingKey === x.findingKey)));
  }
  for (const d of s.decisions.c1 ?? []) for (const k of Object.keys(d)) assert.ok(!/state|money|claim|total|currency/i.test(k.replace('ruleVersion', '')), 'field ' + k);
  assert.deepEqual(fromEntries(toEntries(s)).decisions, s.decisions);
});
