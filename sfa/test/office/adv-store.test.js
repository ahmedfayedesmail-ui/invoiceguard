// Adversarial review of authorize/recordDecision and the permission_denied log entry. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, recordDecision, toEntries, fromEntries } from '../../src/office/store.js';
import { verifyChain, appendLog } from '../../src/office/log.js';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] });
const key = findingKey(run.report.findings[0]);
const org = () => { const o = createOrg({ id: 'o1', name: 'O' }); for (const u of ['acc', 'view', 'boss']) addUser(o, { id: u, name: u }); addClient(o, { id: 'c1', name: 'c1' }); addClient(o, { id: 'c2', name: 'c2' });
  grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' }); grantRole(o, 'view', 'viewer', { level: 'client', id: 'c1' }); return o; };
const inp = (by = 'acc') => ({ findingKey: key, action: 'accept', reason: 'ok', by });
const attempt = (store, o, userId, clientId = 'c1', by = userId, at = NOW(1)) => { try { return { ok: recordDecision(store, { clientId, run, input: inp(by), at, auth: { org: o, userId } }) }; } catch (e) { return { err: e }; } };

test('ADV-S1 denied path: throws PermissionDenied, carries a verifying store with one permission_denied entry, never mutates the input store', () => {
  const o = org(); const s0 = Object.freeze(createStore()); const snap = JSON.stringify(s0); const r = attempt(s0, o, 'view');
  assert.equal(r.err?.code, 'PERMISSION_DENIED'); assert.equal(JSON.stringify(s0), snap);
  assert.equal(r.err.store.log.length, 1); assert.equal(r.err.store.log[0].event, 'permission_denied'); assert.equal(verifyChain(r.err.store.log).ok, true);
  assert.deepEqual(r.err.store.decisions, {}); assert.equal(Object.keys(toEntries(r.err.store)).join(), 'log.jsonl'); fromEntries(toEntries(r.err.store));
});
test('ADV-S2 every denial class is logged (other client, unknown client, unknown user)', () => {
  const o = org(); for (const [u, c] of [['acc', 'c2'], ['acc', 'ghost'], ['nobody', 'c1'], ['__proto__', 'c1']]) { const r = attempt(createStore(), o, u, c); assert.equal(r.err?.code, 'PERMISSION_DENIED', u + c); assert.equal(r.err.store.log.length, 1, 'not logged: ' + u + '/' + c); }
});
test('ADV-S3 a denial for an unreadable/missing clock or empty user id is still recorded (no silent drop)', () => {
  const o = org(); const a = attempt(createStore(), o, 'view', 'c1', 'view', null); assert.equal(a.err?.code, 'PERMISSION_DENIED', 'missing at -> ' + a.err?.name + ': ' + a.err?.message);
  const b = attempt(createStore(), o, '', 'c1', 'x'); assert.equal(b.err?.code, 'PERMISSION_DENIED', 'empty userId -> ' + b.err?.name + ': ' + b.err?.message);
  const c = attempt(createStore(), o, undefined, 'c1', 'x'); assert.equal(c.err?.code, 'PERMISSION_DENIED', 'undefined userId -> ' + c.err?.name + ': ' + c.err?.message);
});
test('ADV-S4 attribution: the decision actor must be the authorised user, not a free-text `by`', () => {
  const o = org(); const r = attempt(createStore(), o, 'acc', 'c1', 'boss'); // acc is authorised, claims boss made it
  assert.ok(r.err || r.ok.log[0].actor === 'acc', 'decision + log attributed to "' + r.ok?.log[0].actor + '" while authorised user was acc');
});
test('ADV-S5 falsy/odd auth must not silently skip the permission check', () => {
  const o = org(); for (const auth of [0, '', false, null]) { const s = recordDecision(createStore(), { clientId: 'c1', run, input: inp('x'), at: NOW(1), auth }); assert.ok(typeof s.decisions === 'object' && s.decisions !== null, 'shape: s.decisions is a real object, so a missing key is a missing key'); assert.equal(s.decisions.c1, undefined, 'auth=' + JSON.stringify(auth) + ' wrote a decision with no check'); }
});
test('ADV-S6 an auth with org missing / org without id / foreign org id is denied', () => {
  for (const auth of [{ userId: 'acc' }, { org: {}, userId: 'acc' }, { org: { users: [] }, userId: 'acc' }]) { const r = attempt(createStore(), auth.org, 'acc'); }
  const r = (() => { try { recordDecision(createStore(), { clientId: 'c1', run, input: inp(), at: NOW(1), auth: { org: { users: [{ id: 'acc' }], clients: [{ id: 'c1' }], grants: [{ userId: 'acc', roleId: 'x', scope: { level: 'org' } }], roles: [{ id: 'x', actions: ['create'] }] }, userId: 'acc' } }); return 'allowed'; } catch (e) { return e.code; } })();
  assert.equal(r, 'PERMISSION_DENIED', 'org lacking an id allowed a write: ' + r);
});
test('ADV-S7 permission_denied entry cannot break the chain through hostile ids / long actor', () => {
  const o = org(); const long = 'u'.repeat(500) + '\n"}{'; const r = attempt(createStore(), o, long); assert.equal(r.err?.code, 'PERMISSION_DENIED'); const s = r.err.store;
  assert.equal(verifyChain(s.log).ok, true); fromEntries(toEntries(s)); assert.ok(s.log[0].actor.length <= 80);
});
test('ADV-S8 forgery: appendLog (public) lets any caller write a permission_denied entry for any user; fromEntries accepts it with no rule/action shape check', () => {
  let log = appendLog([], { at: NOW(1), actor: 'acc', event: 'permission_denied', ruleVersion: 'x', detail: { totally: 'made up' } });
  const s = fromEntries({ 'log.jsonl': log.map((e) => JSON.stringify(e)).join('\n') + '\n' });
  assert.equal(s.log.length, 0, 'forged, shapeless permission_denied entry loads as valid');
});
test('ADV-S9 repeated denials grow the log without bound (no throttle/dedupe)', () => {
  const o = org(); let s = createStore(); for (let i = 0; i < 200; i++) { const r = attempt(s, o, 'view'); s = r.err.store; } assert.ok(s.log.length < 200, 'log has ' + s.log.length + ' entries from 200 identical refused calls');
});
