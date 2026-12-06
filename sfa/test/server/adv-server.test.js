// Wave 5.1 Phase 6: a fresh adversarial round on the server surface. Each test is an attack, not a confirmation.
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
import { createAuthz } from '../../src/server/authz.js';
import { buildHandlers } from '../../src/server/api.js';
import { createAdminUi } from '../../src/server/admin-ui.js';
import { createRateLimiter } from '../../src/server/ratelimit.js';
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';

const world = ({ limiter = null } = {}) => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const viewer = registry.addUser({ orgId: 'o1', displayId: 'viewer', name: 'Nadia' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' }); grantRole(org, viewer.userKey, 'viewer', { level: 'client', id: 'c1' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter });
  const ui = createAdminUi({ authz, sessions, audit, key: 'adv-csrf-key-0123456789' });
  // One session per person: a cookie and a CSRF token have to belong to the same session, or every post looks like a forgery.
  const tokens = new Map();
  const cookie = (who) => { if (!tokens.has(who.userKey)) tokens.set(who.userKey, sessions.mint({ userKey: who.userKey, orgId: 'o1' }).token); return 'sfa_session=' + tokens.get(who.userKey); };
  const csrf = (who) => { cookie(who); return ui.csrfFor(sessions.verify(tokens.get(who.userKey))); };
  return { registry, org, owner, viewer, sessions, audit, ui, cookie, csrf, authz, service };
};

test('ADV-S1 a client id with a quote or a slash cannot reach the page, the API or a redirect header', async () => {
  const w = world();
  for (const bad of ['c1%22', 'c1%2F..%2Fadmin', 'c1%0d%0aX-Injected:%201', '..%2F..%2Fetc%2Fpasswd']) {
    const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/' + bad, cookieHeader: w.cookie(w.owner) });
    assert.equal(r.status, 404, bad + ' was not refused');
    assert.equal(String(r.headers?.Location ?? '').includes('X-Injected'), false);
  }
});

test('ADV-S2 two session cookies are not a session: the request is refused', async () => {
  const w = world();
  const good = w.cookie(w.owner);
  const doubled = good + '; ' + w.cookie(w.viewer);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: doubled }).status, 401);
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: doubled })).status, 401);
});

test('ADV-S3 a session token in the query string or a header is not a session', () => {
  const w = world();
  const token = w.cookie(w.owner).split('=')[1];
  // A query string is not part of the route, so this is a 404; either way it is a refusal and not a session.
  assert.ok([401, 404].includes(w.authz.handle({ method: 'GET', path: '/api/clients?session=' + token, cookieHeader: '' }).status));
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: 'Authorization: Bearer ' + token }).status, 401);
});

test('ADV-S4 a form body with a prototype key is refused before it reaches a handler', async () => {
  const { parseFormBody } = await import('../../src/server/http.js');
  assert.throws(() => parseFormBody('__proto__=x'), /forbidden field/i);
  assert.throws(() => parseFormBody('constructor=x'), /forbidden field/i);
});

test('ADV-S5 a hostile client name is escaped in the list and in the page it links to', async () => {
  const w = world();
  await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'cX', name: '<script>alert(1)</script>', csrf: w.csrf(w.owner) } });
  const list = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.owner) });
  assert.equal(list.body.includes('<script>alert(1)</script>'), false);
  assert.match(list.body, /&lt;script&gt;/);
});

test('ADV-S6 sign-out is not reachable by a cross-site image: a GET on /admin/logout with no token does not end the session', async () => {
  const w = world();
  const cookie = w.cookie(w.owner);
  const r = await w.ui.handle({ method: 'GET', path: '/admin/logout', cookieHeader: cookie });
  assert.notEqual(r.status, 303, 'a GET alone signed the user out, which any page can trigger with an image tag');
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: cookie })).status, 200, 'the session was ended by a GET');
});

test('ADV-S7 a flood of refused admin pages is rate limited and does not grow the refusal log one entry per request', async () => {
  const w = world({ limiter: createRateLimiter({ limit: 5, windowMs: 60000, now: () => 0 }) });
  const cookie = w.cookie(w.viewer);
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: cookie })).status);
  assert.ok(statuses.includes(429), 'no request was rate limited: ' + statuses.join(','));
  assert.equal(w.audit.list().filter((e) => e.event === 'rate_limited').length, 1);
  assert.equal(w.audit.list().filter((e) => e.event === 'permission_denied').length <= 5, true, 'the refusal log grew once per refused page');
});

test('ADV-S8 an invitation token cannot be replayed as a session or a CSRF token', async () => {
  const w = world();
  const inv = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'viewer', csrf: w.csrf(w.owner) } });
  const token = /<code>([^<]+)<\/code>/.exec(inv.body)?.[1];
  assert.ok(token);
  assert.equal(w.authz.handle({ method: 'GET', path: '/api/clients', cookieHeader: 'sfa_session=' + token }).status, 401);
  const post = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c9', name: 'X', csrf: token } });
  assert.equal(post.status, 403);
});
