// Wave 5.1 Phase 2/3: guarded administration. Design review item 5 (escalation) and item 17 (one audit entry per change).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAdmin } from '../../src/server/admin.js';
import { grantRole, addClient, ROLE_TEMPLATES } from '../../src/office/permissions.js';

const world = () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const viewer = registry.addUser({ orgId: 'o1', displayId: 'viewer' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'Client one' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(org, viewer.userKey, 'viewer', { level: 'client', id: 'c1' });
  const audit = createAuditLog();
  const admin = createAdmin({ registry, audit });
  const as = (who) => ({ userKey: who.userKey, orgId: 'o1' });
  return { registry, audit, admin, owner, viewer, as, org };
};

test('A-1 an owner can add a user with a role, and it writes exactly one audit entry', () => {
  const w = world(); const before = w.audit.count();
  const made = w.admin.addUser(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  assert.match(made.userKey, /^uk-/);
  assert.equal(w.audit.count() - before, 1);
  assert.equal(w.audit.list().at(-1).event, 'user_added');
});

test('A-2 a viewer cannot add a user, add a client, assign a client or create a role: every attempt is refused and audited', () => {
  const w = world();
  for (const call of [
    () => w.admin.addUser(w.as(w.viewer), { displayId: 'x', roleId: 'viewer' }),
    () => w.admin.addClient(w.as(w.viewer), { id: 'c9', name: 'Nine' }),
    () => w.admin.assignClient(w.as(w.viewer), { teamId: 't1', clientId: 'c1' }),
    () => w.admin.createRole(w.as(w.viewer), { id: 'r9', name: 'Nine', actions: ['view'], rank: 1 }),
  ]) assert.throws(call, /organization scope/);
  assert.ok(w.audit.list().filter((e) => e.event === 'admin_refused').length >= 4);
});

test('A-3 a custom role cannot carry an action its creator does not hold, nor rank at or above the creator', () => {
  const w = world();
  // Give the owner a role that lacks "delete" so the subset rule is testable, then try to mint delete.
  const limited = w.admin.createRole(w.as(w.owner), { id: 'limited', name: 'Limited', actions: ['view', 'create'], rank: 10 });
  assert.equal(limited.rank, 10);
  const made = w.admin.addUser(w.as(w.owner), { displayId: 'lead', roleId: 'limited', scope: { level: 'org' } });
  assert.throws(() => w.admin.createRole({ userKey: made.userKey, orgId: 'o1' }, { id: 'r-big', name: 'Big', actions: ['configure'], rank: 5 }), /does not hold|configure/);
  assert.throws(() => w.admin.createRole(w.as(w.owner), { id: 'r-top', name: 'Top', actions: ['view'], rank: ROLE_TEMPLATES.super_admin.rank }), /below the person/);
});

test('A-4 the last organization owner cannot be revoked', () => {
  const w = world();
  const ownerGrant = w.org.grants.find((g) => g.userId === w.owner.userKey);
  assert.throws(() => w.admin.revoke(w.as(w.owner), { grantId: ownerGrant.id }), /last organization owner/);
  assert.ok(w.org.grants.some((g) => g.id === ownerGrant.id), 'the owner grant was removed anyway');
});

test('A-5 a grant above the actor\'s rank is refused by the engine rule, and the refusal is audited', () => {
  const w = world();
  const made = w.admin.addUser(w.as(w.owner), { displayId: 'acc', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const asAcc = { userKey: made.userKey, orgId: 'o1' };
  const before = w.audit.count();
  assert.throws(() => w.admin.grant(asAcc, { userKey: w.viewer.userKey, roleId: 'super_admin', scope: { level: 'org' } }), /assign|rank|not allowed/i);
  assert.ok(w.audit.count() > before, 'the refused grant was not audited');
  assert.equal(w.org.grants.filter((g) => g.userId === w.viewer.userKey && g.roleId === 'super_admin').length, 0);
});

test('A-6 a successful grant and a successful revoke each write one entry with actor, target and outcome', () => {
  const w = world();
  const g = w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const added = w.audit.list().at(-1);
  assert.equal(added.event, 'grant_added'); assert.equal(added.actor, w.owner.userKey); assert.equal(added.target, w.viewer.userKey);
  w.admin.revoke(w.as(w.owner), { grantId: g.id });
  const revoked = w.audit.list().at(-1);
  assert.equal(revoked.event, 'grant_revoked'); assert.equal(revoked.outcome, 'ok');
});

test('AD-CUSTOM-1 a custom role cannot carry an action its creator holds only on one client', () => {
  // A security reviewer found createRole built "actions I hold" as a union across every scope, then the role could be granted
  // organization-wide: an action held on one client became an action over all of them. Only organization-level grants count.
  const w = world();
  // The owner here is a super_admin; give a second person 'approve' on one client only and let them try to mint a role.
  const org = w.org;
  const clientOnly = w.registry.addUser({ orgId: 'o1', displayId: 'clientonly' });
  // 'approve' only on one client, and at organization level a role that may configure roles but does not carry approve.
  grantRole(org, clientOnly.userKey, 'reviewer', { level: 'client', id: 'c1' });
  w.admin.createRole(w.as(w.owner), { id: 'configurer', name: 'Configurer', actions: ['configure', 'assign', 'view'], rank: 70 });
  grantRole(org, clientOnly.userKey, 'configurer', { level: 'org' });
  assert.throws(() => w.admin.createRole(w.as(clientOnly), { id: 'sneaky', name: 'Sneaky', actions: ['approve'], rank: 1 }), /does not hold/);
});

test('AD-ORPHAN-1 a refused grant leaves no user holding the name (M5)', () => {
  // Round 2 security M5: addUser created the person, then a refused grant threw, and the person stayed behind with no role and the
  // display name taken, so the invitation could never be retried. The user is removed when the grant is refused.
  const w = world();
  const before = w.registry.listUsers('o1').length;
  assert.throws(() => w.admin.addUser(w.as(w.owner), { displayId: 'sara', roleId: 'no-such-role', scope: { level: 'org' } }), /role|Role/);
  assert.equal(w.registry.listUsers('o1').length, before, 'the refused add left a user behind');
  const made = w.admin.addUser(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  assert.match(made.userKey, /^uk-/);
});

test('R5-LOW 2-3 a client name is bounded, and a custom role id is an ordinary short name', () => {
  // Round 5 security LOWs: a 5000-character client name was accepted (the body cap was the only limit), and a custom role id of
  // __proto__ was accepted, stored as a normal array entry but a footgun for every later lookup.
  const w = world();
  const s = w.as(w.owner);
  assert.throws(() => w.admin.addClient(s, { id: 'c-long', name: 'x'.repeat(5000) }), /at most|too long/i);
  assert.throws(() => w.admin.addClient(s, { id: 'x'.repeat(200), name: 'Fine' }), /at most|too long/i);
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'bad name', '']) {
    assert.throws(() => w.admin.createRole(s, { id: bad, name: 'R', rank: 1, actions: ['view'] }), /role/i, 'accepted a role id of ' + JSON.stringify(bad));
  }
});

test('A-R6-M6 giving a client to a team that does not exist is a refusal, not a server error', () => {
  const w = world();
  assert.throws(() => w.admin.assignClient(w.as(w.owner), { teamId: 'no-such-team', clientId: 'c1' }), (e) => e.name === 'AdminRefused' && e.rule === 'no-team');
  w.admin.addTeam(w.as(w.owner), { id: 't1', name: 'Team one' });
  assert.throws(() => w.admin.assignClient(w.as(w.owner), { teamId: 't1', clientId: 'no-such-client' }), (e) => e.name === 'AdminRefused' && e.rule === 'no-client');
});

test('A-R6-L3 a grant stores the scope it means, not whatever the request put in it', () => {
  const w = world();
  const huge = 'x'.repeat(200000);
  w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'accountant', scope: { level: 'client', id: 'c1', padding: huge, nested: { deep: [1, 2, 3] } } });
  const g = w.org.grants.find((x) => x.userId === w.viewer.userKey && x.roleId === 'accountant');
  assert.deepEqual(g.scope, { level: 'client', id: 'c1' }, 'the grant kept fields nobody validated');
});

test('A-R6-L4 adding a person enforces the same sign-in name rule as an invitation', () => {
  const w = world();
  assert.throws(() => w.admin.addUser(w.as(w.owner), { displayId: '<img src=x onerror=alert(1)>', roleId: 'viewer' }), (e) => e.name === 'AdminRefused' && e.rule === 'bad-display-id');
  assert.throws(() => w.admin.addUser(w.as(w.owner), { displayId: 'two words', roleId: 'viewer' }), (e) => e.name === 'AdminRefused' && e.rule === 'bad-display-id');
});

test('A-R6-UX-M4 giving a role on a client that does not exist names the client, not the rank', () => {
  const w = world();
  assert.throws(() => w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'viewer', scope: { level: 'client', id: 'nope-9' } }), (e) => e.name === 'AdminRefused' && e.rule === 'unknown-client');
});

