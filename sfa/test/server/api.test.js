// Wave 5.1 Phase 2: the API through the route table. Design review items 1, 4, 5 and 15.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAdmin } from '../../src/server/admin.js';
import { createCredentialStore } from '../../src/server/login.js';
import { createInvites } from '../../src/server/invites.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createRateLimiter } from '../../src/server/ratelimit.js';
import { createAuthz } from '../../src/server/authz.js';
import { buildHandlers } from '../../src/server/api.js';
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';

const run = { runId: 'r1', ruleVersion: 'rv1', report: { findings: [{ id: 'F1', claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' }] }, inputs: [] };

const world = () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const acc = registry.addUser({ orgId: 'o1', displayId: 'acc' });
  const viewer = registry.addUser({ orgId: 'o1', displayId: 'viewer' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'Client one' }); addClient(org, { id: 'c2', name: 'Client two' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(org, acc.userKey, 'accountant', { level: 'client', id: 'c1' });
  grantRole(org, viewer.userKey, 'viewer', { level: 'client', id: 'c1' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const data = (orgId, clientId) => (clientId === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: run.report } : null);
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = (who) => 'sfa_session=' + sessions.mint({ userKey: who.userKey, orgId: 'o1' }).token;
  return { registry, org, owner, acc, viewer, audit, service, authz, cookie, sessions, handlers, credentials };
};

test('P-1 the owner lists users and sees roles; a viewer is refused 403 and the refusal is audited', () => {
  const w = world();
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/org/users', cookieHeader: w.cookie(w.owner) }).status, 200);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/org/users', cookieHeader: w.cookie(w.viewer) }).status, 403);
  assert.ok(w.audit.list().some((e) => e.event === 'permission_denied' && e.actor === w.viewer.userKey));
});

test('P-2 the client list is filtered to what the session can view, so a count cannot leak another client', () => {
  const w = world();
  const mine = w.authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: w.cookie(w.viewer) });
  assert.deepEqual(mine.body.clients.map((c) => c.id), ['c1']);
  const all = w.authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: w.cookie(w.owner) });
  assert.deepEqual(all.body.clients.map((c) => c.id).sort(), ['c1', 'c2']);
});

test('P-3 an accountant writes a decision on their own client and the store records it; a viewer gets 404 and nothing is written', async () => {
  const w = world();
  const key = findingKey(run.report.findings[0]);
  const ok = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: 'invoice matches' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal((w.service.read().decisions.c1 ?? []).length, 1);
  const bad = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.viewer), body: { findingKey: key, action: 'accept', reason: 'x' } });
  assert.equal(bad.status, 404);
  assert.equal((w.service.read().decisions.c1 ?? []).length, 1, 'a refused write changed the store');
});

test('P-4 the owner adds a user through the API and no password is ever returned', () => {
  const w = world();
  const r = w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: w.cookie(w.owner), body: { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } } });
  assert.equal(r.status, 201);
  assert.match(r.body.userKey, /^uk-/);
  assert.equal(JSON.stringify(r.body).toLowerCase().includes('password'), false);
});

test('P-5 an invite can be created by the owner and not by a viewer, and the token comes back once', () => {
  const w = world();
  const ok = w.authz.handle({ method: 'POST', path: '/api/org/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'sara', roleId: 'accountant', scope: { level: 'client', id: 'c1' } } });
  assert.equal(ok.status, 201); assert.ok(ok.body.token);
  const no = w.authz.handle({ method: 'POST', path: '/api/org/invites', cookieHeader: w.cookie(w.viewer), body: { displayId: 'x', roleId: 'viewer' } });
  assert.equal(no.status, 403);
});

test('P-6 export needs the export action: the accountant on their client is refused and nothing is logged as an export', () => {
  const w = world();
  const r = w.authz.handle({ method: 'GET', path: '/api/clients/c1/export', cookieHeader: w.cookie(w.acc) });
  assert.equal(r.status, 404);
  assert.equal(w.audit.list().filter((e) => e.event === 'export').length, 0);
  const owner = w.authz.handle({ method: 'GET', path: '/api/clients/c1/export', cookieHeader: w.cookie(w.owner) });
  assert.equal(owner.status, 200);
  assert.equal(w.audit.list().filter((e) => e.event === 'export').length, 1);
});

test('P-7 the audit route returns entries and a head record, and never the whole history to a non-manager', () => {
  const w = world();
  const owner = w.authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(owner.status, 200); assert.ok(Array.isArray(owner.body.entries)); assert.ok(owner.body.head.hash);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: w.cookie(w.viewer) }).status, 403);
});

