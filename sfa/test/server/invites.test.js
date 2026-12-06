// Wave 5.1 Phase 2: invitations. Design review item 16.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createCredentialStore } from '../../src/server/login.js';
import { createInvites } from '../../src/server/invites.js';
import { grantRole, addClient, revokeRole } from '../../src/office/permissions.js';

const world = () => {
  let t = 1_700_000_000_000;
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const lead = registry.addUser({ orgId: 'o1', displayId: 'lead' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Client one' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const leadGrant = grantRole(org, lead.userKey, 'finance_manager', { level: 'client', id: 'c1' });
  const audit = createAuditLog({ now: () => t });
  const credentials = createCredentialStore();
  const invites = createInvites({ registry, audit, credentials, now: () => t });
  const advance = (ms) => { t += ms; };
  return { registry, org, owner, lead, leadGrant, audit, credentials, invites, advance, as: (w) => ({ userKey: w.userKey, orgId: 'o1' }) };
};

test('I-1 an owner can invite a new person, and the token is stored only as a hash', () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  assert.ok(token.length >= 40);
  assert.equal(JSON.stringify(w.invites.dump()).includes(token), false, 'the raw token is in the store');
});

test('I-2 redeeming creates exactly one user with the invited role, and a second redemption of the same token fails', async () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const first = await w.invites.redeem({ token, password: 'a-very-long-password' });
  assert.match(first.userKey, /^uk-/);
  assert.equal(w.org.grants.filter((g) => g.userId === first.userKey && g.roleId === 'accountant').length, 1);
  await assert.rejects(() => w.invites.redeem({ token, password: 'a-very-long-password' }), /cannot be used/);
});

test('I-3 unknown, expired and revoked tokens give one identical refusal', async () => {
  const w = world();
  const a = w.invites.create(w.as(w.owner), { displayId: 'x1', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const b = w.invites.create(w.as(w.owner), { displayId: 'x2', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  w.invites.revoke(w.as(w.owner), { token: b.token });
  const messages = [];
  for (const token of ['nonsense-token', b.token]) { try { await w.invites.redeem({ token, password: 'a-very-long-password' }); } catch (e) { messages.push(e.message); } }
  w.advance(25 * 60 * 60 * 1000);
  try { await w.invites.redeem({ token: a.token, password: 'a-very-long-password' }); } catch (e) { messages.push(e.message); }
  assert.equal(new Set(messages).size, 1, 'the refusals differ: ' + JSON.stringify(messages));
});

test('I-4 an inviter cannot invite into a role at or above their own, and one without assign cannot invite at all', () => {
  const w = world();
  // lead holds finance_manager on c1 and therefore no "assign": the first refusal is authority, not rank.
  assert.throws(() => w.invites.create(w.as(w.lead), { displayId: 'boss', roleId: 'viewer', scope: { level: 'client', id: 'c1' } }), /do not hold assign/);
  // Give lead a role that does carry assign, then the rank rule is what refuses.
  const leadGrant = w.org.grants.find((g) => g.userId === w.lead.userKey);
  revokeRole(w.org, leadGrant.id, { by: w.owner.userKey });
  grantRole(w.org, w.lead.userKey, 'org_admin', { level: 'org' });
  assert.throws(() => w.invites.create(w.as(w.lead), { displayId: 'boss', roleId: 'super_admin', scope: { level: 'org' } }), /at or above your own/);
});

test('I-5 an inviter demoted before redemption cannot mint the grant', async () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  // Demote the inviter directly: the last owner cannot revoke their own grant through the engine, so the test removes it the way
  // an administrator's change would land in the stored organization.
  w.org.grants = w.org.grants.filter((g) => g.userId !== w.owner.userKey);
  await assert.rejects(() => w.invites.redeem({ token, password: 'a-very-long-password' }), /cannot be used/);
  assert.equal(w.registry.findByDisplay('sara').length, 0, 'a user was created despite the inviter losing authority');
});

test('I-6 the redeem request cannot choose a role or an organization', async () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'viewer', scope: { level: 'client', id: 'c1' } });
  const made = await w.invites.redeem({ token, password: 'a-very-long-password', roleId: 'super_admin', orgId: 'o-other' });
  const grants = w.org.grants.filter((g) => g.userId === made.userKey);
  assert.deepEqual(grants.map((g) => g.roleId), ['viewer'], 'the redeem body chose the role');
});

