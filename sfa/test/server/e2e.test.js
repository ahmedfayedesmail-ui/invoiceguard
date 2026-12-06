// Wave 5.1 Phase 2: the whole path over a real socket - login, an authorized read, a refusal, logout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAuthz } from '../../src/server/authz.js';
import { createCredentialStore, createAuthHandlers } from '../../src/server/login.js';
import { createThrottle } from '../../src/server/credentials.js';
import { startServer } from '../../src/server/http.js';
import { createAdmin } from '../../src/server/admin.js';
import { createInvites } from '../../src/server/invites.js';
import { createStoreService } from '../../src/server/store-service.js';
import { buildHandlers } from '../../src/server/api.js';
import { createAdminUi } from '../../src/server/admin-ui.js';
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';

test('E-1 login over HTTP, then an authorized read, a forbidden client and a logout', async () => {
  const webRoot = mkdtempSync(join(tmpdir(), 'sfa-e2e-')); writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Client one' }); addClient(org, { id: 'c2', name: 'Client two' });
  grantRole(org, owner.userKey, 'accountant', { level: 'client', id: 'c1' });
  const credentials = createCredentialStore(); credentials.set(owner.userKey, 'a-very-long-password');
  const sessions = createSessionStore();
  const audit = createAuditLog();
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const authz = createAuthz({ registry, sessions, audit, handlers: { login: auth.login, logout: auth.logout, 'client.read': ({ params, org: o }) => ({ status: 200, body: { orgId: o.id, clientId: params.clientId } }) } });
  const { server, url } = await startServer({ webRoot, port: 0, authz });
  try {
    const page = await fetch(url + '/index.html'); assert.equal(page.status, 200);
    const login = await fetch(url + '/api/session', { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify({ displayId: 'owner', password: 'a-very-long-password' }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const own = await fetch(url + '/api/clients/c1', { headers: { Cookie: cookie } });
    assert.equal(own.status, 200); assert.equal((await own.json()).clientId, 'c1');
    const other = await fetch(url + '/api/clients/c2', { headers: { Cookie: cookie } });
    assert.equal(other.status, 404, 'a client with no grant was served');
    const out = await fetch(url + '/api/session', { method: 'DELETE', headers: { Origin: url, 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
    assert.equal(out.status, 200);
    const after = await fetch(url + '/api/clients/c1', { headers: { Cookie: cookie } });
    assert.equal(after.status, 401, 'a logged-out session still worked');
  } finally { server.close(); }
});

test('E-2 the admin page over HTTP: session cookie, CSP that allows only its own form posts, a real form post, and no script', async () => {
  const webRoot = mkdtempSync(join(tmpdir(), 'sfa-e2e-admin-')); writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const adminUi = createAdminUi({ authz, sessions, audit, key: 'e2e-csrf-key-0123456789' });
  const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    const anon = await fetch(url + '/admin');
    assert.equal(anon.status, 401);
    const signIn = await fetch(url + '/login');
    assert.equal(signIn.status, 200);
    assert.match(await signIn.text(), /<form method="post" action="\/login">/);
    const token = sessions.mint({ userKey: owner.userKey, orgId: 'o1' }).token;
    const cookie = 'sfa_session=' + token;
    const csrf = adminUi.csrfFor(sessions.verify(token));
    const page = await fetch(url + '/admin', { headers: { Cookie: cookie } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /form-action 'self'/);
    const html = await page.text(); assert.match(html, /Haddad Trading/); assert.equal(/<script/i.test(html), false);
    // Chrome sends no Origin header on a same-origin form post; the session-bound CSRF token is what protects it. A present and
    // mismatched Origin is still refused, and a post with no token changes nothing whatever the Origin.
    const noOrigin = await fetch(url + '/admin/clients', { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `id=c4&name=NoOrigin&csrf=${encodeURIComponent(csrf)}` });
    assert.equal(noOrigin.status, 303, 'a form post with a valid token but no Origin header was refused');
    // Chrome sends the literal string "null" as Origin on a same-origin form post from these pages; the token still governs.
    const nullOrigin = await fetch(url + '/admin/clients', { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, Origin: 'null', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `id=c7&name=NullOrigin&csrf=${encodeURIComponent(csrf)}` });
    assert.equal(nullOrigin.status, 303);
    const wrongOrigin = await fetch(url + '/admin/clients', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://evil.test', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `id=c5&name=Evil&csrf=${encodeURIComponent(csrf)}` });
    assert.equal(wrongOrigin.status, 403, 'a form post from another origin was accepted');
    const noToken = await fetch(url + '/admin/clients', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'id=c6&name=NoToken' });
    assert.equal(noToken.status, 403);
    assert.equal(org.clients.some((c) => c.id === 'c5' || c.id === 'c6'), false);
    const post = await fetch(url + '/admin/clients', { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, Origin: url, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `id=c2&name=Beta&csrf=${encodeURIComponent(csrf)}` });
    assert.equal(post.status, 303);
    // The redirect names what was added so the list can confirm it (AU-23).
    assert.match(String(post.headers.get('location')), /^\/admin\/clients\?added=Beta$/);
    assert.ok(org.clients.some((c) => c.id === 'c2'));
    const json = await fetch(url + '/admin/clients', { method: 'POST', headers: { Cookie: cookie, Origin: url, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(json.status, 415, 'the admin surface accepted a JSON body');
  } finally { server.close(); }
});

test('E-3 a sign-in or invitation page with a query string is served, not 404 (round 3 HIGH 1)', async () => {
  // A round-3 UX reviewer signed out and landed on "That page is not here": sign-out redirects to /login?signedout=1 and the server
  // only recognised the exact path /login. The same fault made the "Sign in" link on a signed-out deep-link page a dead end.
  const webRoot = mkdtempSync(join(tmpdir(), 'sfa-e2e-q-')); writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const handlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data: () => null });
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const adminUi = createAdminUi({ authz, sessions, audit, key: 'e2e-csrf-key-0123456789' });
  const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    const out = await fetch(url + '/login?signedout=1');
    assert.equal(out.status, 200, 'the signed-out page answered ' + out.status);
    assert.match(await out.text(), /You are signed out\./);
    const next = await fetch(url + '/login?next=%2Fadmin%2Fusers');
    assert.equal(next.status, 200, 'the sign-in page with a next page answered ' + next.status);
    const invite = await fetch(url + '/invite?token=nope');
    assert.equal(invite.status, 200, 'the invitation page with a token answered ' + invite.status);
  } finally { server.close(); }
});