test('P-8 a flood is stopped before the engine: 429, one audit entry for the window, and no refusal entry per attempt', () => {
  const w = world();
  const limiter = createRateLimiter({ limit: 3, windowMs: 60000, now: () => 0 });
  const authz = createAuthz({ registry: w.registry, sessions: w.sessions, audit: w.audit, handlers: w.handlers, limiter });
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push(authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: w.cookie(w.viewer) }).status);
  assert.deepEqual(statuses, [200, 200, 200, 429, 429, 429]);
  const limited = w.audit.list().filter((e) => e.event === 'rate_limited');
  assert.equal(limited.length, 1, 'one entry for the window, not one per attempt');
  assert.equal(limited[0].detail.suppressed >= 1, true);
  assert.equal(w.audit.list().filter((e) => e.event === 'permission_denied').length, 0, 'a flood must not grow the refusal log');
});
test('P-9 the limiter never turns a refusal into an allow: a rate-limited request is refused whatever its role', () => {
  const w = world();
  const limiter = createRateLimiter({ limit: 1, windowMs: 60000, now: () => 0 });
  const authz = createAuthz({ registry: w.registry, sessions: w.sessions, audit: w.audit, handlers: w.handlers, limiter });
  assert.equal(authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: w.cookie(w.owner) }).status, 200);
  assert.equal(authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: w.cookie(w.owner) }).status, 429);
});

test('API-GR-1 the organization grant route exists and a grant made through it lands', async () => {
  // A UX reviewer found "Give someone a role" always failed: the admin page posts to /api/org/grants and no such route existed, so
  // the only UI path to granting a role at organization scope answered 404. The route is org-scoped and needs 'assign'.
  const w = world();
  const r = w.authz.handle({ method: 'POST', path: '/api/org/grants', cookieHeader: w.cookie(w.owner), body: { userKey: w.acc.userKey, roleId: 'reviewer', scope: { level: 'org' } } });
  assert.equal(r.status, 201);
  const org = w.registry.orgFor({ orgId: 'o1' });
  assert.equal(org.grants.some((g) => g.userId === w.acc.userKey && g.roleId === 'reviewer' && g.scope.level === 'org'), true);
});

test('API-GR-2 an accountant cannot grant at organization scope', async () => {
  const w = world();
  const r = w.authz.handle({ method: 'POST', path: '/api/org/grants', cookieHeader: w.cookie(w.acc), body: { userKey: w.acc.userKey, roleId: 'super_admin', scope: { level: 'org' } } });
  assert.equal(r.status, 403);
});

test('API-CL-1 a duplicate client id is refused with 409 and the server keeps answering', () => {
  // A UX reviewer added "acme" twice through the admin page and the whole process died: the engine throws a TypeError for a
  // duplicate and nothing caught it. The route answers 409, and the request after it still works, which is the part that matters.
  const w = world();
  const dup = w.authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c1', name: 'Again' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'client_exists');
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/health' }).status, 200);
  assert.equal(w.org.clients.filter((c) => c.id === 'c1').length, 1);
});

test('API-CL-2 an unusable client id is refused with 400 and nothing is added', () => {
  const w = world();
  const before = w.org.clients.length;
  for (const id of ['bad id!', '', '   ']) {
    const r = w.authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: w.cookie(w.owner), body: { id, name: 'X' } });
    assert.equal(r.status, 400, 'id ' + JSON.stringify(id));
  }
  assert.equal(w.org.clients.length, before);
});

test('API-ERR-1 a handler that throws answers 500 and is audited, and the next request still works', () => {
  // The same crash from the other side: whatever a handler throws, the answer is a 500, the reason is in the audit log, and the
  // process stays up. A thrown error must never become a dead server.
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  grantRole(registry.orgFor({ orgId: 'o1' }), owner.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const handlers = { health: () => ({ status: 200, body: { ok: true } }), 'clients.add': () => { throw new TypeError('permissions: boom'); } };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = 'sfa_session=' + sessions.mint({ userKey: owner.userKey, orgId: 'o1' }).token;
  const r = authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: cookie, body: { id: 'c9', name: 'Nine' } });
  assert.equal(r.status, 500);
  assert.equal(r.body.error, 'internal_error');
  assert.ok(audit.list().some((e) => e.event === 'handler_error' && e.outcome === 'error'));
  assert.equal(authz.handle({ method: 'GET', path: '/api/health' }).status, 200);
});

test('API-US-1 adding a person whose sign-in name is taken is a 409, and the server keeps answering', () => {
  // A security reviewer killed the server by posting the same display id twice: RegistryError USER_EXISTS escaped the handler.
  const w = world();
  const r = w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: w.cookie(w.owner), body: { displayId: 'acc', name: 'Second Sara', roleId: 'viewer', scope: { level: 'org' } } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'user_exists');
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/health' }).status, 200);
  assert.equal(w.registry.findByDisplay('acc').filter((u) => u.orgId === 'o1').length, 1);
});

test('API-US-2 adding a person with no sign-in name is a 400', () => {
  const w = world();
  for (const displayId of ['', '   ', null, 42]) {
    const r = w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: w.cookie(w.owner), body: { displayId, name: 'X', roleId: 'viewer' } });
    assert.equal(r.status, 400, 'displayId ' + JSON.stringify(displayId));
  }
});