test('I-REDEEM-1 a short password leaves no orphan user and does not consume the token', async () => {
  // A security reviewer redeemed with a short password: addUser succeeded, the credential was refused, and the name was now taken
  // with the token unconsumed, so every retry failed. Everything is validated before anything is written now.
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const usersBefore = w.registry.listUsers('o1').length;
  await assert.rejects(() => w.invites.redeem({ token, password: 'short' }), /cannot be used|password/i);
  assert.equal(w.registry.listUsers('o1').length, usersBefore, 'a user was created for a refused redemption');
  assert.equal(w.registry.findByDisplay('sara').length, 0, 'the sign-in name was taken by a refused redemption');
  const ok = await w.invites.redeem({ token, password: 'a-very-long-password' });
  assert.match(ok.userKey, /^uk-/);
});

test('I-REDEEM-2 an inviter who lost authority leaves no orphan user and revokes the token', async () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  // Demote the inviter by editing the grant list directly: the engine refuses to let an owner revoke their own last grant.
  w.org.grants = w.org.grants.filter((g) => g.userId !== w.owner.userKey);
  grantRole(w.org, w.owner.userKey, 'viewer', { level: 'org' });
  const usersBefore = w.registry.listUsers('o1').length;
  await assert.rejects(() => w.invites.redeem({ token, password: 'a-very-long-password' }), /cannot be used/);
  assert.equal(w.registry.listUsers('o1').length, usersBefore, 'a user was created for a refused redemption');
});

test('I-REDEEM-3 a person added by an admin gets a one-time token that sets their password', async () => {
  // The security reviewer found that a person added through the API had no credential at all and no way to get one, so the second
  // member of a team could never sign in. Adding a person now hands back a one-time token for that person.
  const w = world();
  const added = w.registry.addUser({ orgId: 'o1', displayId: 'omar' });
  const { token, expiresAt } = w.invites.createForExisting(w.as(w.owner), { userKey: added.userKey });
  assert.ok(token.length >= 40);
  assert.ok(expiresAt > 0);
  assert.equal(w.credentials.has(added.userKey), false, 'a password was set before redemption');
  const out = await w.invites.redeem({ token, password: 'a-very-long-password' });
  assert.equal(out.userKey, added.userKey);
  assert.equal(w.credentials.has(added.userKey), true);
  assert.equal(w.registry.findByDisplay('omar').length, 1, 'a second user was created');
  await assert.rejects(() => w.invites.redeem({ token, password: 'a-very-long-password' }), /cannot be used/);
});

test('I-NAME-1 a name used in another organization does not block this organization\'s invitation (M3)', async () => {
  // Round 2 security M3: redemption refused with name-taken when the name existed anywhere on the server, so one organization
  // could squat a name and stop another organization inviting a person by it. A display name is a label inside one organization.
  const w = world();
  w.registry.addOrg({ id: 'o2', name: 'Two' });
  const stranger = w.registry.addUser({ orgId: 'o2', displayId: 'sara' });
  assert.match(stranger.userKey, /^uk-/);
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const made = await w.invites.redeem({ token, password: 'a-very-long-password' });
  assert.equal(w.registry.userFor({ userKey: made.userKey, orgId: 'o1' }).displayId, 'sara');
  assert.notEqual(made.userKey, stranger.userKey);
});

test('I-LOAD-1 a token that sets an existing person\'s password survives a restart (M4)', async () => {
  // Round 2 security M4: the loader dropped every row without a roleId, which is exactly the shape of a one-time token for a
  // person who already exists, so those tokens died on restart and the person could never set a password.
  const w = world();
  const sara = w.registry.addUser({ orgId: 'o1', displayId: 'sara' });
  grantRole(w.org, sara.userKey, 'accountant', { level: 'client', id: 'c1' });
  const { token } = w.invites.createForExisting(w.as(w.owner), { userKey: sara.userKey });
  const saved = JSON.parse(JSON.stringify(w.invites.dump()));
  const fresh = createInvites({ registry: w.registry, audit: w.audit, credentials: w.credentials, now: () => 1_700_000_000_000 });
  fresh.load(saved);
  const made = await fresh.redeem({ token, password: 'a-very-long-password' });
  assert.equal(made.userKey, sara.userKey);
  assert.equal(w.credentials.has(sara.userKey), true, 'the redeemed token set no password');
});

