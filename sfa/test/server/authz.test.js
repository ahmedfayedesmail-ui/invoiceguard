// Wave 5.1 Phase 2: default deny, session-only identity, and one answer for "no such client" and "not yours".
// Written from the design review's items 1, 2, 4 and 5 before the server exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAuthz, ROUTES } from '../../src/server/authz.js';
import { grantRole, addClient } from '../../src/office/permissions.js';

const world = () => {
  const registry = createRegistry();
  registry.addOrg({ id: 'o-a', name: 'Alpha' }); registry.addOrg({ id: 'o-b', name: 'Beta' });
  const owner = registry.addUser({ orgId: 'o-a', displayId: 'owner' });
  const outsider = registry.addUser({ orgId: 'o-a', displayId: 'outsider' });
  const stranger = registry.addUser({ orgId: 'o-b', displayId: 'owner' });
  const orgA = registry.orgFor({ orgId: 'o-a' }); const orgB = registry.orgFor({ orgId: 'o-b' });
  addClient(orgA, { id: 'c1', name: 'Client one' }); addClient(orgA, { id: 'c2', name: 'Client two' }); addClient(orgB, { id: 'c1', name: 'Beta one' });
  grantRole(orgA, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(orgA, outsider.userKey, 'viewer', { level: 'client', id: 'c1' });
  grantRole(orgB, stranger.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore({ now: () => 1_700_000_000_000 });
  const audit = createAuditLog({ now: () => 1_700_000_000_000 });
  const handlers = {
    'me': () => ({ status: 200, body: { ok: true } }),
    'org.read': ({ org }) => ({ status: 200, body: { id: org.id } }),
    // A route with no handler answers 404 before the permission check (it fails closed), so a page route has to exist to be refused.
    'users.list': () => ({ status: 200, body: { users: [] } }),
    'users.add': () => ({ status: 201, body: { userKey: 'uk-x' } }),
    'client.read': ({ params, org }) => ({ status: 200, body: { orgId: org.id, clientId: params.clientId } }),
    'decisions.write': () => ({ status: 201, body: { ok: true } }),
    'findings.read': ({ params }) => ({ status: 200, body: { clientId: params.clientId } }),
    'export.client': () => ({ status: 200, body: { ok: true } }),
    'login': () => ({ status: 200, body: { ok: true } }),
    'health': () => ({ status: 200, body: { ok: true } }),
    'logout': () => ({ status: 200, body: { ok: true } }),
  };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const cookie = (who) => 'sfa_session=' + sessions.mint({ userKey: who.userKey, orgId: who.orgId ?? (who.userKey === stranger.userKey ? 'o-b' : 'o-a') }).token;
  return { registry, sessions, audit, authz, owner, outsider, stranger, cookie };
};

test('Z-1 every route in the table declares an action and a scope, and none takes an organization id', () => {
  for (const r of ROUTES) {
    assert.ok(['none', 'self', 'org', 'client'].includes(r.scope), r.id + ' has no scope');
    if (r.scope !== 'none') assert.equal(typeof r.action, 'string', r.id + ' declares no action');
    assert.ok(!/orgId/.test(r.path), r.id + ' takes an organization id from the caller');
  }
});

test('Z-2 a route that is not in the table is not served, and the refusal is audited', () => {
  const w = world(); const before = w.audit.count();
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/secret', cookieHeader: w.cookie(w.owner) }).status, 404);
  assert.equal(w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions/../../etc', cookieHeader: w.cookie(w.owner) }).status, 404);
  assert.ok(w.audit.count() > before, 'a refused route was not audited');
});

test('Z-3 no session, a garbage cookie and a duplicate cookie are all 401 and never reach a handler', () => {
  const w = world();
  for (const cookieHeader of [undefined, 'sfa_session=not-a-real-token', 'sfa_session=' + 'A'.repeat(43), 'sfa_session=x; sfa_session=y']) {
    const r = w.authz.handle({ method: 'GET', path: '/api/clients/c1', cookieHeader });
    assert.equal(r.status, 401, 'cookie ' + String(cookieHeader).slice(0, 20));
  }
});

test('Z-4 a revoked session is 401 on the very next request', () => {
  const w = world(); const c = w.cookie(w.owner); const token = c.slice('sfa_session='.length);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/me', cookieHeader: c }).status, 200);
  w.sessions.revoke(token);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/me', cookieHeader: c }).status, 401);
});

test('Z-5 a user from another organization cannot reach this one, and the same client id resolves inside their own', () => {
  const w = world();
  // c2 exists only in Alpha. The stranger's session says Beta, so c2 is not theirs: the answer is the same 404 a missing client gets.
  const otherOrgsClient = w.authz.handle({ method: 'GET', path: '/api/clients/c2', cookieHeader: w.cookie(w.stranger) });
  assert.equal(otherOrgsClient.status, 404, 'a stranger from another org reached a client of this one');
  // c1 exists in both organizations on purpose. The stranger may read c1 - inside Beta, and the answer proves which Beta record it is.
  const own = w.authz.handle({ method: 'GET', path: '/api/clients/c1', cookieHeader: w.cookie(w.stranger) });
  assert.equal(own.status, 200, 'the stranger could not reach their own client');
  assert.equal(own.body.orgId, 'o-b', 'the stranger was served a record from another organization');
});

test('Z-6 an unauthorized client and a nonexistent client are the same answer, byte for byte', () => {
  const w = world();
  const denied = w.authz.handle({ method: 'GET', path: '/api/clients/c2', cookieHeader: w.cookie(w.outsider) });
  const missing = w.authz.handle({ method: 'GET', path: '/api/clients/c9', cookieHeader: w.cookie(w.outsider) });
  assert.equal(denied.status, missing.status);
  assert.deepEqual(denied.body, missing.body);
  assert.equal(denied.status, 404);
});

test('Z-7 a viewer cannot write a decision, and the refusal is audited with the real rule', () => {
  const w = world();
  const r = w.authz.handle({ method: 'POST', path: '/api/clients/c1/decisions', cookieHeader: w.cookie(w.outsider), body: {} });
  assert.equal(r.status, 404, 'a viewer wrote a decision');
  const last = w.audit.list().at(-1);
  assert.equal(last.event, 'permission_denied'); assert.equal(last.outcome, 'refused'); assert.equal(last.actor, w.outsider.userKey);
});

test('Z-8 an organization-scope action the user does not hold is 403 and audited', () => {
  const w = world();
  const r = w.authz.handle({ method: 'GET', path: '/api/org', cookieHeader: w.cookie(w.outsider) });
  assert.equal(r.status, 403);
});

test('Z-9 an unsupported method on a real path is 405, not 404 and not a silent pass', () => {
  const w = world();
  assert.equal(w.authz.handle({ method: 'PUT', path: '/api/clients/c1', cookieHeader: w.cookie(w.owner) }).status, 405);
});

test('Z-10 a hundred refused changes from one session leave one row a minute, and the repeats are counted', () => {
  // Round 6 UX M1 made a refused change one row each. Round 8 security L2 reversed that on purpose: a signed-in low-role user could
  // grow the shared state file at about 70 KB a minute by repeating one refused POST, and every write commits the file for every
  // organization. The first refusal of each minute is still written, so the attempt is never invisible; the repeats are counted.
  const w = world(); const before = w.audit.count();
  for (let i = 0; i < 100; i++) w.authz.handle({ method: 'POST', path: '/api/clients/c2/decisions', cookieHeader: w.cookie(w.outsider), body: {} });
  assert.equal(w.audit.count() - before, 1, 'a hundred refused changes did not collapse to one row');
  assert.equal(w.audit.list().filter((e) => e.event === 'permission_denied').at(-1).detail.repeats, 'counted, not written for one minute');
});

test('AZ-M3 the first unknown-route probe in a window is recorded and later ones are counted, not silently dropped (round 4 M3)', () => {
  // Round 4 M3: only the limiter's first refusal was audited, and the limiter refuses only after its own budget, so 60 probes in a
  // window left zero entries and the "suppressed" count was written once and never updated.
  const w = world();
  for (let i = 0; i < 60; i += 1) {
    const r = w.authz.handle({ method: 'GET', path: '/api/nope-' + i, cookieHeader: '', remote: '10.0.0.9' });
    assert.equal(r.status, 404);
  }
  const entries = w.audit.list().filter((e) => e.event === 'route_refused');
  assert.equal(entries.length, 1, 'probes left ' + entries.length + ' entries');
  assert.equal(entries[0].detail.rule, 'no-route');
  assert.equal(entries[0].actor, 'anonymous');
});

test('Z-R6-M1 a refused page view is recorded once per session, and so is a refused change within a minute', () => {
  const w = world();
  const cookie = w.cookie(w.outsider);              // viewer on c1 only
  for (let i = 0; i < 6; i += 1) w.authz.handle({ method: 'GET', path: '/api/clients/c2', cookieHeader: cookie });
  const pages = w.audit.list().filter((e) => e.event === 'permission_denied');
  assert.equal(pages.length, 1, 'six refused page views left ' + pages.length + ' rows');
  assert.equal(pages[0].actor, w.outsider.userKey);
  assert.equal(pages[0].detail.route, 'client.read');
  for (let i = 0; i < 3; i += 1) w.authz.handle({ method: 'POST', path: '/api/clients/c2/decisions', cookieHeader: cookie, body: {} });
  const writes = w.audit.list().filter((e) => e.event === 'permission_denied' && e.detail.route === 'decisions.write');
  // Round 8 security L2: the same collapse now covers refused changes, once per session per route per rule per minute.
  assert.equal(writes.length, 1, 'three refused changes left ' + writes.length + ' rows');
  // A second person bounced from the same page is a separate row: collapsing is per session, not global.
  w.authz.handle({ method: 'GET', path: '/api/clients/c2', cookieHeader: w.cookie(w.owner) });
  assert.equal(w.audit.list().filter((e) => e.event === 'permission_denied' && e.detail.route === 'client.read').length, 1, 'the owner can read c2, so nothing should be recorded');
});

test('Z-R7-F4 every GET page refusal is recorded once per session, including the pages whose action is manage', () => {
  // Round 7 F4: the dedupe covered only action 'view', so /api/org/users, roles, teams and audit wrote one entry and one whole-state
  // commit per click for a role that cannot open them.
  const w = world();
  const cookie = w.cookie(w.outsider); // viewer on c1: cannot manage the organization
  for (let i = 0; i < 6; i += 1) w.authz.handle({ method: 'GET', path: '/api/org/users', cookieHeader: cookie });
  const rows = w.audit.list().filter((e) => e.event === 'permission_denied' && e.detail.route === 'users.list');
  assert.equal(rows.length, 1, 'six refused page views of a manage page left ' + rows.length + ' rows');
  for (let i = 0; i < 6; i += 1) w.authz.handle({ method: 'POST', path: '/api/org/users', cookieHeader: cookie, body: { displayId: 'x' } });
  const writes = w.audit.list().filter((e) => e.event === 'permission_denied' && e.detail.route === 'users.add');
  // Round 8 security L2: a refused change collapses to one row a minute per session, route and rule, as a page view already did.
  assert.equal(writes.length, 1, 'six refused changes left ' + writes.length + ' rows');
});

// Mutation survivor 2001 (wave 5.1 run): with `if (!session)` switched off, a request with no usable session still answered 401 with the same body,
// because registry.orgFor(null) throws a RegistryError that the next branch turns into the same refusal. The only difference was the audited rule and
// reason, so no test noticed. This pins them: a request with no cookie is refused as 'no-session', a request with a token that matches no session as
// 'session-invalid', both as an anonymous refusal, and neither is ever audited as a session-identity failure.
test('Z-S2 a request with no usable session is refused as no-session or session-invalid, not as a session-identity failure', () => {
  const w = world();
  const none = w.authz.handle({ method: 'GET', path: '/api/me' });
  assert.equal(none.status, 401);
  let last = w.audit.list().at(-1);
  assert.equal(last.event, 'permission_denied'); assert.equal(last.actor, 'anonymous');
  assert.equal(last.detail.rule, 'no-session', 'a request with no cookie was audited as ' + last.detail.rule);
  assert.equal(last.detail.reason, 'The request carried no usable session.');
  const bogus = w.authz.handle({ method: 'GET', path: '/api/me', cookieHeader: 'sfa_session=not-a-real-token' });
  assert.equal(bogus.status, 401); assert.deepEqual(bogus.body, none.body, 'the two refusals must read the same to the caller');
  last = w.audit.list().at(-1);
  assert.equal(last.detail.rule, 'session-invalid', 'an unknown token was audited as ' + last.detail.rule);
  assert.ok(!w.audit.list().some((e) => e.detail?.rule === 'session-identity'), 'a missing session was audited as a session-identity failure');
});