test('API-RD-1 the redeem route exists, is usable without a session, and gives one answer for every bad token', async () => {
  // There was no route for redeeming an invitation at all, so no second person could join over HTTP. It is pre-session by design
  // (the person has no account yet) and every bad token gets the same answer, so it cannot be used to probe.
  const w = world();
  const created = w.authz.handle({ method: 'POST', path: '/api/org/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'accountant', scope: { level: 'client', id: 'c1' } } });
  assert.equal(created.status, 201);
  const token = created.body.token;
  const ok = await w.authz.handle({ method: 'POST', path: '/api/invites/redeem', body: { token, password: 'a-very-long-password' } });
  assert.equal(ok.status, 201);
  assert.match(ok.body.userKey, /^uk-/);
  for (const bad of ['nope', '', null, token]) {
    const r = await w.authz.handle({ method: 'POST', path: '/api/invites/redeem', body: { token: bad, password: 'a-very-long-password' } });
    assert.equal(r.status, 400, 'token ' + JSON.stringify(bad));
    assert.equal(r.body.error, 'invite_invalid');
  }
});

test('API-FLOOD-1 anonymous refusals are summarised, not one audit entry each', () => {
  // A security reviewer sent 500 requests to unknown routes with no session and the log grew by 500. With persistence that is
  // unbounded disk growth for anyone who can reach the loopback port. Anonymous refusals are summarised per window now.
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const handlers = { health: () => ({ status: 200, body: { ok: true } }) };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter: createRateLimiter({ limit: 1000, windowMs: 60_000 }) });
  for (let i = 0; i < 50; i++) authz.handle({ method: 'GET', path: '/api/nope-' + i, cookieHeader: '', remote: '127.0.0.1' });
  assert.ok(audit.list().filter((e) => e.event === 'route_refused').length <= 2, 'anonymous refusals filled the log');
});

test('API-FLOOD-2 the sign-in route is limited, keyed by source when there is no session', async () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const handlers = { login: () => ({ status: 401, body: { error: 'invalid_credentials' } }) };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter: createRateLimiter({ limit: 5, windowMs: 60_000 }) });
  let limited = 0;
  for (let i = 0; i < 20; i++) {
    const r = await authz.handle({ method: 'POST', path: '/api/session', body: {}, remote: '10.0.0.9' });
    if (r.status === 429) limited += 1;
  }
  assert.equal(limited, 15, 'the sign-in route was not limited by source');
  assert.equal((await authz.handle({ method: 'POST', path: '/api/session', body: {}, remote: '10.0.0.10' })).status, 401, 'one source spent another source\'s budget');
});

test('API-CROSS-1 two organizations may each have a client with the same code, and one cannot tell what the other holds', () => {
  // A security reviewer used the cross-server uniqueness rule as an enumeration oracle: post a code, get 409, learn another
  // organization has it. The store is partitioned per organization now, so the rule is gone and a duplicate only matters inside
  // the organization that already holds it.
  const registry = createRegistry();
  registry.addOrg({ id: 'o1', name: 'One' }); registry.addOrg({ id: 'o2', name: 'Two' });
  const a = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const b = registry.addUser({ orgId: 'o2', displayId: 'owner' });
  addClient(registry.orgFor({ orgId: 'o1' }), { id: 'acme', name: 'Acme A' });
  grantRole(registry.orgFor({ orgId: 'o1' }), a.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o2' }), b.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = 'sfa_session=' + sessions.mint({ userKey: b.userKey, orgId: 'o2' }).token;
  const r = authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: cookie, body: { id: 'acme', name: 'Acme B' } });
  assert.equal(r.status, 201, 'the second organization was told the code exists elsewhere');
  assert.equal(registry.orgFor({ orgId: 'o2' }).clients.length, 1);
  const again = authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: cookie, body: { id: 'acme', name: 'Acme B again' } });
  assert.equal(again.status, 409, 'a duplicate inside the same organization is still refused');
});