test('I-EXISTING-1 a token for a person who already has a password cannot set a second one (round 4 H1)', async () => {
  // Round 4 H1: a hard kill between the credentials write and the invites write left the token unused on disk after it had set the
  // password. After a restart the same token set a new password, so the attacker's password worked and the owner's did not. A
  // credential that already exists makes the token dead.
  const w = world();
  const revoked = [];
  const sessions = { revokeAllForUser: (userKey) => { revoked.push(userKey); } };
  const invites = createInvites({ registry: w.registry, audit: w.audit, credentials: w.credentials, sessions, now: () => Date.now() });
  const made = w.registry.addUser({ orgId: 'o1', displayId: 'sara' });
  const { token } = invites.createForExisting(w.as(w.owner), { userKey: made.userKey });
  const first = await invites.redeem({ token, password: 'a-very-long-password' });
  assert.equal(first.userKey, made.userKey);
  assert.deepEqual(revoked, [made.userKey], 'the sessions opened with the old password were not revoked');
  // Simulate the interrupted write: the credential exists, the token is still unused on disk.
  const dump = invites.dump().map((rec) => ({ ...rec, usedAt: null }));
  invites.load(dump);
  await assert.rejects(() => invites.redeem({ token, password: 'attacker-password-1' }), (e) => e.rule === 'already-set');
  // The password the person set is the one that still works, and the token is spent.
  assert.ok(w.credentials.get(made.userKey));
  await assert.rejects(() => invites.redeem({ token, password: 'another-long-password' }), (e) => e.rule === 'invalid-token');
});

test('I-M5 a saved invitation that cannot be read refuses the load instead of being dropped (round 4 M5)', () => {
  // Round 4 M5: a malformed row was silently dropped on load, which undoes the guarantee that a missing file refuses the start: an
  // invitation an admin handed out would stop working and nothing would say so.
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'sara', roleId: 'accountant', scope: { level: 'org' } });
  const rows = w.invites.dump();
  assert.equal(rows.length, 1);
  assert.throws(() => w.invites.load([...rows, { hash: 'abc', orgId: 'o1' }]), (e) => e.name === 'InviteRefused' && e.rule === 'bad-rows');
  assert.throws(() => w.invites.load({ not: 'a list' }), (e) => e.name === 'InviteRefused');
  w.invites.load(rows);
  assert.equal(w.invites.dump().length, 1);
  void token;
});

test('R5-LOW 4 an invitation scope is a shape, not a word', () => {
  // Round 5 security LOW: POST /api/org/invites with "scope":"client" returned 201 and stored the string as the scope.
  const w = world();
  const s = w.as(w.owner);
  for (const bad of ['client', 'org', 5, [], { level: 'everything' }, { level: 'client' }, { level: 'client', id: '' }]) {
    assert.throws(() => w.invites.create(s, { displayId: 'newbie', roleId: 'accountant', scope: bad }), (e) => e.rule === 'bad-scope', 'accepted a scope of ' + JSON.stringify(bad));
  }
  // The two shapes that are real still work.
  assert.ok(w.invites.create(s, { displayId: 'a1', roleId: 'accountant', scope: { level: 'org' } }).token);
  assert.ok(w.invites.create(s, { displayId: 'a2', roleId: 'viewer', scope: { level: 'client', id: 'c1' } }).token);
});

