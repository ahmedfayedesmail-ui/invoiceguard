// Adversarial round 2: permissions.js. Synthetic data. Each test asserts the SAFE behaviour; a failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrg, addUser, addClient, addTeam, assignClient, grantRole, seedGrant, revokeRole, evaluate } from '../../src/office/permissions.js';

const base = () => { const o = createOrg({ id: 'o1', name: 'O' }); for (const u of ['boss', 'sa', 'vic', 'acc']) addUser(o, { id: u, name: u }); addClient(o, { id: 'c1', name: 'c1' }); addClient(o, { id: 'c2', name: 'c2' }); addTeam(o, { id: 't1', name: 't1' }); assignClient(o, 't1', 'c1'); return o; };

test('A2-P1 setup path reachable by accident: opts without a "by" key (typo/case variant, array, deny-only, forwarded body) mints super_admin', () => {
  for (const opts of [{ By: 'boss' }, { granter: 'boss' }, [], { deny: [] }, JSON.parse('{"BY":"boss"}')]) {
    const o = base();
    let ok = false; try { grantRole(o, 'acc', 'super_admin', { level: 'org' }, opts); ok = true; } catch { /* refused = safe */ }
    assert.equal(ok, false, 'unauthenticated super_admin grant accepted for opts ' + JSON.stringify(opts));
  }
});
test('A2-P2 revoke has the same setup path: a revoke with no "by" removes a deny grant', () => {
  // CHANGED (this call only, assertions untouched): a deny-carrying seed now goes through the explicit bootstrap function, because round 3 removed the deny-only options shape that let an unnamed call mint a role.
  const o = base(); grantRole(o, 'vic', 'viewer', { level: 'client', id: 'c1' }); const d = seedGrant(o, 'vic', 'viewer', { level: 'client', id: 'c1' }, { deny: ['view'] });
  assert.equal(evaluate(o, 'vic', 'view', { orgId: 'o1', clientId: 'c1' }).allowed, false);
  let ok = false; try { revokeRole(o, d.id, { granter: 'x' }); ok = true; } catch { /* safe */ }
  assert.equal(ok, false, 'deny grant revoked with no authenticated granter');
});
test('A2-P3 team-grant + client-deny: deny on assign is bypassed by requireGranter (evaluate says denied, grantRole allows)', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  grantRole(o, 'sa', 'org_admin', { level: 'team', id: 't1' });
  // CHANGED (this call only, assertions untouched): a deny-carrying seed now goes through the explicit bootstrap function, because round 3 removed the deny-only options shape that let an unnamed call mint a role.
  seedGrant(o, 'sa', 'viewer', { level: 'client', id: 'c1' }, { deny: ['assign'] });
  assert.equal(evaluate(o, 'sa', 'assign', { orgId: 'o1', clientId: 'c1' }).allowed, false, 'precondition: evaluate denies assign on c1');
  let ok = false; try { grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' }, { by: 'sa' }); ok = true; } catch { /* safe */ }
  assert.equal(ok, false, 'sa granted a role on c1 despite an explicit deny of assign on c1');
});
test('A2-P4 a user can revoke a restriction placed on themselves (deny grant) because rank is checked on the deny grant role, not who set it', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  grantRole(o, 'sa', 'org_admin', { level: 'org' });
  const d = grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }, { by: 'boss', deny: ['approve', 'export'] });
  assert.equal(evaluate(o, 'sa', 'approve', { orgId: 'o1', clientId: 'c1' }).allowed, false);
  let ok = false; try { revokeRole(o, d.id, { by: 'sa' }); ok = true; } catch { /* safe */ }
  assert.equal(ok, false, 'sa removed the deny that boss placed on sa');
});
test('A2-P5 grant ids stay unique when the org was loaded without grantSeq (JSON round-trip of an older org)', () => {
  const o = base(); grantRole(o, 'vic', 'viewer', { level: 'client', id: 'c1' }); grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' });
  const loaded = JSON.parse(JSON.stringify(o)); delete loaded.grantSeq;
  const g = grantRole(loaded, 'sa', 'viewer', { level: 'client', id: 'c2' });
  assert.equal(new Set(loaded.grants.map((x) => x.id)).size, loaded.grants.length, 'duplicate id ' + g.id);
});
test('A2-P6 user ids differing only by whitespace/case are distinct users (addUser allows them)', () => {
  const o = base(); assert.throws(() => addUser(o, { id: 'acc ', name: 'x' }), /already exists|id/, 'addUser accepted "acc " beside "acc"');
});
test('A2-P7 grant by a user with trailing-space variant of a real granter id is refused', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  assert.throws(() => grantRole(o, 'acc', 'viewer', { level: 'client', id: 'c1' }, { by: 'boss ' }));
  assert.throws(() => grantRole(o, 'acc', 'viewer', { level: 'client', id: 'c1' }, { by: 'BOSS' }));
});
test('A2-P8 evaluate on a half-built org returns a denial, never throws', () => {
  for (const org of [{ id: 'o', users: [] }, { id: 'o', users: [{ id: 'u' }], clients: [{ id: 'c' }] }]) {
    assert.doesNotThrow(() => evaluate(org, 'u', 'view', { orgId: 'o', clientId: 'c' }));
  }
});
test('A2-P9 SoD: createdBy compared case/space-insensitively, and via a second self_approve role without approve does not bypass', () => {
  const o = base(); o.roles.push({ id: 'selfonly', name: 'selfonly', actions: ['self_approve'], rank: 1, scope: 'client' });
  grantRole(o, 'acc', 'reviewer', { level: 'client', id: 'c1' }); grantRole(o, 'acc', 'selfonly', { level: 'client', id: 'c1' });
  assert.equal(evaluate(o, 'acc', 'approve', { orgId: 'o1', clientId: 'c1', createdBy: '  ACC ' }).allowed, false);
});
test('A2-P10 team-level deny beats client-level allow and vice versa, regardless of grant order', () => {
  // CHANGED (this call only, assertions untouched): a deny-carrying seed now goes through the explicit bootstrap function, because round 3 removed the deny-only options shape that let an unnamed call mint a role.
  for (const order of [0, 1]) { const o = base(); const a = () => grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' }); const b = () => seedGrant(o, 'acc', 'viewer', { level: 'team', id: 't1' }, { deny: ['edit'] });
  order ? (b(), a()) : (a(), b());
    assert.equal(evaluate(o, 'acc', 'edit', { orgId: 'o1', clientId: 'c1' }).allowed, false); }
});
test('A2-P11 prototype-ish action/user/client names are denied', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  for (const a of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal(evaluate(o, 'boss', a, { orgId: 'o1', clientId: 'c1' }).allowed, false);
  assert.equal(evaluate(o, '__proto__', 'view', { orgId: 'o1', clientId: 'c1' }).allowed, false);
});