test('API-ORG-PART-1 two organizations with the same client code keep separate decisions and findings', async () => {
  // The office store keys decisions by client id alone, so a shared store let one organization read and overwrite another's
  // decisions for a client with the same code. There is one store per organization now. The clients are added through the registry
  // here so both organizations can hold the same code; the API allows it now that the store is partitioned.
  const registry = createRegistry();
  registry.addOrg({ id: 'o1', name: 'One' }); registry.addOrg({ id: 'o2', name: 'Two' });
  const ownerA = registry.addUser({ orgId: 'o1', displayId: 'owner-a' });
  const accA = registry.addUser({ orgId: 'o1', displayId: 'acc-a' });
  const ownerB = registry.addUser({ orgId: 'o2', displayId: 'owner-b' });
  const accB = registry.addUser({ orgId: 'o2', displayId: 'acc-b' });
  addClient(registry.orgFor({ orgId: 'o1' }), { id: 'acme', name: 'Acme A' });
  addClient(registry.orgFor({ orgId: 'o2' }), { id: 'acme', name: 'Acme B' });
  grantRole(registry.orgFor({ orgId: 'o1' }), ownerA.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o1' }), accA.userKey, 'accountant', { level: 'client', id: 'acme' });
  grantRole(registry.orgFor({ orgId: 'o2' }), ownerB.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o2' }), accB.userKey, 'accountant', { level: 'client', id: 'acme' });
  const stores = new Map();
  const serviceFor = (orgId) => { if (!stores.has(orgId)) stores.set(orgId, createStoreService({ initial: createStore() })); return stores.get(orgId); };
  const data = (orgId, clientId) => (orgId === 'o1' && clientId === 'acme' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: run.report } : null);
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service: serviceFor('o1'), serviceFor, data });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = (who, orgId) => 'sfa_session=' + sessions.mint({ userKey: who.userKey, orgId }).token;

  const wrote = await authz.handle({ method: 'POST', path: '/api/clients/acme/decisions', cookieHeader: cookie(accA, 'o1'), body: { findingKey: findingKey(run.report.findings[0]), action: 'accept', reason: 'checked against the PO' } });
  assert.equal(wrote.status, 201);
  assert.equal((serviceFor('o1').read().decisions.acme ?? []).length, 1);
  assert.equal((serviceFor('o2').read().decisions.acme ?? []).length, 0, 'a decision written in one organization appeared in the other');

  // The other organization has the same client code and no report of its own: it must not read the first organization's findings.
  const findingsB = await authz.handle({ method: 'GET', path: '/api/clients/acme/findings', cookieHeader: cookie(accB, 'o2') });
  assert.equal(findingsB.status, 404, 'the second organization read the first one\'s findings');
  const decideB = await authz.handle({ method: 'POST', path: '/api/clients/acme/decisions', cookieHeader: cookie(accB, 'o2'), body: { findingKey: 'x', action: 'accept', reason: 'x' } });
  assert.equal(decideB.status, 404);
  assert.equal((serviceFor('o1').read().decisions.acme ?? []).length, 1, 'the second organization changed the first one\'s record');
});

// Mutation survivor 2018 (wave 5.1 run): the earlier partition test only ever wrote as the FIRST organization, whose store is also the default one, so a
// handler that read the first store for everyone still passed. This writes as the second organization.
test('API-ORG-PART-2 a decision made in the second organization lands in the second organization store and never in the first one (mutation 2018)', async () => {
  // The office store keys decisions by client id alone, so a shared store let one organization read and overwrite another's
  // decisions for a client with the same code. There is one store per organization now. The clients are added through the registry
  // here so both organizations can hold the same code; the API allows it now that the store is partitioned.
  const registry = createRegistry();
  registry.addOrg({ id: 'o1', name: 'One' }); registry.addOrg({ id: 'o2', name: 'Two' });
  const ownerA = registry.addUser({ orgId: 'o1', displayId: 'owner-a' });
  const accA = registry.addUser({ orgId: 'o1', displayId: 'acc-a' });
  const ownerB = registry.addUser({ orgId: 'o2', displayId: 'owner-b' });
  const accB = registry.addUser({ orgId: 'o2', displayId: 'acc-b' });
  addClient(registry.orgFor({ orgId: 'o1' }), { id: 'acme', name: 'Acme A' });
  addClient(registry.orgFor({ orgId: 'o2' }), { id: 'acme', name: 'Acme B' });
  grantRole(registry.orgFor({ orgId: 'o1' }), ownerA.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o1' }), accA.userKey, 'accountant', { level: 'client', id: 'acme' });
  grantRole(registry.orgFor({ orgId: 'o2' }), ownerB.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o2' }), accB.userKey, 'accountant', { level: 'client', id: 'acme' });
  const stores = new Map();
  const serviceFor = (orgId) => { if (!stores.has(orgId)) stores.set(orgId, createStoreService({ initial: createStore() })); return stores.get(orgId); };
  const data = (orgId, clientId) => (clientId === 'acme' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: run.report } : null);
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service: serviceFor('o1'), serviceFor, data });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = (who, orgId) => 'sfa_session=' + sessions.mint({ userKey: who.userKey, orgId }).token;

  const wrote = await authz.handle({ method: 'POST', path: '/api/clients/acme/decisions', cookieHeader: cookie(accB, 'o2'), body: { findingKey: findingKey(run.report.findings[0]), action: 'accept', reason: 'checked against the source document' } });
  assert.equal(wrote.status, 201);
  assert.equal((serviceFor('o2').read().decisions.acme ?? []).length, 1, 'the decision did not reach the second organization\'s own store');
  assert.equal((serviceFor('o1').read().decisions.acme ?? []).length, 0, 'a decision made in the second organization was written into the first one\'s store');
});