test('A-R7-F3 a scope that names no client is refused on every path, never widened to the whole organization', () => {
  // Round 7 F3: `{level:'client'}` with no id answered 201 as an organization-wide grant on the grants and users routes, while the
  // invitation path refused it. One rule now: refused everywhere, and nothing is written.
  const w = world();
  const before = w.audit.count();
  const grantsBefore = w.org.grants.length;
  for (const call of [
    () => w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'viewer', scope: { level: 'client' } }),
    () => w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'viewer', scope: { level: 'client', id: '   ' } }),
    () => w.admin.grant(w.as(w.owner), { userKey: w.viewer.userKey, roleId: 'viewer', scope: 'client' }),
    () => w.admin.addUser(w.as(w.owner), { displayId: 'nosc', roleId: 'viewer', scope: { level: 'client' } }),
  ]) {
    assert.throws(call, (e) => e && e.rule === 'bad-scope', 'a scope with no client was accepted');
  }
  assert.equal(w.org.grants.length, grantsBefore, 'a refused scope still added a grant');
  assert.equal(w.registry.findByDisplay('nosc').length, 0, 'a refused scope still left the person behind');
  assert.ok(w.audit.count() > before, 'a refused scope left no audit entry');
});

test('A-R7-F6 a team code that is a prototype key is refused like any other bad code', () => {
  const w = world();
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => w.admin.addTeam(w.as(w.owner), { id, name: 'Bad' }), (e) => e && e.rule === 'bad-team', id + ' was accepted as a team code');
  }
  assert.equal((w.org.teams ?? []).length, 0);
});

