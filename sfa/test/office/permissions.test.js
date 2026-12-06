// Permission engine (mandate Part 6). Red-first: PE-1..PE-14 were written and run before src/office/permissions.js existed.
// What is pinned here: default deny; deny beats allow; scope chain org -> team -> client; tenant isolation; no privilege
// escalation (nobody grants themselves a role); a revoked role stops working on the very next call; separation of duties
// (approve and create together are flagged, self-approval only with an explicit permission); every decision carries a rule
// for the audit trail; and no decision ever depends on the UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrg, addUser, addTeam, addClient, assignClient, grantRole, seedGrant, revokeRole, evaluate, ACTIONS, ROLE_TEMPLATES } from '../../src/office/permissions.js';

const setup = () => {
  const org = createOrg({ id: 'org1', name: 'Firm One' });
  const other = createOrg({ id: 'org2', name: 'Other Firm' });
  const users = { admin: addUser(org, { id: 'u-admin', name: 'Admin' }), acct: addUser(org, { id: 'u-acct', name: 'Accountant' }), rev: addUser(org, { id: 'u-rev', name: 'Reviewer' }) };
  const team = addTeam(org, { id: 't1', name: 'Ecom' });
  const clientA = addClient(org, { id: 'cA', name: 'Client A' });
  const clientB = addClient(org, { id: 'cB', name: 'Client B' });
  assignClient(org, team.id, clientA.id);
  const outsider = addUser(other, { id: 'u-out', name: 'Outsider' });
  const clientOther = addClient(other, { id: 'cZ', name: 'Their Client' });
  return { org, other, users, team, clientA, clientB, outsider, clientOther };
};
const res = (org, clientId, extra = {}) => ({ orgId: org.id, clientId, ...extra });

test('PE-1 a user with no role is denied everything (default deny)', () => {
  const s = setup();
  for (const a of ACTIONS) {
    const d = evaluate(s.org, 'u-acct', a, res(s.org, 'cA'));
    assert.equal(d.allowed, false, a + ' must be denied with no role');
    assert.match(d.reason, /no role|default deny/i);
  }
});

test('PE-2 the seven starting roles exist and grant what their names say', () => {
  assert.deepEqual(Object.keys(ROLE_TEMPLATES).sort(), ['accountant', 'auditor', 'finance_manager', 'org_admin', 'reviewer', 'super_admin', 'viewer'].sort());
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA')).allowed, true, 'an accountant edits their client');
  assert.equal(evaluate(s.org, 'u-acct', 'manage', res(s.org, 'cA')).allowed, false, 'an accountant does not manage the org');
  grantRole(s.org, 'u-rev', 'reviewer', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-rev', 'approve', res(s.org, 'cA')).allowed, true, 'a reviewer approves');
  assert.equal(evaluate(s.org, 'u-rev', 'edit', res(s.org, 'cA')).allowed, false, 'a reviewer does not edit');
});

test('PE-3 scope chain: a client-scoped role reaches that client only; a team role reaches its clients; an org role reaches all', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-acct', 'view', res(s.org, 'cA')).allowed, true);
  assert.equal(evaluate(s.org, 'u-acct', 'view', res(s.org, 'cB')).allowed, false, 'client B is not theirs');
  grantRole(s.org, 'u-rev', 'viewer', { level: 'team', id: 't1' });
  assert.equal(evaluate(s.org, 'u-rev', 'view', res(s.org, 'cA')).allowed, true, 'team t1 holds client A');
  assert.equal(evaluate(s.org, 'u-rev', 'view', res(s.org, 'cB')).allowed, false, 'client B is in no team of theirs');
  grantRole(s.org, 'u-admin', 'org_admin', { level: 'org' });
  assert.equal(evaluate(s.org, 'u-admin', 'configure', res(s.org, 'cB')).allowed, true, 'an org admin configures any client');
});