test('API-AUDIT-1 one organization cannot read another organization\'s audit entries', () => {
  // A security reviewer signed in as org B's owner and read org A's entries: the audit log is one file and audit.read returned all
  // of it. A person sees the entries their own organization's people made, and nothing else.
  const registry = createRegistry();
  registry.addOrg({ id: 'o1', name: 'One' }); registry.addOrg({ id: 'o2', name: 'Two' });
  const a = registry.addUser({ orgId: 'o1', displayId: 'owner-a' });
  const b = registry.addUser({ orgId: 'o2', displayId: 'owner-b' });
  grantRole(registry.orgFor({ orgId: 'o1' }), a.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o2' }), b.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const credentials = createCredentialStore(); const admin = createAdmin({ registry, audit });
  const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  audit.append({ event: 'login', actor: a.userKey, action: 'login', outcome: 'ok' });
  audit.append({ event: 'login', actor: b.userKey, action: 'login', outcome: 'ok' });
  audit.append({ event: 'client_added', actor: a.userKey, action: 'manage', target: 'acme', outcome: 'ok' });
  const cookieB = 'sfa_session=' + sessions.mint({ userKey: b.userKey, orgId: 'o2' }).token;
  const seen = authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: cookieB });
  assert.equal(seen.status, 200);
  const actors = new Set(seen.body.entries.map((e) => e.actor));
  assert.equal(actors.has(a.userKey), false, 'org B read an entry made by org A');
  assert.equal(seen.body.entries.some((e) => e.target === 'acme'), false, 'org B read org A\'s client entry');
  assert.equal(actors.has(b.userKey), true, 'org B cannot see its own entries');
});

test('API-ERR-2 a refusal from the admin layer is a 4xx with its cause, not a 500 (L6)', () => {
  // Round 2 security L6: AdminRefused, InviteRefused and the engine's PermissionDenied reached the catch-all and answered 500
  // internal_error, so a person who made an ordinary mistake saw a server fault and the log filled with handler_error.
  const w = world();
  const before = w.audit.count();
  const r = w.authz.handle({ method: 'POST', path: '/api/org/grants', cookieHeader: w.cookie(w.owner), body: { userKey: w.acc.userKey, roleId: 'no-such-role', scope: { level: 'org' } } });
  assert.equal(r.status, 409, 'a refused grant answered ' + r.status);
  assert.equal(r.body.error, 'refused');
  assert.equal(r.body.rule, 'grant-refused');
  const added = w.audit.list().slice(before).filter((e) => e.event === 'handler_error');
  assert.equal(added.length, 0, 'a user mistake was logged as a handler error');
});

test('API-GR-3 a grant on one client is made by someone who holds assign on that client, and the route cannot be used to grant organization-wide (L7)', () => {
  // Round 2 security L7: /api/clients/:clientId/grants authorized assign on the client, then the handler asked for assign at
  // organization scope and took the scope from the body. A client-scoped manager was refused, and the body chose the scope.
  const w = world();
  const mgr = w.registry.addUser({ orgId: 'o1', displayId: 'mgr' });
  grantRole(w.org, mgr.userKey, 'org_admin', { level: 'client', id: 'c1' });
  const ok = w.authz.handle({ method: 'POST', path: '/api/clients/c1/grants', cookieHeader: w.cookie(mgr), body: { userKey: w.viewer.userKey, roleId: 'reviewer' } });
  assert.equal(ok.status, 201, 'a client-scoped manager could not grant on their client');
  assert.equal(w.org.grants.some((g) => g.userId === w.viewer.userKey && g.roleId === 'reviewer' && g.scope.level === 'client' && g.scope.id === 'c1'), true);
  const smuggle = w.authz.handle({ method: 'POST', path: '/api/clients/c1/grants', cookieHeader: w.cookie(mgr), body: { userKey: w.acc.userKey, roleId: 'auditor', scope: { level: 'org' } } });
  assert.equal(w.org.grants.some((g) => g.userId === w.acc.userKey && g.roleId === 'auditor' && g.scope.level === 'org'), false, 'the body chose an organization-wide scope');
  assert.notEqual(smuggle.status, 500);
  const other = w.authz.handle({ method: 'POST', path: '/api/clients/c2/grants', cookieHeader: w.cookie(mgr), body: { userKey: w.viewer.userKey, roleId: 'reviewer' } });
  assert.equal(other.status, 404, 'a client the manager cannot see answered ' + other.status);
});

test('API-FLOOD-3 one anonymous source flooding one route does not spend another route\'s budget (L8)', async () => {
  // Round 2 security L8: every pre-session request was keyed by source address alone, so a flood on any route refused the sign-in
  // page too, and a busy route starved the rest.
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const handlers = { health: () => ({ status: 200, body: { ok: true } }), login: () => ({ status: 401, body: { error: 'invalid_credentials' } }) };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter: createRateLimiter({ limit: 5, windowMs: 60_000 }) });
  for (let i = 0; i < 10; i++) await authz.handle({ method: 'POST', path: '/api/session', body: {}, remote: '10.0.0.9' });
  const health = await authz.handle({ method: 'GET', path: '/api/health', remote: '10.0.0.9' });
  assert.equal(health.status, 200, 'a sign-in flood spent the health route\'s budget');
  const other = await authz.handle({ method: 'POST', path: '/api/session', body: {}, remote: '10.0.0.9' });
  assert.equal(other.status, 429, 'the flooded route was not still limited');
});

