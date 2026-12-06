// Wave 5.1 Phase 2: organization isolation at its source. Written from the design review's items 1 and 4 before the server exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { evaluate } from '../../src/office/permissions.js';

const two = () => {
  const r = createRegistry();
  r.addOrg({ id: 'o-a', name: 'Alpha' }); r.addOrg({ id: 'o-b', name: 'Beta' });
  const a = r.addUser({ orgId: 'o-a', displayId: 'sara' }); const b = r.addUser({ orgId: 'o-b', displayId: 'sara' });
  return { r, a, b };
};

test('R-1 the same display name in two organizations is two different identities', () => {
  const { a, b } = two();
  assert.notEqual(a.userKey, b.userKey);
  assert.match(a.userKey, /^uk-[0-9a-f]{24}$/);
});

test('R-2 a session can only reach its own organization, and there is no way to ask for another by id', () => {
  const { r } = two();
  const org = r.orgFor({ userKey: 'whatever', orgId: 'o-a' });
  assert.equal(org.id, 'o-a');
  assert.throws(() => r.orgFor({ orgId: 'o-c' }), /No such organization/);
  assert.throws(() => r.orgFor({}), /No session organization/);
  assert.equal(r.orgFor.length, 1, 'orgFor must take exactly the session, never a caller-supplied organization id');
});

test('R-3 a mismatched organization object is refused, so handing the engine the wrong org fails closed', () => {
  const { r } = two();
  const orgB = r.orgFor({ orgId: 'o-b' });
  assert.throws(() => r.assertOrg(orgB, { orgId: 'o-a', userKey: 'x' }), /does not match the session/);
});

test('R-4 the engine cannot confuse two people who share a label, because it only ever sees keys', () => {
  const { r, a, b } = two();
  const orgA = r.orgFor({ orgId: 'o-a' }); const orgB = r.orgFor({ orgId: 'o-b' });
  assert.equal(evaluate(orgA, b.userKey, 'view', { orgId: 'o-a', clientId: 'c1' }).allowed, false, 'a user from another org was evaluated as if inside this one');
  assert.equal(evaluate(orgA, a.userKey, 'view', { orgId: 'o-a', clientId: 'c1' }).allowed, false, 'no grant yet, so this must be denied');
});

test('R-5 a user from one organization is not a user of the other, and userFor refuses the mix', () => {
  const { r, a } = two();
  assert.throws(() => r.userFor({ userKey: a.userKey, orgId: 'o-b' }), /No such user/);
  assert.equal(r.userFor({ userKey: a.userKey, orgId: 'o-a' }).displayId, 'sara');
});

test('R-6 display ids are unique inside one organization only, and duplicates are refused there', () => {
  const { r } = two();
  assert.throws(() => r.addUser({ orgId: 'o-a', displayId: 'SARA' }), /already used/);
  assert.doesNotThrow(() => r.addUser({ orgId: 'o-b', displayId: 'omar' }));
});

test('REG-SNAPSHOT toJSON hands back live objects, so a snapshot must be a copy (round 4 H2)', () => {
  // Round 4 H2: the serve rollback kept registry.toJSON() as its snapshot, and that value holds the live org objects. Restoring it
  // put the same mutated objects back, so a change answered 500 stayed live and the next successful write made it durable. This is
  // the mechanism test; the rollback itself is a structuredClone of this value.
  const r = createRegistry();
  r.addOrg({ id: 'o1', name: 'One' });
  const u1 = r.addUser({ orgId: 'o1', displayId: 'nour' });
  const u2 = r.addUser({ orgId: 'o1', displayId: 'nadia' });
  const before = structuredClone(r.toJSON());
  const live = r.toJSON();
  r.orgFor({ orgId: 'o1' }).grants.push({ userId: u2.userKey, roleId: 'accountant', scope: { level: 'org' } });
  // A shallow snapshot is the same object graph: restoring it keeps the grant.
  r.loadJSON(live);
  assert.equal(r.orgFor({ orgId: 'o1' }).grants.length, 1, 'a shallow snapshot was expected to keep the mutation, which is the bug');
  // The copy does not.
  r.loadJSON(before);
  assert.equal(r.orgFor({ orgId: 'o1' }).grants.length, 0, 'a deep snapshot did not undo the change');
  assert.ok(r.userFor({ userKey: u1.userKey, orgId: 'o1' }));
});

test('R-R7-F7 a screen label never occupies a sign-in name after a restart', () => {
  // Round 7 F7: loadJSON registered every person's label in the sign-in-name index, so a restart made another person's label block a
  // real sign-in name with 409 while the two were different people.
  const r = createRegistry();
  r.addOrg({ id: 'o1', name: 'One' });
  r.addUser({ orgId: 'o1', displayId: 'sara', name: 'Sara Haddad' });
  const saved = JSON.parse(JSON.stringify(r.toJSON()));
  const loaded = createRegistry();
  loaded.loadJSON(saved);
  // The label is not a sign-in name: a new person may hold it, and the original person still signs in as sara.
  const made = loaded.addUser({ orgId: 'o1', displayId: 'Sara Haddad', name: 'Another person' });
  assert.match(made.userKey, /^uk-/);
  assert.equal(loaded.findByDisplay('sara').length, 1);
  assert.equal(loaded.findByDisplay('sara haddad').length, 1, 'the label was found as a sign-in name');
  assert.equal(loaded.findByDisplay('sara haddad')[0].userKey, made.userKey);
  // The real duplicate rule still holds: the same sign-in name twice is refused.
  assert.throws(() => loaded.addUser({ orgId: 'o1', displayId: 'SARA' }), (e) => e.code === 'USER_EXISTS');
});