test('PE-4 tenant isolation: a user of one org can never touch another org\'s client, whatever their roles', () => {
  const s = setup();
  grantRole(s.org, 'u-admin', 'super_admin', { level: 'org' });
  const d = evaluate(s.org, 'u-admin', 'view', res(s.other, 'cZ'));
  assert.equal(d.allowed, false);
  assert.match(d.reason, /another organization|tenant/i);
});

test('PE-5 deny beats allow when two roles conflict', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  // CHANGED (this call only, assertions untouched): a deny-carrying seed now goes through the explicit bootstrap function, because round 3 removed the deny-only options shape that let an unnamed call mint a role.
  seedGrant(s.org, 'u-acct', 'viewer', { level: 'client', id: 'cA' }, { deny: ['edit', 'create'] });
  const d = evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA'));
  assert.equal(d.allowed, false, 'the explicit deny wins');
  assert.match(d.rule, /deny/i);
  assert.equal(evaluate(s.org, 'u-acct', 'view', res(s.org, 'cA')).allowed, true, 'the rest of the role still applies');
});

test('PE-6 no privilege escalation: a user cannot grant themselves a role, and an org admin cannot mint a super admin', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  assert.throws(() => grantRole(s.org, 'u-acct', 'org_admin', { level: 'org' }, { by: 'u-acct' }), /not allowed|escalat/i, 'self-grant is refused');
  grantRole(s.org, 'u-admin', 'org_admin', { level: 'org' });
  assert.throws(() => grantRole(s.org, 'u-admin', 'super_admin', { level: 'org' }, { by: 'u-admin' }), /not allowed|escalat/i, 'an admin cannot grant a role above their own');
});

test('PE-7 revoking a role denies on the very next call (no cached session permissions)', () => {
  const s = setup();
  // Revoking is itself a permission: the admin must hold a role before they can take one away.
  grantRole(s.org, 'u-admin', 'org_admin', { level: 'org' });
  const g = grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA')).allowed, true);
  revokeRole(s.org, g.id, { by: 'u-admin' });
  const d = evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA'));
  assert.equal(d.allowed, false, 'the revoke applies immediately');
  assert.match(d.reason, /no role|default deny/i);
});

test('PE-8 separation of duties: approve and create on the same record is flagged, and self-approval needs an explicit permission', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'finance_manager', { level: 'client', id: 'cA' });
  const d = evaluate(s.org, 'u-acct', 'approve', res(s.org, 'cA', { createdBy: 'u-acct' }));
  assert.equal(d.allowed, false, 'a finance manager may not approve their own record');
  assert.match(d.reason, /own|separation/i);
  const d2 = evaluate(s.org, 'u-acct', 'approve', res(s.org, 'cA', { createdBy: 'u-rev' }));
  assert.equal(d2.allowed, true, 'approving someone else\'s record is fine');
});

test('PE-9 every decision carries a rule and a reason for the audit trail', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  const allow = evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA'));
  const deny = evaluate(s.org, 'u-acct', 'delete', res(s.org, 'cA'));
  for (const d of [allow, deny]) { assert.equal(typeof d.rule, 'string'); assert.ok(d.rule.length > 0); assert.ok(d.reason.length > 0); }
});