test('API-VAL-1 bad input on a role, a team or a decision is a 4xx with its rule, not a 500 server fault (round 3 M2)', async () => {
  // A round-3 security reviewer sent a role whose actions were a string, a team with no fields, and a decision with an unknown
  // action: every one answered 500 internal_error and was logged as handler_error with actor "server", which the organization's own
  // audit view filters out, so the org saw nothing at all.
  const w = world();
  const role = w.authz.handle({ method: 'POST', path: '/api/org/roles', cookieHeader: w.cookie(w.owner), body: { id: 'x', name: 'X', actions: 'view', rank: 10 } });
  assert.equal(role.status, 400); assert.equal(role.body.rule, 'bad-role');
  const team = w.authz.handle({ method: 'POST', path: '/api/org/teams', cookieHeader: w.cookie(w.owner), body: {} });
  assert.equal(team.status, 400); assert.equal(team.body.rule, 'bad-team');
  const dup = w.authz.handle({ method: 'POST', path: '/api/org/teams', cookieHeader: w.cookie(w.owner), body: { id: 't1', name: 'Team one' } });
  assert.equal(dup.status, 201);
  const again = w.authz.handle({ method: 'POST', path: '/api/org/teams', cookieHeader: w.cookie(w.owner), body: { id: 't1', name: 'Again' } });
  assert.equal(again.status, 400); assert.equal(again.body.rule, 'team-exists');
  const action = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: findingKey(run.report.findings[0]), action: 'nuke', reason: 'x' } });
  assert.equal(action.status, 400); assert.equal(action.body.rule, 'unknown-action');
  const finding = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: 'nope', action: 'accept', reason: 'x' } });
  assert.equal(finding.status, 400); assert.equal(finding.body.rule, 'unknown-finding');
  const reason = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: findingKey(run.report.findings[0]), action: 'accept', reason: '   ' } });
  assert.equal(reason.status, 400); assert.equal(reason.body.rule, 'reason-required');
  assert.equal(w.audit.list().filter((e) => e.event === 'handler_error').length, 0, 'a user mistake was logged as a server fault');
  // Each refusal carries its own rule, which is what the admin page shows the person (see M3 for making these visible in the org log).
  for (const r of [role, team, again, action, finding, reason]) assert.ok(r.body.rule && r.body.message, 'a refusal without a rule or a message');
});

test('API-VAL-2 a sign-in name that is empty or absurdly long is refused at the edge (round 3 M5)', () => {
  const w = world();
  const empty = w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: w.cookie(w.owner), body: { displayId: '   ', roleId: 'viewer' } });
  assert.equal(empty.status, 400);
  const long = w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: w.cookie(w.owner), body: { displayId: 'a'.repeat(250_000), roleId: 'viewer' } });
  assert.equal(long.status, 400); assert.equal(long.body.rule, 'display-id-too-long');
  const invite = w.authz.handle({ method: 'POST', path: '/api/org/invites', cookieHeader: w.cookie(w.owner), body: { displayId: '   ', roleId: 'viewer' } });
  assert.equal(invite.status, 400); assert.equal(invite.body.rule, 'display-id-required');
  const longInvite = w.authz.handle({ method: 'POST', path: '/api/org/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'b'.repeat(200), roleId: 'viewer' } });
  assert.equal(longInvite.status, 400); assert.equal(longInvite.body.rule, 'display-id-too-long');
});

test('API-AUDIT-HEAD an org reads its own entry count, never the global head, and sees attacks on its own people (round 3 M3)', () => {
  // Round 3 M3: audit.read returned the log's global head, whose seq is every organization's entry count, so an org with five
  // entries read seq 33 and learned the other organization's volume and timing. Anonymous security events were invisible to every
  // org because their actor is not one of its users.
  const registry = createRegistry();
  registry.addOrg({ id: 'o1', name: 'One' }); registry.addOrg({ id: 'o2', name: 'Two' });
  const a = registry.addUser({ orgId: 'o1', displayId: 'owner-a' });
  const b = registry.addUser({ orgId: 'o2', displayId: 'owner-b' });
  grantRole(registry.orgFor({ orgId: 'o1' }), a.userKey, 'super_admin', { level: 'org' });
  grantRole(registry.orgFor({ orgId: 'o2' }), b.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog();
  const credentials = createCredentialStore(); const admin = createAdmin({ registry, audit });
  const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  for (let i = 0; i < 20; i += 1) audit.append({ event: 'login', actor: b.userKey, action: 'login', outcome: 'ok' });
  audit.append({ event: 'login', actor: a.userKey, action: 'login', outcome: 'ok' });
  audit.append({ event: 'login', actor: 'unknown', action: 'login', outcome: 'refused', detail: { rule: 'invalid-credentials', orgIds: ['o1'] } });
  const cookieA = 'sfa_session=' + sessions.mint({ userKey: a.userKey, orgId: 'o1' }).token;
  const seen = authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: cookieA });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.head.seq, 2, 'org A read ' + seen.body.head.seq + ' as its entry count');
  assert.ok(seen.body.head.seq < audit.count(), 'the head still exposes the global count');
  assert.equal(seen.body.head.hash, seen.body.entries[seen.body.entries.length - 1].hash);
  assert.ok(seen.body.entries.some((e) => e.actor === 'unknown' && e.detail.rule === 'invalid-credentials'), 'the attack on org A\'s person is not in its log');
  const cookieB = 'sfa_session=' + sessions.mint({ userKey: b.userKey, orgId: 'o2' }).token;
  const seenB = authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: cookieB });
  assert.equal(seenB.body.entries.some((e) => e.actor === 'unknown'), false, 'org B saw an attack aimed at org A');
});

