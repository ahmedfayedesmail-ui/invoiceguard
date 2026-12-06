import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, recordDecision, recordSignoff, refreshSignoff, toEntries, fromEntries, StoreIntegrityError, createLocalStore } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' }), mkFinding({ id: 'F2', claimState: 'needs_review' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] });
const k = (i) => findingKey(run.report.findings[i]);
function filled() {
  let s = createLocalStore();
  s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(0), action: 'accept', reason: 'invoice matches', by: 'J. Perez' }, at: NOW(1) });
  s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(1), action: 'defer', reason: 'waiting for client', by: 'J. Perez' }, at: NOW(2) });
  s = recordDecision(s, { clientId: 'c2', run, input: { findingKey: k(0), action: 'dismiss', reason: 'other client', by: 'M. Lopez' }, at: NOW(3) });
  return s;
}
test('every decision writes a log entry in the same step, with why, who, rows and rule version', () => {
  const s = filled(); assert.equal(s.log.length, 3); assert.equal(verifyChain(s.log).ok, true);
  const e = s.log[0]; assert.equal(e.event, 'decision'); assert.equal(e.ruleVersion, 'rv1'); assert.equal(e.detail.action, 'accept'); assert.equal(e.detail.reason, 'invoice matches'); assert.equal(e.detail.by, 'J. Perez'); assert.equal(e.findingKey, k(0));
  assert.deepEqual(e.sourceRefs[0], { file: 0, line: run.report.findings[0].refs[0].line, fileSha256: 'a'.repeat(64) });
});
test('a failed decision leaves the store untouched', () => {
  const s = filled(); assert.throws(() => recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(0), action: 'dismiss', reason: '', by: 'J' }, at: NOW(9) }), /reason/);
  assert.equal(s.log.length, 3);
});
test('client ids that could escape a path are refused', () => {
  for (const bad of ['../x', 'a/b', '', 'x'.repeat(65), 'a b']) assert.throws(() => recordDecision(createLocalStore(), { clientId: bad, run, input: { findingKey: k(0), action: 'accept', reason: 'r', by: 'j' }, at: NOW() }), /clientId/);
});
test('entries round trip: decisions.jsonl per client, signoffs.jsonl, log.jsonl', () => {
  const s = filled(); const e = toEntries(s); assert.deepEqual(Object.keys(e).sort(), ['clients/c1/decisions.jsonl', 'clients/c2/decisions.jsonl', 'log.jsonl']);
  const back = fromEntries(e); assert.deepEqual(back.decisions, s.decisions); assert.deepEqual(back.log, s.log);
});
test('a workspace with no office data round-trips to an empty store', () => { assert.deepEqual(fromEntries({}), createLocalStore()); });
const refused = (e, re) => assert.throws(() => fromEntries(e), (x) => x instanceof StoreIntegrityError && re.test(x.message), re.toString());
test('load refuses: edited decision, deleted decision line, deleted log tail, edited log, injected claimState or money field', () => {
  const e = toEntries(filled()); const dl = e['clients/c1/decisions.jsonl'].trim().split('\n');
  refused({ ...e, 'clients/c1/decisions.jsonl': dl[0].replace('invoice matches', 'changed') + '\n' + dl[1] + '\n' }, /does not match the log/);
  refused({ ...e, 'clients/c1/decisions.jsonl': dl[1] + '\n' }, /does not match the log|missing/);
  const ll = e['log.jsonl'].trim().split('\n'); refused({ ...e, 'log.jsonl': ll.slice(0, 2).join('\n') + '\n' }, /no log entry|does not match/);
  refused({ ...e, 'log.jsonl': ll[0].replace('invoice matches', 'x') + '\n' + ll.slice(1).join('\n') + '\n' }, /chain/);
  for (const field of ['"claimState":"claimable"', '"money":99999']) refused({ ...e, 'clients/c1/decisions.jsonl': dl[0].replace(/}$/, ',' + field + '}') + '\n' + dl[1] + '\n' }, /unknown field/);
  refused({ ...e, 'clients/c1/decisions.jsonl': '{broken\n' }, /line 1/);
  refused({ ...e, 'clients/../decisions.jsonl': 'x' }, /unexpected entry/);
});
test('sign-off events are logged and cross-checked the same way; auto-invalidation is persisted', () => {
  let s = filled(); const ctx = { clientId: 'c1', periodId: 'p1', run };
  s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(1), action: 'accept', reason: 'now ok', by: 'J' }, at: NOW(4) });
  s = recordSignoff(s, { ...ctx, action: 'request_review', by: 'Prep', at: NOW(5) }); s = recordSignoff(s, { ...ctx, action: 'sign_off', by: 'Rev', at: NOW(6) });
  assert.equal(s.log.at(-1).event, 'signoff'); const back = fromEntries(toEntries(s)); assert.deepEqual(back.signoffs, s.signoffs);
  const later = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(0), action: 'note', reason: 'afterthought', by: 'J' }, at: NOW(7) });
  const r = refreshSignoff(later, { ...ctx, at: NOW(8) }); assert.equal(r.signoffs.c1.at(-1).state, 'invalidated'); assert.equal(r.log.at(-1).event, 'signoff'); assert.equal(verifyChain(r.log).ok, true);
  assert.equal(refreshSignoff(r, { ...ctx, at: NOW(9) }), r, 'refreshing again changes nothing');
  const e = toEntries(s); const sl = e['clients/c1/signoffs.jsonl'].trim().split('\n'); refused({ ...e, 'clients/c1/signoffs.jsonl': sl[0] + '\n' }, /does not match|no log entry|missing/);
});