test('PE-10 export is its own permission: holding view does not confer export', () => {
  const s = setup();
  grantRole(s.org, 'u-rev', 'viewer', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-rev', 'view', res(s.org, 'cA')).allowed, true);
  assert.equal(evaluate(s.org, 'u-rev', 'export', res(s.org, 'cA')).allowed, false, 'a viewer cannot export');
  grantRole(s.org, 'u-rev', 'auditor', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-rev', 'export', res(s.org, 'cA')).allowed, true, 'an auditor can export');
});

test('PE-11 a custom role is first class: any subset of actions at any scope', () => {
  const s = setup();
  s.org.roles.push({ id: 'custom-1', name: 'Fee checker', actions: ['view', 'edit'], scope: 'client' });
  grantRole(s.org, 'u-acct', 'custom-1', { level: 'client', id: 'cB' });
  assert.equal(evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cB')).allowed, true);
  assert.equal(evaluate(s.org, 'u-acct', 'approve', res(s.org, 'cB')).allowed, false);
});

test('PE-12 an unknown action or resource is denied, never allowed by omission', () => {
  const s = setup();
  grantRole(s.org, 'u-admin', 'org_admin', { level: 'org' });
  assert.equal(evaluate(s.org, 'u-admin', 'wire_money', res(s.org, 'cA')).allowed, false);
  assert.equal(evaluate(s.org, 'u-admin', 'view', { orgId: 'org1' }).allowed, false, 'a resource with no client is not a client the role covers');
});

test('PE-13 the engine never reads a clock and never mutates on evaluate', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  const before = JSON.stringify(s.org);
  evaluate(s.org, 'u-acct', 'edit', res(s.org, 'cA'));
  assert.equal(JSON.stringify(s.org), before, 'evaluate is read-only');
  assert.ok(!/Date\.now|new Date\(/.test(String(evaluate)), 'no clock inside the evaluator');
});

test('PE-14 deleting a user removes their access at once', () => {
  const s = setup();
  grantRole(s.org, 'u-acct', 'accountant', { level: 'client', id: 'cA' });
  assert.equal(evaluate(s.org, 'u-acct', 'view', res(s.org, 'cA')).allowed, true);
  s.org.users = s.org.users.filter((u) => u.id !== 'u-acct');
  assert.equal(evaluate(s.org, 'u-acct', 'view', res(s.org, 'cA')).allowed, false, 'a deleted user has no access');
});

// Enforcement at the real write path: the engine is only a control if the store asks it before writing.
import { guard, PermissionDenied } from '../../src/office/permissions.js';
import { createStore, recordDecision } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';

test('PE-15 guard throws a PermissionDenied carrying the rule and reason', () => {
  const s = setup();
  try { guard(s.org, 'u-acct', 'edit', res(s.org, 'cA')); assert.fail('should have thrown'); }
  catch (e) { assert.ok(e instanceof PermissionDenied); assert.equal(e.code, 'PERMISSION_DENIED'); assert.ok(e.rule && e.reason); }
});

test('PE-16 a denied write changes no data and is recorded in the audit log with its rule', () => {
  const s = setup();
  const store = createStore();
  const at = '2026-12-03T09:00:00.000Z';
  let thrown = null;
  try { recordDecision(store, { clientId: 'cA', periodId: 'p1', run: { ruleVersion: 'rv1' }, input: { action: 'confirm', by: 'A', reason: 'x', findingKey: 'k1' }, at, auth: { org: s.org, userId: 'u-acct' } }); }
  catch (e) { thrown = e; }
  assert.ok(thrown instanceof PermissionDenied, 'the write is refused');
  const after = thrown.store;
  assert.deepEqual(after.decisions, {}, 'no decision was written');
  assert.equal(after.log.length, 1, 'the refusal is logged');
  assert.equal(after.log[0].event, 'permission_denied');
  assert.equal(after.log[0].detail.rule, 'default-deny');
  assert.equal(after.log[0].clientId, 'cA');
  assert.equal(verifyChain(after.log).ok, true, 'the refusal entry keeps the chain intact');
});

test('PE-17 a cross-tenant write attempt is refused with the tenant rule and logged', () => {
  const s = setup();
  grantRole(s.org, 'u-admin', 'super_admin', { level: 'org' });
  const store = createStore();
  const at = '2026-12-03T09:05:00.000Z';
  let thrown = null;
  try { recordDecision(store, { clientId: 'cZ', periodId: 'p1', run: { ruleVersion: 'rv1' }, input: { action: 'confirm', by: 'A', reason: 'x', findingKey: 'k1' }, at, auth: { org: s.org, userId: 'u-admin' } }); }
  catch (e) { thrown = e; }
  assert.ok(thrown instanceof PermissionDenied);
  assert.equal(thrown.rule, 'unknown-client', 'the id belongs to another organization, so it is not a client here');
  assert.equal(thrown.store.log[0].detail.rule, 'unknown-client');
});