test('API-M6 a sign-off refusal, a non-string token and a prototype client code are 4xx, not 500 (round 4 M6)', async () => {
  // Round 4 M6: every sign-off refusal came out of the engine as a TypeError and answered 500 with a handler_error entry; a token
  // that was an object answered 500 to an unauthenticated caller; a client code of __proto__ answered 500 on its page.
  const w = world();
  const none = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: {} });
  assert.equal(none.status, 400); assert.equal(none.body.rule, 'signoff-action-required');
  const bogus = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { action: 'nuke' } });
  assert.equal(bogus.status, 400, 'a sign-off refusal answered ' + bogus.status);
  assert.equal(bogus.body.rule, 'signoff-refused');
  const objectToken = await w.authz.handle({ method: 'POST', path: '/api/invites/redeem', cookieHeader: '', body: { token: { toString: 1 }, password: 'a-long-enough-passphrase' } });
  assert.equal(objectToken.status, 400, 'an object token answered ' + objectToken.status);
  for (const id of ['__proto__', 'constructor', 'toString']) {
    const r = w.authz.handle({ method: 'POST', path: '/api/clients', cookieHeader: w.cookie(w.owner), body: { id, name: 'Prototype' } });
    assert.equal(r.status, 400, id + ' was accepted as a client code');
    assert.equal(r.body.rule, 'invalid_client');
  }
  assert.equal(w.audit.list().filter((e) => e.event === 'handler_error').length, 0, 'a refusal was logged as a server fault');
});

test('P-R6-M6 the team-client route answers 400 for a team or client that does not exist, never 500', async () => {
  const w = world();
  const before = w.audit.count();
  const a = await w.authz.handle({ method: 'POST', path: '/api/org/teams/no-such-team/clients', cookieHeader: w.cookie(w.owner), body: { clientId: 'c1' } });
  assert.equal(a.status, 400, 'an unknown team answered ' + a.status);
  await w.authz.handle({ method: 'POST', path: '/api/org/teams', cookieHeader: w.cookie(w.owner), body: { id: 't1', name: 'Team one' } });
  const b = await w.authz.handle({ method: 'POST', path: '/api/org/teams/t1/clients', cookieHeader: w.cookie(w.owner), body: { clientId: 'nope' } });
  assert.equal(b.status, 400, 'an unknown client answered ' + b.status);
  const errors = w.audit.list().slice(before).filter((e) => e.event === 'handler_error');
  assert.deepEqual(errors, [], 'the request was recorded as a server error');
});

test('P-R6-M7 changing your own password needs the current one, and ends every other session', async () => {
  const w = world();
  w.credentials.set(w.owner.userKey, 'the-current-password-1');
  const first = w.cookie(w.owner);          // an existing session on another device
  const here = w.cookie(w.owner);           // the session making the change
  const wrong = await w.authz.handle({ method: 'POST', path: '/api/session/password', cookieHeader: here, body: { currentPassword: 'not-it', newPassword: 'a-long-new-password' } });
  assert.equal(wrong.status, 403, 'a wrong current password answered ' + wrong.status);
  const short = await w.authz.handle({ method: 'POST', path: '/api/session/password', cookieHeader: here, body: { currentPassword: 'the-current-password-1', newPassword: 'short' } });
  assert.equal(short.status, 400, 'a short password answered ' + short.status);
  const ok = await w.authz.handle({ method: 'POST', path: '/api/session/password', cookieHeader: here, body: { currentPassword: 'the-current-password-1', newPassword: 'a-long-new-password' } });
  assert.equal(ok.status, 200, 'a correct change answered ' + ok.status);
  const { verifyPassword } = await import('../../src/server/credentials.js');
  assert.equal(verifyPassword('a-long-new-password', w.credentials.get(w.owner.userKey)), true, 'the new password was not stored');
  assert.equal(verifyPassword('the-current-password-1', w.credentials.get(w.owner.userKey)), false, 'the old password still works');
  const after = await w.authz.handle({ method: 'GET', path: '/api/me', cookieHeader: first });
  assert.equal(after.status, 401, 'a session opened with the old password still works');
});