test('R5-UX6 a sign-in name is a name, one live invitation per name, and the list never carries a token', async () => {
  const w = world();
  const s = w.as(w.owner);
  assert.throws(() => w.invites.create(s, { displayId: 'x y!', roleId: 'accountant' }), (e) => e.rule === 'bad-display-id');
  const made = w.invites.create(s, { displayId: 'newbie', roleId: 'accountant' });
  assert.throws(() => w.invites.create(s, { displayId: 'NEWBIE', roleId: 'viewer' }), (e) => e.rule === 'already-invited');
  const rows = w.invites.list(s);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].displayId, 'newbie');
  const serialised = JSON.stringify(rows);
  assert.ok(!serialised.includes(made.token), 'the list carried the token');
  // Revoking by the short id the list shows, without ever seeing the token.
  const out = w.invites.revoke(s, { id: rows[0].id });
  assert.equal(out.revoked, true);
  assert.deepEqual(w.invites.list(s), []);
  await assert.rejects(() => w.invites.redeem({ token: made.token, password: 'a-long-password-1' }), (e) => e.rule === 'invalid-token');
});

test('R6-UX-M3 an invitation for a name that already has an account is refused, with the route to change their role', () => {
  // Round 6 UX M3: the page handed out a live-looking link for a name that already existed, and redeeming it answered "that
  // invitation cannot be used". The account was safe, but the owner was told it worked.
  const w = world();
  const s = w.as(w.owner);
  w.registry.addUser({ orgId: 'o1', displayId: 'sara', name: 'Sara' });
  assert.throws(() => w.invites.create(s, { displayId: 'sara', roleId: 'viewer' }), (e) => e.rule === 'name-taken');
  assert.throws(() => w.invites.create(s, { displayId: 'SARA', roleId: 'viewer' }), (e) => e.rule === 'name-taken', 'the check is case-sensitive, so a look-alike name got through');
});

test('R6-UX-M4 an invitation for a client that does not exist says which field is wrong', () => {
  const w = world();
  const s = w.as(w.owner);
  assert.throws(() => w.invites.create(s, { displayId: 'newbie', roleId: 'viewer', scope: { level: 'client', id: 'nope-9' } }), (e) => e.rule === 'unknown-client');
});

test('R8-L5 an invitation is created only at a rank the inviter holds at the scope it is for', async () => {
  // Round 8 security L5: a client-scoped finance_manager grant (rank 60) let an org-level assign role (rank 30) mint an org invitation
  // for a rank-50 role. The create answered 201 with a token, and redeeming it was refused, so the admin was told it worked and the
  // person could never use the link. The rank that counts is the one covering the scope the invitation is for, as at redeem.
  const w = world();
  const cas = w.registry.addUser({ orgId: 'o1', displayId: 'cassign' });
  w.org.roles.push({ id: 'cassign', name: 'Client assigner', rank: 30, actions: ['view', 'assign'] });
  grantRole(w.org, cas.userKey, 'cassign', { level: 'org' });
  grantRole(w.org, cas.userKey, 'finance_manager', { level: 'client', id: 'c1' });
  assert.throws(() => w.invites.create(w.as(cas), { displayId: 'newperson', roleId: 'accountant', scope: { level: 'org' } }), /at or above your own|rank/i, 'an org invitation above the inviter\'s org rank was created');
  // At the client scope, where the inviter does hold rank 60, the invitation is created and can be redeemed.
  const made = w.invites.create(w.as(cas), { displayId: 'newperson', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  const out = await w.invites.redeem({ token: made.token, displayId: 'newperson', password: 'a-very-long-password' });
  assert.ok(out && out.userKey, 'the invitation it said it made cannot be redeemed');
});

// Mutation survivor 2009 (wave 5.1 run): the redemption-time name check was switched off and nothing failed. Create already refuses a taken name, so
// no test ever put an account in the way AFTER the invitation was made. That is the real case: two invitations, or an invitation and a direct add,
// for one name. Redeeming must refuse and must not add a second person with the same sign-in name.
test('S-9 an invitation made before the name was taken cannot be redeemed into a second account with the same name', async () => {
  const w = world();
  const { token } = w.invites.create(w.as(w.owner), { displayId: 'latecomer', roleId: 'accountant', scope: { level: 'client', id: 'c1' } });
  w.registry.addUser({ orgId: 'o1', displayId: 'latecomer' });
  await assert.rejects(() => w.invites.redeem({ token, password: 'a-very-long-password' }), (e) => e.rule === 'name-taken');
  assert.equal(w.registry.findByDisplay('latecomer', 'o1').length, 1, 'a second account with the same name was created');
});
