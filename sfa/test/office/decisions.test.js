import test from 'node:test';
import assert from 'node:assert/strict';
import { findingKey, fingerprint, indexFindings } from '../../src/office/findings.js';
import { makeDecision, appendDecision, dispositionOf, orphansOf, ACTIONS, REASON_REQUIRED } from '../../src/office/decisions.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const run = (findings, runId = 'r1', ruleVersion = 'rv1') => deepFreeze({ runId, ruleVersion, report: mkReport(findings) });
const dec = (list, r, key, action, reason = 'checked with the client', i = 0, by = 'J. Perez') => makeDecision({ decisions: list, clientId: 'c1', run: r, input: { findingKey: key, action, reason, by }, at: NOW(i) });

test('findingKey: same finding same key across ids (date-free cross-period key); sku or currency changes the key; never random', () => {
  const a = mkFinding({ id: 'X1' }); assert.equal(findingKey(a), findingKey({ ...a })); assert.match(findingKey(a), /^[0-9a-f]{64}$/);
  // The engine id embeds a window-dependent day (B4 measured one D4 finding with three ids across windows),
  // so the id is NOT part of identity: the same problem keeps its key when the window re-ids it.
  assert.equal(findingKey({ ...a, id: 'X2' }), findingKey(a));
  assert.notEqual(findingKey(a), findingKey({ ...a, sku: 'SYN-SKU-999' })); assert.notEqual(findingKey(a), findingKey({ ...a, currency: 'GBP' }));
  assert.equal(findingKey({ ...a, money: 5, refs: [] }), findingKey(a), 'money and rows are not part of identity');
});
test('fingerprint changes when money, state, rows, row count, reasons or currency change, and not when the title changes', () => {
  const a = mkFinding({ id: 'X1' }); const f0 = fingerprint(a);
  for (const o of [{ money: 100.51 }, { claimState: 'needs_review' }, { refs: [{ file: 0, line: 1 }] }, { refsTotal: 3 }, { reasons: [{ code: 'HELD_OVERLAP', text: 't' }] }, { extraMoney: 1 }, { units: 11 }]) assert.notEqual(fingerprint({ ...a, ...o }), f0, JSON.stringify(o));
  assert.equal(fingerprint({ ...a, title: 'other', formula: 'other' }), f0);
});
test('indexFindings marks duplicate keys as ambiguous instead of picking one', () => {
  const one = { sku: 'SYN-SKU-001', currency: 'EUR' };
  const idx = indexFindings(mkReport([mkFinding(one), mkFinding(one), mkFinding({ sku: 'SYN-SKU-002', currency: 'EUR' })]));
  assert.equal(idx.ambiguous.size, 1); assert.equal(idx.byKey.size, 1);
});
test('a decision needs a known action, a reason, a label, and a finding that exists in the run', () => {
  const f = mkFinding(); const r = run([f]); const k = findingKey(f);
  assert.deepEqual(ACTIONS, ['accept', 'dismiss', 'defer', 'note', 'mark_filed_outside']);
  for (const a of ACTIONS) assert.ok(REASON_REQUIRED.includes(a), a + ' needs a reason');
  assert.throws(() => dec([], r, k, 'approve'), /action/);
  assert.throws(() => dec([], r, k, 'dismiss', '   '), /reason/);
  assert.throws(() => dec([], r, k, 'accept', ''), /reason/);
  assert.throws(() => dec([], r, k, 'accept', 'ok', 0, ' '), /by/);
  assert.throws(() => dec([], r, 'f'.repeat(64), 'accept'), /not in this run/);
  const ok = dec([], r, k, 'accept'); assert.equal(ok.action, 'accept'); assert.equal(ok.runId, 'r1'); assert.equal(ok.fingerprint, fingerprint(f)); assert.equal(ok.ruleVersion, 'rv1');
  assert.deepEqual(ok.sourceRows, { refs: f.refs, refsTotal: 2 });
});
test('a decision can carry no money or state: forbidden and unknown fields are refused', () => {
  const f = mkFinding(); const r = run([f]); const k = findingKey(f);
  for (const bad of ['claimState', 'money', 'claimable', 'extraMoney', 'currency', 'totals', 'state', 'anything']) assert.throws(() => makeDecision({ decisions: [], clientId: 'c1', run: r, input: { findingKey: k, action: 'accept', reason: 'x', by: 'a', [bad]: 'claimable' }, at: NOW() }), /unknown field/, bad);
});
test('reason and label text is cleaned (control and invisible characters) and capped', () => {
  const f = mkFinding(); const r = run([f]);
  const d = makeDecision({ decisions: [], clientId: 'c1', run: r, input: { findingKey: findingKey(f), action: 'note', reason: 'a\u202eb\u0000c\n' + 'x'.repeat(2000), by: 'Me\u200b' }, at: NOW() });
  assert.ok(!/[\u202e\u0000\n\u200b]/.test(d.reason + d.by)); assert.ok(d.reason.length <= 500); assert.equal(d.by, 'Me');
});
test('append-only: a second decision supersedes the first, nothing is edited, notes never supersede', () => {
  const f = mkFinding(); const r = run([f]); const k = findingKey(f);
  let list = []; const d1 = dec(list, r, k, 'defer', 'waiting for invoice', 1); list = appendDecision(list, d1);
  const n = dec(list, r, k, 'note', 'called the client', 2); list = appendDecision(list, n); assert.ok(typeof n === 'object' && n !== null, 'shape: n is a real object, so a missing key is a missing key'); assert.equal(n.supersedes, undefined);
  const d2 = dec(list, r, k, 'accept', 'invoice received', 3); assert.equal(d2.supersedes, d1.id); list = appendDecision(list, d2);
  assert.equal(list.length, 3); assert.equal(list[0].action, 'defer'); assert.equal(dispositionOf(list, f).state, 'accepted'); assert.equal(dispositionOf(list, f).notes.length, 1);
  assert.throws(() => appendDecision(list, { ...d2 }), /duplicate/);
  assert.throws(() => appendDecision(list, { ...dec(list, r, k, 'dismiss', 'x', 4), supersedes: 'D-404' }), /supersedes/);
});
test('dispositions: open, accepted, dismissed, deferred, filed_outside', () => {
  const f = mkFinding(); const r = run([f]); const k = findingKey(f); assert.equal(dispositionOf([], f).state, 'open');
  const map = { accept: 'accepted', dismiss: 'dismissed', defer: 'deferred', mark_filed_outside: 'filed_outside' };
  for (const [a, s] of Object.entries(map)) { const l = appendDecision([], dec([], r, k, a)); assert.equal(dispositionOf(l, f).state, s); assert.equal(dispositionOf(l, f).stale, false); }
  assert.equal(dispositionOf(appendDecision([], dec([], r, k, 'note')), f).state, 'open', 'a note alone leaves the item open');
});
test('STALE: a re-run that changes money, state, rows or reasons returns the item to open with its history; an identical re-run does not', () => {
  const f = mkFinding({ money: 100 }); const k = findingKey(f); const r1 = run([f]);
  const list = appendDecision([], dec([], r1, k, 'accept'));
  assert.equal(dispositionOf(list, { ...f }).stale, false);
  for (const o of [{ money: 101 }, { claimState: 'needs_review' }, { refs: [{ file: 0, line: 99 }], refsTotal: 1 }, { reasons: [{ code: 'HELD_OVERLAP', text: 't' }] }]) {
    const d = dispositionOf(list, { ...f, ...o }); assert.equal(d.state, 'open', JSON.stringify(o)); assert.equal(d.stale, true); assert.equal(d.staleDecision.action, 'accept'); assert.equal(d.history.length, 1);
  }
  // a fresh decision on the new numbers is valid again, and binds to the new fingerprint
  const f2 = { ...f, money: 101 }; const r2 = run([f2], 'r2'); const list2 = appendDecision(list, dec(list, r2, k, 'dismiss', 'new number reviewed', 5));
  assert.equal(dispositionOf(list2, f2).state, 'dismissed'); assert.equal(dispositionOf(list2, f2).stale, false);
  assert.equal(dispositionOf(list2, f).stale, true, 'and the old numbers no longer match it');
});
test('stale is judged on the numbers, not the rule version label: a ruleVersion change with identical numbers keeps the decision but is reported', () => {
  const f = mkFinding(); const k = findingKey(f); const list = appendDecision([], dec([], run([f]), k, 'accept'));
  const d = dispositionOf(list, f, { ruleVersion: 'rv2' }); assert.equal(d.stale, false); assert.equal(d.ruleVersionChanged, true);
});
test('orphans: a decision whose finding is gone from the latest run is reported, not dropped', () => {
  const a = mkFinding(); const b = mkFinding(); const r = run([a, b]);
  let l = appendDecision([], dec([], r, findingKey(a), 'accept')); l = appendDecision(l, dec(l, r, findingKey(b), 'dismiss'));
  const o = orphansOf(l, mkReport([b])); assert.equal(o.length, 1); assert.equal(o[0].decision.action, 'accept'); assert.equal(o[0].findingKey, findingKey(a));
});