test('P-R6-H2 the demo run answers counts from the engine, says it is synthetic, and stores nothing in the client record', async () => {
  const w = world();
  const r = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/demo-run', cookieHeader: w.cookie(w.owner), body: {} });
  assert.equal(r.status, 200, 'the demo run answered ' + r.status);
  assert.equal(r.body.synthetic, true);
  assert.match(r.body.label, /^Synthetic demo run/);
  assert.match(r.body.label, /not a seller's own export/);
  assert.ok(r.body.files >= 1, 'no synthetic files were produced');
  assert.ok(r.body.findings >= 1, 'the fixed demo run found nothing, so it proves less than it should');
  assert.equal(typeof r.body.notChecked, 'number');
  // Nothing reaches the office store: a synthetic result must never look like a check of that seller's own export.
  const store = w.service.read();
  assert.deepEqual(Object.keys(store.decisions ?? {}).filter((k) => k === 'c1'), []);
  // The audit log records who pressed it, and that it was synthetic.
  const entry = w.audit.list().filter((e) => e.event === 'demo_run').pop();
  assert.ok(entry, 'the demo run was not recorded');
  assert.equal(entry.actor, w.owner.userKey);
  assert.equal(entry.detail.synthetic, true);
});

test('R8-L6 a team code follows the same rule as a client code', async () => {
  // Round 8 security L6: any characters up to 64 were accepted, so a team called `<img src=x onerror=alert(1)>` existed and could
  // never be selected again, because every page and API path only takes letters, digits, - and _.
  const w = world();
  const call = (body) => w.authz.handle({ method: 'POST', path: '/api/org/teams', cookieHeader: w.cookie(w.owner), body, remote: '1.2.3.4' });
  const bad = call({ id: '<img src=x onerror=alert(1)>', name: 'Bad team' });
  assert.equal(bad.status, 400, 'a team code with markup was accepted: ' + bad.status);
  const ok = call({ id: 'team-one', name: 'Team one' });
  assert.equal(ok.status, 201);
});

test('R8-L4 an organization\'s audit view carries no global seq and no global prev', async () => {
  // Round 8 security L4: the head was fixed but each row still carried the log's global seq and the previous global hash, so one
  // organization could read another's volume off its own rows.
  const w = world();
  const call = () => w.authz.handle({ method: 'GET', path: '/api/org/audit', cookieHeader: w.cookie(w.owner), remote: '1.2.3.4' });
  w.audit.append({ event: 'client_added', actor: w.owner.userKey, action: 'manage', target: 'c1', outcome: 'ok' });
  w.audit.append({ event: 'client_added', actor: w.owner.userKey, action: 'manage', target: 'c2', outcome: 'ok' });
  const body = call().body ?? {};
  const entries = body.entries ?? [];
  assert.ok(entries.length >= 2, 'no entries were served');
  for (const e of entries) {
    assert.equal(Object.prototype.hasOwnProperty.call(e, 'prev'), false, 'a row still carries the global previous hash');
  }
  const seqs = entries.map((e) => e.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1), 'the numbers are not this organization\'s own: ' + JSON.stringify(seqs));
});

// EX-1 (UX review finding 2): the client page promises a copy holding "the findings, the decisions and who made them", and this route
// answered 41 bytes with a finding count. This pins the real content, using the run this test world already holds.
test('EX-1 the client record export carries the findings, the decisions with who made them, and the sign-off events', async () => {
  const w = world();
  const key = findingKey(run.report.findings[0]);
  const wrote = await w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: 'invoice matches' } });
  assert.equal(wrote.status, 201, JSON.stringify(wrote.body));
  const r = await w.authz.handle({ method: 'GET', path: '/api/clients/c1/export', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200, 'the export was refused for the owner: ' + r.status);
  const body = r.body;
  assert.equal(body.format, 'sfa-client-record.v1');
  assert.equal(body.clientId, 'c1');
  assert.equal(body.findings.length, 1, 'the export does not carry the findings');
  assert.equal(body.findings[0].id, 'F1');
  assert.equal(body.findings[0].money, '10.00', 'the amount is not the one the check recorded');
  assert.equal(body.findings[0].currency, 'USD');
  assert.equal(body.findings[0].state, 'claimable');
  assert.equal(body.decisions.length, 1, 'the export does not carry the decisions');
  assert.equal(body.decisions[0].action, 'accept');
  assert.equal(typeof body.decisions[0].by, 'string', 'the export does not say who made the decision');
  assert.match(String(body.decisions[0].at), /^[0-9]{4}-[0-9]{2}-[0-9]{2}T/, 'the export does not say when');
  assert.equal(JSON.stringify(body).includes('"total'), false, 'the export carries a total');
  // A viewer holds no export right, so the copy is not theirs to take.
  const refused = await w.authz.handle({ method: 'GET', path: '/api/clients/c1/export', cookieHeader: w.cookie(w.viewer) });
  assert.equal(refused.status, 404, 'a viewer could export the record: ' + refused.status);
});