// Mutation survivor 2006 (wave 5.1 run): the client route's own "is this a client of this organization" check was switched off and nothing failed, because
// the grant engine refuses a missing client too, under a different name ('grant-refused'). The route promises one answer for a client that does not exist
// ('unknown-client', the same words for a code that is wrong, belongs to another organization, or is not a string), so the person is told the code is wrong
// and a probe cannot tell the cases apart. This pins that answer on the client-scoped path, for an organization-wide manager (who would otherwise reach the engine).
test('S-7 a grant on a client that does not exist is refused as unknown-client on the client route, whatever the code looks like', () => {
  const w = world();
  for (const clientId of ['nope-9', 'c1/../c2', '', 42, null, undefined, {}]) {
    assert.throws(
      () => w.admin.grantOnClient(w.as(w.owner), { clientId, userKey: w.viewer.userKey, roleId: 'viewer' }),
      (e) => e.name === 'AdminRefused' && e.rule === 'unknown-client' && e.message === 'No such client in this organization.',
      'a grant on ' + JSON.stringify(clientId) + ' was not refused as unknown-client');
  }
  assert.ok(w.org.grants.every((g) => g.scope?.id !== 'nope-9'), 'a grant was written for a client that does not exist');
  const ok = w.admin.grantOnClient(w.as(w.owner), { clientId: 'c1', userKey: w.viewer.userKey, roleId: 'viewer' });
  assert.ok(ok, 'a grant on a real client still works');
});
