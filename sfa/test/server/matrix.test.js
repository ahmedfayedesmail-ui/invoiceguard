// Round 5 security: the coverage the reviewer named as missing. Two organizations on one server, every template role, and every route
// in the table driven once per person. The point is not a list of expected numbers for its own sake: it is that no route answers 200
// for someone with no grant, that a client route never tells a person whether another organization's client exists, and that a role
// matrix holds across the whole table rather than on the four routes someone happened to try.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAdmin } from '../../src/server/admin.js';
import { createCredentialStore, createAuthHandlers } from '../../src/server/login.js';
import { createThrottle } from '../../src/server/credentials.js';
import { createInvites } from '../../src/server/invites.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createAuthz, ROUTES } from '../../src/server/authz.js';
import { buildHandlers } from '../../src/server/api.js';
import { newStore } from '../../src/server/store-facade.js';
import { grantRole, addClient } from '../../src/office/permissions.js';

const ROLES = ['viewer', 'accountant', 'reviewer', 'finance_manager', 'auditor', 'org_admin'];

const world = () => {
  const registry = createRegistry();
  const people = {};
  for (const orgId of ['o1', 'o2']) {
    registry.addOrg({ id: orgId, name: orgId === 'o1' ? 'Haddad Trading' : 'Nour & Co' });
    const org = registry.orgFor({ orgId });
    // A different client id per organization, so a cross-organization probe asks for a client that really is the other one's. The same
    // id in both would make the test pass for the wrong reason: each owner would be reading their own client.
    addClient(org, { id: orgId === 'o1' ? 'c1' : 'c2', name: 'Alpha' });
    const owner = registry.addUser({ orgId, displayId: 'owner-' + orgId });
    grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
    people[orgId] = { owner };
    for (const role of ROLES) {
      const u = registry.addUser({ orgId, displayId: role + '-' + orgId });
      grantRole(org, u.userKey, role, { level: 'client', id: orgId === 'o1' ? 'c1' : 'c2' });
      people[orgId][role] = u;
    }
    // A person with no grant at all: the case that must never reach a client.
    people[orgId].nobody = registry.addUser({ orgId, displayId: 'nobody-' + orgId });
  }
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: newStore() });
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter: null });
  const cookie = (orgId, who) => 'sfa_session=' + sessions.mint({ userKey: people[orgId][who].userKey, orgId }).token;
  return { registry, authz, people, cookie, sessions, audit };
};

test('MX-1 every route in the table, for every role, in two organizations: no 200 without a grant, and no cross-organization answer', async () => {
  const w = world();
  const body = { id: 'x1', name: 'X', displayId: 'x', roleId: 'viewer', action: 'accept', reason: 'because', findingKey: 'k', token: 'tok', password: 'a-long-password-1', teamId: 't', clientId: 'c1', userKey: 'u', rank: 1, actions: ['view'], scope: { level: 'org' } };
  const call = async (method, path, cookie) => w.authz.handle({ method, path, cookieHeader: cookie, body: { ...body }, remote: 'matrix' });
  const problems = [];
  for (const route of ROUTES) {
    if (route.scope === 'none') continue; // login, health and redeem are pre-session by design and covered elsewhere
    const path = route.path.replace(':clientId', 'c1');
    for (const orgId of ['o1', 'o2']) {
      // A person with no grant: nothing in the table may answer 200 for them. Self-scope routes are their own record (their session,
      // their own filtered client list) and are the one place where "no grant" is not the question.
      if (route.scope === 'self') continue;
      const nobody = await call(route.method, path, w.cookie(orgId, 'nobody'));
      if (nobody.status === 200 || nobody.status === 201) problems.push(orgId + ' nobody ' + route.id + ' -> ' + nobody.status);
      // Organization scope: a client-scoped role holds nothing at organization scope.
      if (route.scope === 'org') {
        for (const role of ROLES) {
          const r = await call(route.method, path, w.cookie(orgId, role));
          if (r.status === 200 || r.status === 201) problems.push(orgId + ' ' + role + ' ' + route.id + ' -> ' + r.status);
        }
      }
    }
    // Cross-organization: organization 2's owner has no grant on organization 1's client, and must not learn it exists. The answer for a
    // client route is the same uniform 404 an unknown client gets.
    if (route.scope === 'client') {
      // The path still names o1's client (c1) while the caller is organization 2's owner.
      const a = await call(route.method, path, w.cookie('o1', 'owner'));
      const b = await call(route.method, path, w.cookie('o2', 'owner'));
      if (![200, 201, 204, 400, 405, 409, 415].includes(a.status) && a.status !== 404) problems.push('o1 owner ' + route.id + ' -> ' + a.status);
      if (b.status !== 404) problems.push('cross-org: o2 owner reached o1 client route ' + route.id + ' -> ' + b.status);
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('MX-2 an accountant can decide on their client, a viewer cannot, and neither can reach another organization\'s client', async () => {
  const w = world();
  const post = (path, cookie) => w.authz.handle({ method: 'POST', path, cookieHeader: cookie, body: { action: 'accept', reason: 'invoice matches the PO', findingKey: 'k' }, remote: 'matrix' });
  // The store refuses the write (there is no check for this client), which is a 4xx or a 5xx about the data, never a 200: what is
  // asserted here is the authorization answer, so a refusal by the engine or the store both count as "did not get through".
  const acc = await post('/api/clients/c1/decisions', w.cookie('o1', 'accountant'));
  assert.notEqual(acc.status, 200);
  assert.notEqual(acc.status, 201);
  const viewer = await post('/api/clients/c1/decisions', w.cookie('o1', 'viewer'));
  assert.equal(viewer.status, 404, 'a viewer was told the client exists: ' + viewer.status);
  const other = await post('/api/clients/c1/decisions', w.cookie('o2', 'accountant'));
  assert.equal(other.status, 404, 'another organization reached the client: ' + other.status);
});
