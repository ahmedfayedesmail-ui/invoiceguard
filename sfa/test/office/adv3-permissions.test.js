// Adversarial round 3: permissions.js. Each test asserts the SAFE behaviour; a failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrg, addUser, addClient, addTeam, assignClient, grantRole, revokeRole, evaluate } from '../../src/office/permissions.js';
const base = () => { const o = createOrg({ id: 'o1', name: 'O' }); for (const u of ['boss', 'sa', 'vic', 'acc', 'mal']) addUser(o, { id: u, name: u }); addClient(o, { id: 'c1', name: 'c1' }); addClient(o, { id: 'c2', name: 'c2' }); addTeam(o, { id: 't1', name: 't1' }); assignClient(o, 't1', 'c1'); return o; };
const R = (c) => ({ orgId: 'o1', clientId: c });

test('A3-P1 an unnamed grant with a token deny ({deny:["view"]}) still mints super_admin: it widens, not narrows', () => {
  const o = base();
  let ok = false; try { grantRole(o, 'mal', 'super_admin', { level: 'org' }, { deny: ['view'] }); ok = true; } catch {}
  assert.equal(ok, false, 'unnamed deny-only call minted super_admin');
});
test('A3-P1b consequence: that user can then grant anything to anyone', () => {
  const o = base(); try { grantRole(o, 'mal', 'org_admin', { level: 'org' }, { deny: ['view'] }); } catch {}
  let ok = false; try { grantRole(o, 'acc', 'super_admin', { level: 'org' }, { by: 'mal' }); ok = true; } catch {}
  assert.equal(ok, false);
});
test('A3-P2 client-scope deny of assign is bypassed by granting at TEAM scope (target scope not covered by a client deny)', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  grantRole(o, 'sa', 'org_admin', { level: 'team', id: 't1' });
  grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }, { by: 'boss', deny: ['assign'] });
  assert.equal(evaluate(o, 'sa', 'assign', R('c1')).allowed, false, 'precondition');
  let ok = false; try { grantRole(o, 'acc', 'accountant', { level: 'team', id: 't1' }, { by: 'sa' }); ok = true; } catch {}
  assert.equal(ok, false, 'sa granted on team t1 (which covers c1) despite a deny of assign on c1');
  assert.equal(evaluate(o, 'acc', 'edit', R('c1')).allowed, false);
});
test('A3-P3 same bypass at ORG scope', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  grantRole(o, 'sa', 'org_admin', { level: 'org' });
  grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }, { by: 'boss', deny: ['assign'] });
  let ok = false; try { grantRole(o, 'acc', 'accountant', { level: 'org' }, { by: 'sa' }); ok = true; } catch {}
  assert.equal(ok, false, 'sa granted an org-wide role despite a deny of assign on c1');
});
test('A3-P4 deny bypass via revoke: sa revokes (team-scope) grant it could not touch at client scope', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  grantRole(o, 'sa', 'org_admin', { level: 'org' });
  const g = grantRole(o, 'vic', 'viewer', { level: 'team', id: 't1' }, { by: 'boss' });
  grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }, { by: 'boss', deny: ['assign'] });
  let ok = false; try { revokeRole(o, g.id, { by: 'sa' }); ok = true; } catch {}
  assert.equal(ok, false);
});
test('A3-P5 a restriction cannot be lifted by a same-rank colleague of the imposer', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' }); grantRole(o, 'sa', 'org_admin', { level: 'org' }); grantRole(o, 'mal', 'org_admin', { level: 'org' });
  grantRole(o, 'vic', 'accountant', { level: 'client', id: 'c1' });
  const d = grantRole(o, 'vic', 'viewer', { level: 'client', id: 'c1' }, { by: 'sa', deny: ['edit'] });
  assert.throws(() => revokeRole(o, d.id, { by: 'mal' }));
});
test('A3-P6 lifting a restriction after the imposer lost their rank: any assign-holder lifts', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' }); const ga = grantRole(o, 'sa', 'org_admin', { level: 'org' }); grantRole(o, 'mal', 'org_admin', { level: 'org' });
  grantRole(o, 'vic', 'accountant', { level: 'client', id: 'c1' });
  const d = grantRole(o, 'vic', 'viewer', { level: 'client', id: 'c1' }, { by: 'sa', deny: ['edit'] });
  revokeRole(o, ga.id, { by: 'boss' });
  assert.throws(() => revokeRole(o, d.id, { by: 'mal' }), undefined, 'restriction lifted by same-rank peer once imposer was demoted');
});
test('A3-P7 revoke by a user on their own grant carrying a deny disguised inside a role grant (role+deny in one grant)', () => {
  const o = base(); grantRole(o, 'boss', 'super_admin', { level: 'org' });
  const d = grantRole(o, 'vic', 'accountant', { level: 'client', id: 'c1' }, { by: 'boss', deny: ['delete'] });
  grantRole(o, 'vic', 'org_admin', { level: 'client', id: 'c2' }, { by: 'boss' });
  assert.throws(() => revokeRole(o, d.id, { by: 'vic' }));
});
test('A3-P8 grant ids stay monotonic when a high id is removed by tampering/revoke of the last grant (no id reuse)', () => {
  const o = base(); const a = grantRole(o, 'boss', 'super_admin', { level: 'org' }); const b = grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }); revokeRole(o, b.id, { by: 'boss' });
  const c = grantRole(o, 'sa', 'viewer', { level: 'client', id: 'c1' }); assert.notEqual(c.id, b.id);
  assert.ok(a);
});
test('A3-P9 loaded org with look-alike users ("acc" and "acc ") is not made evaluable as a different identity', () => {
  const o = base(); o.users.push({ id: 'acc ', name: 'x' }); o.users.push({ id: 'ACC', name: 'y' });
  grantRole(o, 'acc ', 'accountant', { level: 'client', id: 'c1' });
  assert.equal(evaluate(o, 'acc', 'edit', R('c1')).allowed, false);
});
