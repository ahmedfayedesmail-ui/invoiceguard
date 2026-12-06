// Adversarial review. Each test asserts the CORRECT behaviour; a failing test is a finding. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrg, addUser, addClient, addTeam, assignClient, grantRole, seedGrant, revokeRole, evaluate, guard } from '../../src/office/permissions.js';

const mk = () => { const o = createOrg({ id: 'o1', name: 'Org' }); for (const u of ['root', 'fm', 'acc', 'rev', 'view', 'victim']) addUser(o, { id: u, name: u });
  addClient(o, { id: 'A', name: 'A' }); addClient(o, { id: 'B', name: 'B' }); return o; };
const R = (c, extra = {}) => ({ orgId: 'o1', clientId: c, ...extra });
const threw = (f) => { try { f(); return false; } catch { return true; } };

test('ADV-P1 scope escalation: a client-scoped granter must not grant org-wide or on a client they do not hold', () => {
  const o = mk(); grantRole(o, 'fm', 'finance_manager', { level: 'client', id: 'A' });
  const orgWide = threw(() => grantRole(o, 'acc', 'accountant', { level: 'org' }, { by: 'fm' }));
  const otherClient = threw(() => grantRole(o, 'acc', 'accountant', { level: 'client', id: 'B' }, { by: 'fm' }));
  assert.ok(orgWide, 'fm (client A only) granted accountant at ORG scope');
  assert.ok(otherClient, 'fm (client A only) granted accountant on client B');
});
test('ADV-P2 revoke: a viewer must not revoke a super_admin grant', () => {
  const o = mk(); const g = grantRole(o, 'root', 'super_admin', { level: 'org' }); grantRole(o, 'view', 'viewer', { level: 'client', id: 'A' });
  assert.ok(threw(() => revokeRole(o, g.id, { by: 'view' })), 'viewer revoked super_admin');
});
test('ADV-P3 grant ids stay unique after a revoke (revoking by id removes only that grant)', () => {
  const o = mk(); const g1 = grantRole(o, 'acc', 'accountant', { level: 'client', id: 'A' }); const g2 = grantRole(o, 'rev', 'reviewer', { level: 'client', id: 'A' });
  revokeRole(o, g1.id); const g3 = grantRole(o, 'view', 'viewer', { level: 'client', id: 'A' });
  assert.notEqual(g3.id, g2.id, 'new grant reuses id ' + g3.id);
  revokeRole(o, g2.id);
  assert.equal(evaluate(o, 'rev', 'view', R('A')).allowed, false); assert.equal(evaluate(o, 'view', 'view', R('A')).allowed, true, 'revoking g2 removed the wrong grant');
});
test('ADV-P4 setup path fails closed when `by` is passed but undefined (e.g. missing session user)', () => {
  const o = mk(); const session = {}; // session.userId undefined
  assert.ok(threw(() => grantRole(o, 'victim', 'super_admin', { level: 'org' }, { by: session.userId })), 'by:undefined granted super_admin');
});
test('ADV-P5 org object with no id must not pass the tenant check', () => {
  const o = mk(); grantRole(o, 'root', 'super_admin', { level: 'org' }); delete o.id; assert.equal(evaluate(o, 'root', 'view', { clientId: 'A' }).allowed, false);
});
test('ADV-P6 separation of duties: spoofed/absent createdBy', () => {
  const o = mk(); grantRole(o, 'rev', 'reviewer', { level: 'client', id: 'A' });
  assert.equal(evaluate(o, 'rev', 'approve', R('A', { createdBy: 'rev' })).allowed, false);
  assert.equal(evaluate(o, 'rev', 'approve', R('A', { createdBy: ' rev' })).allowed, false, 'whitespace variant of own id bypasses SoD');
  assert.equal(evaluate(o, 'rev', 'approve', R('A', { createdBy: 'REV' })).allowed, false, 'case variant bypasses SoD');
});
test('ADV-P7 SoD does not depend on grant order when one grant has self_approve and another does not', () => {
  const o = mk(); o.roles.push({ id: 'selfy', name: 'selfy', actions: ['view', 'approve', 'self_approve'], rank: 5, scope: 'client' });
  grantRole(o, 'rev', 'selfy', { level: 'client', id: 'A' }); grantRole(o, 'rev', 'reviewer', { level: 'client', id: 'A' });
  const a = evaluate(o, 'rev', 'approve', R('A', { createdBy: 'rev' })).allowed;
  o.grants.reverse(); const b = evaluate(o, 'rev', 'approve', R('A', { createdBy: 'rev' })).allowed;
  assert.equal(a, b, 'order-dependent: ' + a + '/' + b);
});
test('ADV-P8 hostile ids / actions', () => {
  const o = mk(); grantRole(o, 'root', 'super_admin', { level: 'org' });
  for (const c of ['__proto__', 'constructor', 'toString', '', null, undefined, {}, ['A'], 'A ', 'a']) assert.equal(evaluate(o, 'root', 'view', { orgId: 'o1', clientId: c }).allowed, false, 'clientId ' + String(c));
  for (const u of ['__proto__', 'constructor', null, undefined, ['root'], { toString: () => 'root' }]) assert.equal(evaluate(o, u, 'view', R('A')).allowed, false, 'user ' + String(u));
  for (const a of ['__proto__', 'constructor', 'self_approve', 'View', ['view'], null]) assert.equal(evaluate(o, 'root', a, R('A')).allowed, false, 'action ' + String(a));
  for (const r of [null, undefined, 'x', 5, [], { orgId: ['o1'], clientId: 'A' }]) assert.equal(evaluate(o, 'root', 'view', r).allowed, false);
  assert.throws(() => addUser(o, { id: '__proto__', name: 'x' }) && grantRole(o, '__proto__', 'nope'), /./);
});
test('ADV-P9 deny / scope: team deny, deleted team, duplicate actions, evaluate is read-only', () => {
  const o = mk(); addTeam(o, { id: 'T', name: 'T' }); assignClient(o, 'T', 'A');
  // CHANGED (this call only, assertions untouched): a deny-carrying seed now goes through the explicit bootstrap function, because round 3 removed the deny-only options shape that let an unnamed call mint a role.
  seedGrant(o, 'acc', 'accountant', { level: 'team', id: 'T' }, { deny: ['edit'] });
  grantRole(o, 'acc', 'accountant', { level: 'client', id: 'A' });
  assert.equal(evaluate(o, 'acc', 'edit', R('A')).allowed, false); assert.equal(evaluate(o, 'acc', 'view', R('B')).allowed, false);
  o.teams.length = 0; assert.equal(evaluate(o, 'acc', 'create', R('A')).allowed, true); // client grant survives
  o.roles.find((r) => r.id === 'viewer').actions.push('view', 'view'); grantRole(o, 'view', 'viewer', { level: 'client', id: 'B' });
  const snap = JSON.stringify(o); evaluate(o, 'view', 'view', R('B')); guard(o, 'view', 'view', R('B')); assert.equal(JSON.stringify(o), snap);
  assert.equal(evaluate(o, 'view', 'edit', R('B')).allowed, false);
});
test('ADV-P10 grant to deleted client / user stops granting', () => {
  const o = mk(); grantRole(o, 'acc', 'accountant', { level: 'client', id: 'A' }); o.clients = o.clients.filter((c) => c.id !== 'A');
  assert.equal(evaluate(o, 'acc', 'view', R('A')).allowed, false);
  const o2 = mk(); grantRole(o2, 'acc', 'accountant', { level: 'org' }); o2.users = o2.users.filter((u) => u.id !== 'acc'); assert.equal(evaluate(o2, 'acc', 'view', R('A')).allowed, false);
});
