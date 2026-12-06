// Wave 5.1 Phase 3: the admin experience. Authorization is not re-implemented here: every page and post goes through the same
// route table the API uses, and a page whose API answer is a refusal renders one uniform not-found page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import { runCheck } from '../../src/server/check-run.js';
import { generate } from '../../gen/generate.js';
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';
import { findingKey, fingerprint } from '../../src/office/findings.js';
import { makeDecision } from '../../src/office/decisions.js';

const world = (dataIn = () => null) => {
  // The handlers take the organization and the client: one office store per organization.
  const data = (orgId, clientId) => dataIn(clientId);
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const viewer = registry.addUser({ orgId: 'o1', displayId: 'viewer', name: 'Nadia' });
  const acc = registry.addUser({ orgId: 'o1', displayId: 'acc', name: 'Sara' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(org, viewer.userKey, 'viewer', { level: 'client', id: 'c1' });
  grantRole(org, acc.userKey, 'accountant', { level: 'client', id: 'c1' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const ui = createAdminUi({ authz, sessions, audit, registry, data, decisions: (orgId, id) => service.read().decisions?.[id] ?? [], key: 'test-csrf-key-0123456789' });
  // One session per person, minted once: a cookie and a CSRF token must belong to the same session.
  const tokens = new Map();
  const cookie = (who) => { if (!tokens.has(who.userKey)) tokens.set(who.userKey, sessions.mint({ userKey: who.userKey, orgId: 'o1' }).token); return 'sfa_session=' + tokens.get(who.userKey); };
  const csrf = (who) => ui.csrfFor(sessions.verify(tokens.get(who.userKey) ?? cookie(who).split('=')[1]));
  return { registry, org, owner, viewer, acc, sessions, audit, ui, cookie, csrf, credentials, authz, service };
};

test('AU-1 no session gets a sign-in page and never the organization', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: '' });
  assert.equal(r.status, 401);
  assert.equal(r.body.includes('Haddad Trading'), false);
});

test('AU-2 the organization page renders its name and client count for the owner, escaped', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200);
  assert.match(r.body, /Haddad Trading/);
  assert.match(r.body, /1 client/);
  assert.match(r.headers['Content-Security-Policy'], /form-action 'self'/);
  assert.equal(/<script/i.test(r.body), false);
});

test('AU-3 a viewer asking for the people page gets the same not-found page as a missing page, and the refusal is audited', async () => {
  const w = world();
  const denied = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.viewer) });
  const missing = await w.ui.handle({ method: 'GET', path: '/admin/nope', cookieHeader: w.cookie(w.viewer) });
  assert.equal(denied.status, 404); assert.equal(missing.status, 404);
  assert.equal(denied.body, missing.body, 'the two answers differ, which tells a viewer the page exists');
  assert.ok(w.audit.list().some((e) => e.event === 'permission_denied'), 'the refusal was not recorded at all');
  assert.equal(w.audit.list().filter((e) => e.event === 'permission_denied').length, 1, 'one refusal, one entry');
});

test('AU-4 a form post without a CSRF token changes nothing and is recorded as a csrf refusal', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c9', name: 'Sneaky' } });
  assert.equal(r.status, 403);
  assert.equal(w.org.clients.some((c) => c.id === 'c9'), false);
  assert.ok(w.audit.list().some((e) => e.event === 'csrf_refused'));
});

test('AU-5 a form post with the session token is refused: the token is not the CSRF token', async () => {
  const w = world();
  const token = w.cookie(w.owner).split('=')[1];
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c9', name: 'Sneaky', csrf: token } });
  assert.equal(r.status, 403);
  assert.equal(w.org.clients.some((c) => c.id === 'c9'), false);
});

test('AU-6 the owner adds a client through the form and is redirected to the list', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c2', name: 'Beta', csrf: w.csrf(w.owner) } });
  // The redirect now carries the name of what was added, so the list can say so; AU-23 checks the banner.
  assert.equal(r.status, 303); assert.match(String(r.headers.Location), /^\/admin\/clients\?added=Beta$/);
  assert.ok(w.org.clients.some((c) => c.id === 'c2'));
});

test('AU-7 a hostile client name is escaped everywhere it is rendered', async () => {
  const w = world();
  const hostile = '<img src=x onerror=alert(1)>"&';
  await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c3', name: hostile, csrf: w.csrf(w.owner) } });
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.body.includes('<img src=x'), false, 'the hostile name was rendered as markup');
  assert.match(page.body, /&lt;img src=x/);
});

test('AU-8 adding a person through the form returns a redirect and never a password', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/users', cookieHeader: w.cookie(w.owner), body: { displayId: 'sara', name: 'Sara', roleId: 'accountant', scopeId: 'c1', csrf: w.csrf(w.owner) } });
  assert.equal(r.status, 303);
  // Narrowed for UX round 6 M7: every admin page now carries a "Change password" nav link, so the
  // promise is that no page ever shows a password field or a generated password, not that the word is absent.
  assert.equal(/type="password"|one-time password|Your password is/i.test(r.body), false);
  const page = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /Sara/);
  assert.equal(/type="password"|one-time password|Your password is/i.test(page.body), false);
});

test('AU-9 an invitation token is shown once to the owner and is never in the audit log', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'viewer', csrf: w.csrf(w.owner) } });
  assert.equal(r.status, 201);
  const token = /<code>([^<]+)<\/code>/.exec(r.body)?.[1];
  assert.ok(token && token.length > 10);
  assert.equal(JSON.stringify(w.audit.list()).includes(token), false, 'the invitation token reached the audit log');
});

test('AU-10 a refused form post renders an error page and changes nothing', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/users', cookieHeader: w.cookie(w.viewer), body: { displayId: 'x', name: 'X', roleId: 'viewer', csrf: w.csrf(w.viewer) } });
  assert.ok(r.status === 404 || r.status === 403);
  assert.equal(w.org.users.some((u) => u.id === 'x' || u.displayId === 'x'), false);
});

test('AU-11 the audit page shows the head and the newest entries, and a viewer cannot reach it', async () => {
  const w = world();
  await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  const page = await w.ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  // Round 7 L8: the count line reads as a sentence now ("N entries, newest first · the record numbers run up to M").
  assert.equal(page.status, 200); assert.match(page.body, /entries for this organization, newest first/);
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.viewer) })).status, 404);
});

test('AU-12 sign-out needs the token and a POST: a GET only offers the form, a post without the token changes nothing', async () => {
  const w = world();
  const cookie = w.cookie(w.owner);
  const get = await w.ui.handle({ method: 'GET', path: '/admin/logout', cookieHeader: cookie });
  assert.equal(get.status, 200); assert.match(get.body, /<form method="post" action="\/admin\/logout">/);
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: cookie })).status, 200, 'a GET ended the session');
  const noToken = await w.ui.handle({ method: 'POST', path: '/admin/logout', cookieHeader: cookie, body: {} });
  assert.equal(noToken.status, 403);
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: cookie })).status, 200);
  const ok = await w.ui.handle({ method: 'POST', path: '/admin/logout', cookieHeader: cookie, body: { csrf: w.csrf(w.owner) } });
  assert.equal(ok.status, 303); assert.equal(ok.headers.Location, '/login?signedout=1', 'signing out landed on a bare form with no word about it');
  assert.equal((await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: cookie })).status, 401);
});

test('AU-13 the sign-in page is a plain form with a double-submit cookie, and a wrong password is one uniform answer', async () => {
  const w = world();
  const get = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  assert.equal(get.status, 200);
  const setCookie = get.headers['Set-Cookie'];
  assert.match(setCookie, /^sfa_csrf=[A-Za-z0-9_-]{16,}; Path=\/; HttpOnly; SameSite=Strict$/);
  const csrfCookie = setCookie.split(';')[0];
  const token = /name="csrf" value="([^"]+)"/.exec(get.body)?.[1];
  assert.ok(token);
  const bad = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'wrong-password-here', csrf: token } });
  assert.equal(bad.status, 401);
  assert.match(bad.body, /did not match an account/);
  const noCsrf = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'x' } });
  assert.equal(noCsrf.status, 403);
  assert.ok(w.audit.list().some((e) => e.event === 'csrf_refused' && e.detail?.rule === 'login-csrf'));
});

test('AU-14 a correct sign-in sets a session cookie and redirects to the organization page', async () => {
  const w = world();
  const get = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  const csrfCookie = get.headers['Set-Cookie'].split(';')[0];
  const token = /name="csrf" value="([^"]+)"/.exec(get.body)?.[1];
  w.credentials.set(w.owner.userKey, 'a-very-long-password');
  const ok = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'a-very-long-password', csrf: token } });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.Location, '/admin');
  assert.match(ok.headers['Set-Cookie'], /^sfa_session=/);
});

const report = { findings: [
  { id: 'F1', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '12.40' },
  { id: 'F2', rule: 'repost', claimState: 'needs-review', currency: 'USD', money: null },
] };

test('AU-15 a client page shows the findings the check found, and an amount only where the engine recorded one', async () => {
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null));
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200);
  // The page used to print the engine's own words ('fee-preview', 'needs-review'); a UX reviewer could not read them, so the page
  // says the plain thing and the engine's names stay in the record.
  assert.match(r.body, /Fee check/); assert.match(r.body, /USD 12\.40/);
  assert.match(r.body, /Needs your review/); assert.match(r.body, /no amount/);
  assert.equal(/USD\s*0/.test(r.body), false, 'a finding with no amount was shown as zero');
});

test('AU-16 a client with no check shows that plainly rather than an empty table', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200);
  assert.match(r.body, /No check has been run/);
});

test('AU-17 a decision from the client page goes through the route table and lands in the store', async () => {
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null));
  const key = findingKey(report.findings[0]);
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: 'invoice matches', csrf: w.csrf(w.acc) } });
  assert.equal(r.status, 303);
  assert.equal((w.service.read().decisions.c1 ?? []).length, 1);
});

test('AU-18 a client page for someone without a grant is the same not-found page, and no decision is written', async () => {
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null));
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c2', cookieHeader: w.cookie(w.viewer) });
  assert.equal(r.status, 404);
  assert.equal(r.body.includes('fee-preview'), false, 'a refusal leaked finding text');
});

test('AU-20 the Add a person page is reachable: both the direct form and the invitation form render', async () => {
  // A UX reviewer found this page dead: the API_FOR lookup ran before the users/new branch, so the branch could never run and the
  // link on People led to "Not found". The page is the only way to add a person or create an invitation, so it has to answer 200.
  const w = world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/users/new', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200);
  // The direct-add form was removed: it created a person with no password and no way to get one (AU-29).
  assert.match(r.body, /action="\/admin\/invites"/);
});

test('AU-21 a viewer cannot reach the Add a person page', async () => {
  const w = world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/users/new', cookieHeader: w.cookie(w.viewer) });
  assert.equal(r.status, 404);
});

test('AU-22 the decision form posts the key the engine uses, and a recorded decision is shown with who and when', async () => {
  // A security reviewer found the form sent the finding's display id where the engine wants findingKey(f), so "Record decision"
  // failed every time. The key is read out of the rendered page here, not built by the test, so the page's own value is what runs.
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null));
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.acc) });
  assert.equal(page.status, 200);
  const option = /<select id="decide-findingKey" name="findingKey"><option value="([^"]+)"/.exec(page.body)?.[1];
  assert.ok(option, 'no finding option was rendered');
  assert.equal(option, findingKey(report.findings[0]), 'the option value is not the engine finding key');
  const post = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: option, action: 'accept', reason: 'invoice matches the PO', csrf: w.csrf(w.acc) } });
  assert.equal(post.status, 303);
  assert.match(String(post.headers.Location), /recorded=/, 'no confirmation was carried back to the page');
  const after = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1?recorded=' + encodeURIComponent(option), cookieHeader: w.cookie(w.acc) });
  assert.match(after.body, /Recorded/);
  assert.match(after.body, /invoice matches the PO/, 'the page does not show the decision it just recorded');
  assert.match(after.body, /Decided by/, 'the page does not say who decided');
});

test('AU-23 adding a client confirms it on the page it returns to', async () => {
  const w = world();
  const post = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'acme', name: 'Acme Trading', csrf: w.csrf(w.owner) } });
  assert.equal(post.status, 303);
  assert.match(String(post.headers.Location), /added=/);
  const page = await w.ui.handle({ method: 'GET', path: String(post.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /role="status"/);
  assert.match(page.body, /Acme Trading/);
});

test('AU-24 a refused form comes back with what the person typed and a reason', async () => {
  const w = world();
  const post = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { id: 'c1', name: 'Alpha again', csrf: w.csrf(w.owner) } });
  assert.equal(post.status, 409);
  assert.match(post.body, /role="alert"/);
  assert.match(post.body, /already exists/i);
  assert.match(post.body, /value="c1"/, 'the typed client code was thrown away');
  assert.match(post.body, /value="Alpha again"/, 'the typed name was thrown away');
});

test('AU-25 an organization with no clients says what to do first', async () => {
  const w = world();
  const registry = w.registry; const org = registry.orgFor({ orgId: 'o1' });
  org.clients.length = 0;
  const page = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /Add your first client/);
});

test('AU-26 the grant form offers people by name, not a raw user key to type', async () => {
  const w = world();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /<select id="grant-userKey" name="userKey">/);
  assert.match(page.body, /Nadia/, 'the people on the page are not offered by name');
  assert.equal(/<input id="grant-userKey"/.test(page.body), false, 'the raw user key is still typed by hand');
});

test('UI-INV-1 the invitation page asks for a password in the browser, and redeeming works without a session', async () => {
  // A UX reviewer found redeeming existed only as a JSON call: /invite, /redeem, /invitation and /accept all 404, so a
  // non-technical second person could not join. The page is pre-session by design.
  const w = world();
  const made = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'accountant', scopeId: 'c1', csrf: w.csrf(w.owner) } });
  assert.equal(made.status, 201);
  const token = /<code>([^<]+)<\/code>/.exec(made.body)?.[1];
  assert.ok(token, 'the invitation page shows no token');
  assert.match(made.body, new RegExp('/invite\\?token='), 'the invitation is not offered as a link');
  const page = await w.ui.handle({ method: 'GET', path: '/invite?token=' + encodeURIComponent(token), cookieHeader: '' });
  assert.equal(page.status, 200);
  assert.match(page.body, /name="password"/);
  assert.match(page.body, /name="token"/);
  const done = await w.ui.handle({ method: 'POST', path: '/invite', cookieHeader: '', body: { token, password: 'a-very-long-password', confirm: 'a-very-long-password' } });
  assert.equal(done.status, 200);
  assert.match(done.body, /Sign in/);
  const omar = w.registry.findByDisplay('omar')[0];
  assert.ok(omar, 'no user was created');
  assert.equal(w.credentials.has(omar.userKey), true, 'no password was set');
});

test('UI-INV-2 a short password or a mismatch comes back with a plain reason and creates nothing', async () => {
  const w = world();
  const made = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'accountant', scopeId: 'c1', csrf: w.csrf(w.owner) } });
  const token = /<code>([^<]+)<\/code>/.exec(made.body)?.[1];
  const before = w.registry.listUsers('o1').length;
  const short = await w.ui.handle({ method: 'POST', path: '/invite', cookieHeader: '', body: { token, password: 'short', confirm: 'short' } });
  assert.equal(short.status, 400);
  assert.match(short.body, /at least 12/);
  const mismatch = await w.ui.handle({ method: 'POST', path: '/invite', cookieHeader: '', body: { token, password: 'a-very-long-password', confirm: 'a-different-password' } });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.body, /match/);
  assert.equal(w.registry.listUsers('o1').length, before);
});

test('AU-27 a person with one client lands on their clients, not on a not-found page', async () => {
  // A UX reviewer signed in as an accountant scoped to one client: sign-in always redirected to /admin, which that person may not
  // open, so the first screen was "Not found", and every link in the nav led to the same place.
  const w = world();
  const post = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: '', body: { displayId: 'acc', password: 'a-very-long-password', csrf: 'x' } });
  // The double-submit check needs the cookie the GET set, so this path is exercised through the real flow in e2e; here the landing
  // decision itself is what matters.
  const page = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.acc) });
  assert.equal(page.status, 303);
  assert.equal(page.headers.Location, '/admin/clients');
  const clients = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.acc) });
  assert.equal(clients.status, 200);
  assert.match(clients.body, /Clients/);
  assert.equal(/href="\/admin\/users"/.test(clients.body), false, 'the nav offers a page this person cannot open');
  assert.equal(/href="\/admin\/audit"/.test(clients.body), false);
});

test('AU-28 the owner still sees the whole navigation', async () => {
  const w = world();
  const page = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /href="\/admin\/users"/);
  assert.match(page.body, /href="\/admin\/audit"/);
});

test('AU-29 adding a person is one invitation, and the role defaults to nothing privileged', async () => {
  // A UX reviewer added a person through "Add directly": no password, no invitation, so nobody could sign in as them, and the
  // role dropdown's first option was org_admin, so leaving it alone made them an administrator.
  const w = world();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/users/new', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.equal(/action="\/admin\/users"/.test(page.body), false, 'the direct-add form is still offered');
  assert.match(page.body, /action="\/admin\/invites"/);
  const firstOption = /<select id="roleId" name="roleId">\s*<option value="([^"]*)"/.exec(page.body)?.[1];
  assert.equal(firstOption, '', 'the role select starts on a real role: ' + firstOption);
});

// ---- UX round 2: the admin experience after a reviewer read every page ------------------------------------------------
const uxReport = { findings: [
  { id: 'F-1', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '12.5', sku: 'SKU-1' },
  { id: 'F-2', rule: 'repost', claimState: 'unknown', sku: 'SKU-2' },
] };
const withReport = () => world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: uxReport } : null));

test('UX-DEC-1 a decision reads as a finding, a person and a time, and the finding shows the decision in force', async () => {
  // UX round 2 item 4: the table showed a hash prefix, a uk- key and an ISO timestamp, kept every row with no word about which one
  // stands, and the findings table did not say a finding had been decided.
  const w = withReport();
  const posted = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: findingKey(uxReport.findings[0]), action: 'accept', reason: 'invoice matches the purchase order', csrf: w.csrf(w.acc) } });
  assert.equal(posted.status, 303);
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.acc) });
  assert.equal(page.status, 200);
  assert.match(page.body, /<th scope="col">Decision<\/th>/, 'the findings table has no decision column');
  assert.match(page.body, /invoice matches the purchase order/);
  assert.match(page.body, /Sara/, 'the decision does not name the person who made it');
  assert.equal(/uk-[0-9a-f]{8}/.test(page.body), false, 'a raw user key is on the page');
  assert.equal(/T\d\d:\d\d:\d\d\.\d+Z/.test(page.body), false, 'an ISO timestamp is on the page');
  assert.match(page.body, /already accepted/, 'the picker does not warn that the finding is already decided');
});

test('UX-HIDE-1 a role that cannot record a decision is not shown the form, and is told why', async () => {
  // UX round 2 item 5: a reviewer and a viewer were shown the form and then told "that client or finding was not found", which is
  // false. The form is not offered and the sentence says what their role can do.
  const w = withReport();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.viewer) });
  assert.equal(page.status, 200);
  assert.equal(/Record decision<\/button>/.test(page.body), false, 'a viewer was offered the decision form');
  assert.match(page.body, /can see this client but not record decisions/);
});

test('UX-HIDE-2 a role that can see people but not invite them is told so, and offered no form', async () => {
  const w = world();
  const made = await w.authz.handle({ method: 'POST', path: '/api/org/roles', cookieHeader: w.cookie(w.owner), body: { id: 'people_lead', name: 'People lead', actions: ['view', 'manage'], rank: 50 } });
  assert.equal(made.status, 201, 'a custom role could not be created: ' + JSON.stringify(made.body));
  const lead = w.registry.addUser({ orgId: 'o1', displayId: 'lead', name: 'Omar' });
  grantRole(w.org, lead.userKey, 'people_lead', { level: 'org' });
  const page = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(lead) });
  assert.equal(page.status, 200);
  assert.equal(/href="\/admin\/users\/new"/.test(page.body), false, 'a person who cannot invite was offered the add link');
  assert.equal(/Give role<\/button>/.test(page.body), false, 'a person who cannot assign was offered the grant form');
  assert.match(page.body, /can see people but not invite them/);
});

test('UX-REF-1 a refused form says what is wrong and keeps the sign-in name', async () => {
  // UX round 2 item 8: "Not created." with no cause, and the typed values thrown away.
  const w = world();
  const dup = await w.ui.handle({ method: 'POST', path: '/admin/users', cookieHeader: w.cookie(w.owner), body: { displayId: 'acc', roleId: 'accountant', scopeId: 'c1', csrf: w.csrf(w.owner) } });
  assert.equal(dup.status, 409);
  assert.match(dup.body, /already used in your organization/, 'the refusal gives no cause');
  assert.match(dup.body, /Nothing was changed/);
  const rank = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'omar', roleId: 'super_admin', scopeId: '', csrf: w.csrf(w.owner) } });
  assert.ok(rank.status >= 400 && rank.status < 500, 'a refused invitation answered ' + rank.status);
  assert.match(rank.body, /value="omar"/, 'the typed sign-in name was thrown away');
});

test('UX-ROLE-1 the roles page creates a role in words, and a refused role answers 4xx with its cause', async () => {
  // UX round 2 item 9: there was no form at all, and a role without a rank answered 500 with the cause only in the audit log.
  const w = world();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /Create a role/);
  assert.match(page.body, /name="actions_approve"/, 'the permissions are not offered one tick box each');
  const tooSenior = await w.ui.handle({ method: 'POST', path: '/admin/roles', cookieHeader: w.cookie(w.owner), body: { id: 'boss', name: 'Boss', rank: '200', actions_view: '1', csrf: w.csrf(w.owner) } });
  assert.ok(tooSenior.status >= 400 && tooSenior.status < 500, 'a refused role answered ' + tooSenior.status);
  assert.match(tooSenior.body, /Not created\./);
  const ok = await w.ui.handle({ method: 'POST', path: '/admin/roles', cookieHeader: w.cookie(w.owner), body: { id: 'checker', name: 'Checker', rank: '30', actions_view: '1', actions_approve: '1', csrf: w.csrf(w.owner) } });
  assert.equal(ok.status, 303);
  const after = await w.ui.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /Checker/);
  assert.match(after.body, /Approve and sign off/, 'the permissions are not in plain words');
});

test('UX-PLAIN-1 the organization page and the audit log are in a person\'s words', async () => {
  // UX round 2 item 11: "you are uk-…", "super_admin", "handler_error", "permission_denied".
  const w = world();
  const org = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  // Round 7 L7: the name is no longer repeated after the heading, so the sentence starts with it.
  assert.match(org.body, /You are Nour/);
  assert.equal(/uk-[0-9a-f]{8}/.test(org.body), false, 'the page shows the key the server uses');
  assert.match(org.body, /Super admin/);
  await w.ui.handle({ method: 'POST', path: '/api/org/grants', cookieHeader: w.cookie(w.viewer), body: {} });
  const audit = await w.ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(/handler_error|permission_denied|admin_refused/.test(audit.body), false, 'raw event names are on the page');
  assert.match(audit.body, /What happened/);
});

test('UX-AMT-1 amounts read at one precision and a missing amount says why', async () => {
  // UX round 2 item 12: "USD 12.5" and "USD 3" sat next to each other, and "no amount" gave no reason.
  const w = withReport();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.acc) });
  assert.match(page.body, /USD 12\.50/);
  assert.match(page.body, /no amount \(the check recorded none\)/);
});

test('UX-LOGIN-1 the sign-in name survives a wrong password, signing out says so, and a deep link comes back', async () => {
  // UX round 2 items 13 and 14.
  const w = world();
  const get = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  const csrf = /name="csrf" value="([^"]+)"/.exec(get.body)?.[1];
  const csrfCookie = get.headers['Set-Cookie'].split(';')[0];
  const bad = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'not-the-password', csrf } });
  assert.equal(bad.status, 401);
  assert.match(bad.body, /value="owner"/, 'the sign-in name was cleared');
  const out = await w.ui.handle({ method: 'GET', path: '/login?signedout=1', cookieHeader: '' });
  assert.match(out.body, /You are signed out\./);
  const deep = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: '' });
  assert.equal(deep.status, 401);
  assert.match(deep.body, /\/login\?next=%2Fadmin%2Fusers/, 'the page asked for is not carried to the sign-in form');
});

test('UX-WRAP-1 every table scrolls inside a named region a keyboard can reach', async () => {
  // UX round 2 item 16: the People, Roles and Teams tables had no wrapper, no label and no keyboard reach.
  const w = world();
  for (const path of ['/admin/users', '/admin/roles', '/admin/teams', '/admin/clients', '/admin/audit']) {
    const page = await w.ui.handle({ method: 'GET', path, cookieHeader: w.cookie(w.owner) });
    assert.equal(page.status, 200, path + ' answered ' + page.status);
    assert.match(page.body, /<div class="tablewrap" role="region" aria-label="[^"]+" tabindex="0">/, path + ' has no named scroll region');
  }
});

test('UX-LOCKOUT-1 the sign-in page says the wait instead of hanging (round 3 HIGH 2)', async () => {
  // The page is the thing a person sees: when the throttle answers 429, the page says how long to wait and keeps the name.
  const sessions = createSessionStore(); const audit = createAuditLog();
  const authz = { handle: (req) => (req.path === '/api/session' ? { status: 429, body: { error: 'too_many_attempts', retryAfterMs: 12_000 } } : { status: 200, body: {} }) };
  const ui = createAdminUi({ authz, sessions, audit, key: 'lockout-csrf-key-0123456789' });
  const get = await ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  const csrf = /name="csrf" value="([^"]+)"/.exec(get.body)?.[1];
  const csrfCookie = get.headers['Set-Cookie'].split(';')[0];
  const post = await ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'wrong-password-here', csrf } });
  assert.equal(post.status, 429, 'the page answered ' + post.status);
  assert.match(post.body, /Too many attempts\. Wait 12 seconds/);
  assert.match(post.body, /value="owner"/, 'the sign-in name was cleared');
});

test('UX-DECIDE-REFUSE a refused decision comes back as the same form with the choices kept and a cause worth reading (round 3 item 3)', async () => {
  // Round 3 UX item 3: a refused decision landed on a page with one sentence, no cause and no form, so the person had to find the
  // client again and retype the whole decision.
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: uxReport } : null));
  const key = findingKey(uxReport.findings[0]);
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: '   ', csrf: w.csrf(w.acc) } });
  assert.equal(r.status, 400);
  assert.match(r.body, /A decision needs a reason/);
  assert.match(r.body, /<form method="post" action="\/admin\/clients\/c1\/decisions">/, 'the form is gone: the person has nowhere to correct the entry');
  assert.match(r.body, new RegExp(`<option value="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" selected>`), 'the finding they chose is not kept');
  assert.match(r.body, /<option value="accept" selected>/, 'the decision they chose is not kept');
  const again = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: 'invoice matches the PO', csrf: w.csrf(w.acc) } });
  assert.equal(again.status, 303, 'the corrected decision was not accepted');
});

test('UX-INVITE-2 the invitation is a link a person can send, says who it is for, its code can be typed, and the page names the sign-in after (round 3 item 4)', async () => {
  // Round 3 UX item 4: the invitation page gave a relative path (unusable as a link), never said who the invitation was for, showed a
  // code that the invitation page had no field for, and after redeeming never said which sign-in name to use.
  const w = world();
  const made = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: 'sara', roleId: 'accountant', csrf: w.csrf(w.owner) }, origin: 'http://127.0.0.1:8080' });
  assert.equal(made.status, 201);
  assert.match(made.body, /http:\/\/127\.0\.0\.1:8080\/invite\?token=/, 'the link is not one a person can send');
  assert.match(made.body, /sign-in name sara/);
  assert.match(made.body, /role (?:A|a)ccountant/);
  const token = /\/invite\?token=([A-Za-z0-9_-]+)/.exec(made.body)[1];
  const form = await w.ui.handle({ method: 'GET', path: '/invite', cookieHeader: '' });
  assert.match(form.body, /<input id="code" name="token"/, 'the invitation page has no field for the code it shows');
  const done = await w.ui.handle({ method: 'POST', path: '/invite', cookieHeader: '', body: { token, password: 'a-long-enough-passphrase', confirm: 'a-long-enough-passphrase' } });
  assert.equal(done.status, 200);
  assert.match(done.body, /sign in now as <strong>sara<\/strong>/);
});

test('UX-CAUSE-1 a refused team, invitation or role says its own cause, not the generic "form not filled in" (round 3 item 5)', async () => {
  // Round 3 UX item 5: several refusals carried the wrong cause because the rule they now answer with had no sentence.
  const w = world();
  const first = await w.ui.handle({ method: 'POST', path: '/admin/teams', cookieHeader: w.cookie(w.owner), body: { id: 't1', name: 'Team one', csrf: w.csrf(w.owner) } });
  assert.ok([201, 303].includes(first.status), 'the first team was refused: ' + first.status);
  const dup = await w.ui.handle({ method: 'POST', path: '/admin/teams', cookieHeader: w.cookie(w.owner), body: { id: 't1', name: 'Again', csrf: w.csrf(w.owner) } });
  assert.equal(dup.status, 400);
  assert.match(dup.body, /already a team with that code/);
  const blank = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { displayId: '  ', roleId: 'accountant', csrf: w.csrf(w.owner) } });
  assert.equal(blank.status, 400);
  assert.match(blank.body, /needs the name the person will sign in with/);
});

test('UX-AUDIT-2 a recorded decision is in the audit log, and the page explains the number gaps (round 3 MEDIUM)', async () => {
  // A decision changes what the organization says about a client's money and was not in the audit log at all, so the log could not
  // show it was made. The entry numbers are the server's own, and an org sees only its own entries, so the page says why they have
  // gaps instead of leaving a reader to wonder whether entries were removed.
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: uxReport } : null));
  const key = findingKey(uxReport.findings[0]);
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.acc), body: { findingKey: key, action: 'accept', reason: 'invoice matches the PO', csrf: w.csrf(w.acc) } });
  assert.equal(r.status, 303);
  const logged = w.audit.list().filter((e) => e.event === 'decision_recorded');
  assert.equal(logged.length, 1, 'the decision is not in the audit log');
  assert.equal(logged[0].target, 'c1');
  assert.equal(logged[0].detail.findingKey, key);
  assert.equal(logged[0].detail.reason, undefined, 'the reason belongs to the client record, not the log');
  const page = await w.ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  // Round 7 L8: one sentence carries the count and the gaps; the paragraph that repeated it is gone.
  assert.match(page.body, /you see only your own entries, so the numbers can skip/);
  assert.match(page.body, /Decisions? recorded|Recorded a decision/i);
});

test('UX-429-1 the too-many-requests page says the wait in a header and offers a way onward (round 3 MEDIUM)', async () => {
  // A 429 page with no Retry-After header and no navigation leaves a person stuck, and a client with nothing to read.
  const sessions = createSessionStore(); const audit = createAuditLog();
  const authz = { handle: (req) => (req.path.startsWith('/api/clients/c1') ? { status: 429, body: { error: 'rate_limited', retryAfterMs: 12_000 } } : { status: 200, body: { clients: [], user: {} } }) };
  const ui = createAdminUi({ authz, sessions, audit, key: 'rate-csrf-key-0123456789', registry: null, data: () => null });
  const session = sessions.mint({ userKey: 'u1', orgId: 'o1' });
  const r = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: 'sfa_session=' + session.token, remote: '1.2.3.4' });
  assert.equal(r.status, 429, 'the page answered ' + r.status);
  assert.equal(r.headers?.['Retry-After'], '12', 'no Retry-After header');
  assert.match(r.body, /Back to the organization/);
  assert.match(r.body, /Try again in 12 seconds/);
});

test('UX-M2 a flood of bad-token sign-in posts writes one entry, not one per request (round 4 M2)', async () => {
  // Round 4 M2: every POST /login with a bad CSRF token appended an audit entry before any limiter, so 3000 requests grew the log
  // from 554 bytes to 1.1 MB with no refusal, each append re-serialising the whole file.
  const w = world();
  const get = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  const csrfCookie = get.headers['Set-Cookie'].split(';')[0];
  for (let i = 0; i < 40; i += 1) {
    const r = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'x', csrf: 'wrong-token' }, remote: '10.0.0.7' });
    assert.equal(r.status, 403);
  }
  const entries = w.audit.list().filter((e) => e.event === 'csrf_refused');
  assert.equal(entries.length, 1, '40 bad-token posts wrote ' + entries.length + ' entries');
  assert.equal(entries[0].detail.rule, 'login-csrf');
});

test('L2 two page requests in flight at once do not share their navigation or their source', async () => {
  // Round 4 L2: the page layer kept the request's path and the limiter's source in module variables set before an await, so a second
  // request arriving while the first waited overwrote them. The first page then rendered as if it were the second: wrong item marked
  // current in the navigation, and its inner API call charged to the other request's source. Two people, one page each, is enough.
  const w = world();
  let release; const gate = new Promise((r) => { release = r; });
  const slow = { handle: async (req) => { if (req.path === '/api/org') await gate; return w.authz.handle(req); } };
  const ui = createAdminUi({ authz: slow, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], key: 'test-csrf-key-0123456789' });
  const cookie = w.cookie(w.owner);
  const first = ui.handle({ method: 'GET', path: '/admin', cookieHeader: cookie, remote: 'first' });
  // Let the first request reach its await, then run the second one to completion.
  await new Promise((r) => setTimeout(r, 20));
  const second = await ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: cookie, remote: 'second' });
  assert.equal(second.status, 200);
  release();
  const A = await first;
  assert.equal(A.status, 200);
  assert.match(A.body, /href="\/admin" aria-current="page"/, 'the organization page did not mark itself current');
  assert.doesNotMatch(A.body, /href="\/admin\/audit" aria-current="page"/, 'the organization page marked another request\'s page current');
});

test('L6 a sign-in token this server did not issue is refused, so another local app cannot plant the cookie', async () => {
  // Round 4 L6: the sign-in CSRF check compared a cookie with a form field and nothing else. Cookies are not port-isolated, so any
  // other web app on localhost could set `sfa_csrf` to a value of its choosing and post that same value, which is the whole of the
  // double-submit check. The token now has to be one this server minted and still remembers.
  const w = world();
  const planted = 'attacker-chosen-value';
  const r = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: 'sfa_csrf=' + planted, body: { csrf: planted, displayId: 'owner', password: 'whatever-it-is' } });
  assert.equal(r.status, 403, 'a planted sign-in token was accepted');
  // The ordinary flow still works: the GET mints a token, and the POST that carries it reaches the credential check (401 here, because
  // this fixture has no password for the owner).
  const g = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '', body: {} });
  const token = /sfa_csrf=([^;]+)/.exec(g.headers?.['Set-Cookie'] ?? '')?.[1];
  assert.ok(token, 'the sign-in page did not mint a token');
  const real = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: 'sfa_csrf=' + token, body: { csrf: token, displayId: 'owner', password: 'wrong-password-1' } });
  assert.equal(real.status, 401, 'the real token did not reach the credential check: ' + real.status);
});

test('UX-14 a page does not claim a change from the address alone', async () => {
  // Round 3 UX 14: the "Recorded." and "Saved:" banners were driven by the URL, so /admin/clients/c1?recorded=anything told a person a
  // decision was in the record when nothing had been recorded, and /admin/clients?added=anything claimed a client that never existed.
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null));
  const client = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1?recorded=not-a-real-finding', cookieHeader: w.cookie(w.owner) });
  assert.equal(client.status, 200);
  assert.doesNotMatch(client.body, /Recorded\. The decision is in the record/, 'the page claimed a decision that was never recorded');
  const clients = await w.ui.handle({ method: 'GET', path: '/admin/clients?added=never-created', cookieHeader: w.cookie(w.owner) });
  assert.equal(clients.status, 200);
  assert.doesNotMatch(clients.body, /Saved: never-created/, 'the page claimed a client that was never created');
  const teams = await w.ui.handle({ method: 'GET', path: '/admin/teams?added=never-created', cookieHeader: w.cookie(w.owner) });
  assert.doesNotMatch(teams.body, /Saved: never-created/, 'the page claimed a team that was never created');
});

test('UX-PRESENT-1 the header says who is signed in, times are local, amounts keep their digits, and tables name their columns', async () => {
  // Round 3 UX 15-19: no identity in the header, UTC times on admin pages, an amount rounded to two places on a page that says nothing
  // is rounded and no thousands separator, header cells with no scope and no caption, and a not-found page that dropped the nav.
  const findings = [
    { id: 'F1', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '1234567.891' },
    { id: 'F2', rule: 'repost', claimState: 'needs-review', currency: 'USD', money: '12.5' },
  ];
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings } } : null));
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (orgId, clientId) => (clientId === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings } } : null), decisions: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const client = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(client.status, 200);
  assert.match(client.body, /Signed in as Nour/, 'the header does not say who is signed in');
  assert.match(client.body, /USD 1,234,567\.891/, 'the amount was rounded or not grouped');
  assert.match(client.body, /USD 12\.50/, 'a two-place amount is no longer shown at two places');
  assert.match(client.body, /<th scope="col">/, 'a header cell has no scope');
  assert.match(client.body, /<caption>Findings<\/caption>/, 'the table has no caption');
  assert.match(client.body, /nav a\[aria-current="page"\]\{font-weight/, 'the current page has no visible style');
  // A signed-in person who asks for a page their role does not include keeps the navigation and is told why, in words.
  const missing = await ui.handle({ method: 'GET', path: '/admin/nope', cookieHeader: w.cookie(w.owner) });
  assert.equal(missing.status, 404);
  assert.match(missing.body, /Not available for your role, or it does not exist/);
  assert.match(missing.body, /Sign out/, 'the not-found page dropped the navigation and sign out');
  // A time on an admin page is the server's local time, and the page names the zone.
  w.audit.append({ event: 'login', actor: w.owner.userKey, action: 'login', target: null, outcome: 'ok', detail: null, at: '2026-12-03T19:56:13.000Z' });
  const audit = await ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(audit.status, 200);
  assert.match(audit.body, /2026-12-03 20:56 \(Europe\/Berlin\)/, 'the time is not local, or the zone is not named');
});

test('UX-AUDIT-3 a refused sign-in says why it was refused, in words', async () => {
  // Round 3 UX 9: the log showed "login ... Refused" for a wrong password and for a throttle alike.
  const w = world();
  // Attributed to this organization's owner: an anonymous refusal is deliberately not visible in any organization's audit view, which
  // is the documented limit (CONTRACT-DECISIONS), so the fixture uses the signed-in shape a wrong password for a known name produces.
  w.audit.append({ event: 'login', actor: w.owner.userKey, action: 'login', target: null, outcome: 'refused', detail: { rule: 'invalid-credentials', orgIds: ['o1'] }, at: '2026-12-03T19:00:00.000Z' });
  w.audit.append({ event: 'login', actor: w.owner.userKey, action: 'login', target: null, outcome: 'refused', detail: { rule: 'too-many-attempts' }, at: '2026-12-03T19:01:00.000Z' });
  const page = await w.ui.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Sign-in refused \(wrong name or password\)/);
  assert.match(page.body, /Sign-in refused \(too many attempts\)/);
});

test('UX-6-11 the People page lists who is waiting and can take an invitation back, and a team can be given a client', async () => {
  const w = world();
  // A pending invitation for this organization.
  w.ui; // the world's ui shares the same invites table through the API, so an invitation is created through it.
  const created = await w.ui.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner), displayId: 'newbie', roleId: 'accountant' } });
  assert.equal(created.status, 201, 'the invitation was not created: ' + created.status);
  const people = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.equal(people.status, 200);
  assert.match(people.body, /Waiting to join/, 'the People page does not say who is waiting');
  assert.match(people.body, /newbie/);
  assert.match(people.body, /\/admin\/invites\/revoke/, 'there is no way to take the invitation back');
  const revoked = await w.ui.handle({ method: 'POST', path: '/admin/invites/revoke', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner), id: /name="id" value="([0-9a-f]{8,})"/.exec(people.body)?.[1] } });
  assert.equal(revoked.status, 303, 'revoking answered ' + revoked.status);
  const after = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.doesNotMatch(after.body, /newbie/, 'the revoked invitation is still listed');
  // A team can be given a client, which it could not before.
  await w.ui.handle({ method: 'POST', path: '/admin/teams', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner), id: 't1', name: 'Team one' } });
  const teams = await w.ui.handle({ method: 'GET', path: '/admin/teams', cookieHeader: w.cookie(w.owner) });
  assert.match(teams.body, /\/admin\/teams\/t1\/clients/, 'a team has no way to be given a client');
  const assigned = await w.ui.handle({ method: 'POST', path: '/admin/teams/t1/clients', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner), clientId: 'c1' } });
  assert.equal(assigned.status, 303, 'assigning a client answered ' + assigned.status);
  const shown = await w.ui.handle({ method: 'GET', path: '/admin/teams', cookieHeader: w.cookie(w.owner) });
  // Round 7 L4: the column shows the client's name; the code is still the team's own record of what it holds.
  assert.match(shown.body, /Alpha/, 'the team does not show the client it was given');
});

// UX round 6 (HIGH H4, H3, M1, M2, M5, M6, M9). These are view-side: they assert what the page shows, not what the engine allows.
const uxWorld = (opts = {}) => {
  // A real finding carries a title: the sentence the check wrote (round 8 M5 shows it as the row's name).
  const findings = opts.findings ?? [{ id: 'F-001', rule: 'fee-preview', title: 'SYN-SKU-1: per unit went from 3.95 to 8.00 on 2026-10-01', state: 'claimable', money: { amount: '-45.10', currency: 'USD' } }];
  const dataIn = (clientId) => (clientId === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings } } : null);
  const data = (orgId, clientId) => dataIn(clientId);
  const w = world(dataIn);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data, importReport: opts.importReport ?? null, decisions: (orgId, id) => w.service.read().decisions?.[id] ?? [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  return { ...w, ui2: ui, data, findings };
};

test('UXR6-H4 recording a decision shows the confirmation: the redirect keeps the whole 64-character finding key', async () => {
  const w = uxWorld();
  const key = findingKey(w.findings[0]);
  assert.equal(key.length, 64, 'the fixture key is not 64 characters, so this test proves nothing about truncation');
  const post = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/decisions', cookieHeader: w.cookie(w.owner), body: { csrf: w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1])), findingKey: key, action: 'accept', reason: 'checked the fee preview' } });
  assert.equal(post.status, 303, 'the decision was not recorded: ' + post.status + ' ' + JSON.stringify(post.body).slice(0, 200));
  const loc = post.headers.Location;
  const recorded = new URLSearchParams(loc.split('?')[1] ?? '').get('recorded');
  assert.equal(recorded, key, 'the redirect dropped part of the finding key, so the page can never show the confirmation');
  const page = await w.ui2.handle({ method: 'GET', path: loc, cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /role="status"[^>]*>Recorded/, 'no Recorded confirmation after a successful decision');
});

test('UXR6-H3 a created role shows the name that was typed, and can be given to someone', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const made = await w.ui2.handle({ method: 'POST', path: '/admin/roles', cookieHeader: w.cookie(w.owner), body: { csrf, id: 'clerk', name: 'Senior Clerk', rank: '44', actions_view: '1', actions_create: '1' } });
  assert.equal(made.status, 303, 'the role was not created: ' + made.status);
  const roles = await w.ui2.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.match(roles.body, /Senior Clerk/, 'the role table shows the short code instead of the name that was typed');
  const people = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(people.body, /value="clerk"/, 'a role this organization created cannot be given from the People page');
  const add = await w.ui2.handle({ method: 'GET', path: '/admin/users/new', cookieHeader: w.cookie(w.owner) });
  assert.match(add.body, /value="clerk"/, 'a role this organization created cannot be chosen when adding a person');
});

test('UXR6-H3 a role with no powers is refused with a sentence that says so', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const r = await w.ui2.handle({ method: 'POST', path: '/admin/roles', cookieHeader: w.cookie(w.owner), body: { csrf, id: 'nop', name: 'No powers', rank: '10' } });
  assert.notEqual(r.status, 303, 'a role with no powers was accepted');
  assert.match(r.body, /at least one (power|thing)/i, 'the refusal does not say that a role needs a power');
});

test('UXR6-M1 the audit page names the newest entry it shows, and a refused change reads Refused', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  // A refused change the server recorded: a grant naming a role above the actor's own.
  await w.ui2.handle({ method: 'POST', path: '/admin/grants', cookieHeader: w.cookie(w.owner), body: { csrf, userKey: w.viewer.userKey, roleId: 'super_admin', scopeId: '' } });
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  // Round 7 M4: every cell carries its column name (data-label) so a stacked row still reads as a record.
  // Round 8 M2 added a 'What it was about' column, so the Result cell is the sixth, not the fifth.
  const entries = [...page.body.matchAll(/<td[^>]*>(\d+)<\/td><td[^>]*>[^<]*<\/td><td[^>]*>[^<]*<\/td><td[^>]*>[^<]*<\/td><td[^>]*>[^<]*<\/td><td[^>]*>([^<]*)<\/td>/g)].map((m) => ({ seq: Number(m[1]), result: m[2].trim() }));
  assert.ok(entries.length > 0, 'the audit table rendered no rows');
  const newest = Math.max(...entries.map((e) => e.seq));
  const claimed = /The newest is number (\d+)\./.exec(page.body);
  assert.ok(claimed, 'the header does not name a newest number');
  assert.equal(Number(claimed[1]), newest, 'the header names ' + claimed[1] + ' as newest while the newest row shown is ' + newest);
  assert.ok(entries.some((e) => e.result === 'Refused'), 'a refused change still reads Done: ' + JSON.stringify(entries.slice(0, 4)));
});

test('UXR6-M2 a team is given a client from a list of the clients this organization has, with a saved message', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  await w.ui2.handle({ method: 'POST', path: '/admin/teams', cookieHeader: w.cookie(w.owner), body: { csrf, id: 't1', name: 'Tax team' } });
  const teams = await w.ui2.handle({ method: 'GET', path: '/admin/teams', cookieHeader: w.cookie(w.owner) });
  assert.match(teams.body, /<select[^>]*name="clientId"/, 'the client field is free text, so the owner must remember the code');
  assert.match(teams.body, /value="c1"/, 'the client list does not offer the client this organization has');
  const post = await w.ui2.handle({ method: 'POST', path: '/admin/teams/t1/clients', cookieHeader: w.cookie(w.owner), body: { csrf, clientId: 'c1' } });
  assert.equal(post.status, 303);
  const after = await w.ui2.handle({ method: 'GET', path: post.headers.Location, cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /role="status"[^>]*>Saved/, 'giving a client to a team says nothing on success');
});

test('UXR6-M5 take back names the person in its accessible name and confirms afterwards', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'newbie', roleId: 'accountant' } });
  const people = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(people.body, /aria-label="Take back the invitation for newbie"/, 'every Take back button has the same accessible name');
  const id = /name="id" value="([0-9a-f]{8,})"/.exec(people.body)?.[1];
  const post = await w.ui2.handle({ method: 'POST', path: '/admin/invites/revoke', cookieHeader: w.cookie(w.owner), body: { csrf, id } });
  assert.equal(post.status, 303);
  const after = await w.ui2.handle({ method: 'GET', path: post.headers.Location, cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /role="status"[^>]*>Taken back/, 'taking an invitation back says nothing on success');
});

test('UXR6-M6 the waiting list shows a time in the same zone as the rest of the office', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'newbie', roleId: 'accountant' } });
  const people = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(people.body, /\(Europe\/Berlin\)/, 'the waiting list shows a time in a different zone from the invitation page');
  assert.doesNotMatch(people.body, /\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/, 'the waiting list still shows UTC');
});

test('UXR6-M9 the decision form uses words a person reads, not raw codes', async () => {
  const w = uxWorld();
  const client = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.match(client.body, />Accept</, 'the decision choices are raw codes');
  assert.doesNotMatch(client.body, />mark_filed_outside</, 'a raw decision code is shown to the person choosing');
  assert.match(client.body, /Ready to claim|ready to claim/i, 'the finding state is not in words');
});

test('UXR6-M7 the admin area can change the owner password, and says what it did', async () => {
  const w = uxWorld();
  w.credentials.set(w.owner.userKey, 'the-current-password-1');
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/password', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Change password/);
  const bad = await w.ui2.handle({ method: 'POST', path: '/admin/password', cookieHeader: w.cookie(w.owner), body: { csrf, currentPassword: 'wrong', newPassword: 'a-long-new-password' } });
  assert.match(bad.body, /not your current password/i, 'a wrong current password did not say so');
  const ok = await w.ui2.handle({ method: 'POST', path: '/admin/password', cookieHeader: w.cookie(w.owner), body: { csrf, currentPassword: 'the-current-password-1', newPassword: 'a-long-new-password' } });
  assert.equal(ok.status, 200);
  assert.match(ok.body, /role="status"[^>]*>Password changed/, 'no confirmation after a password change');
  assert.match(ok.body, /sign in again/i);
});

test('UXR6-L the small view fixes: no repeated caption, no desktop scroll hint, empty tables say so, one link colour', async () => {
  const w = uxWorld();
  const home = await w.ui2.handle({ method: 'GET', path: '/admin/teams', cookieHeader: w.cookie(w.owner) });
  assert.equal(home.status, 200);
  // L2: the caption repeats the heading for sighted readers; it is kept for screen readers and taken out of the layout.
  assert.match(home.body, /caption\{position:absolute/, 'the caption is still visible next to the heading');
  assert.match(home.body, /\.tablehint\{display:none/, 'the sideways hint still shows on a wide screen');
  assert.match(home.body, /@media \(max-width:700px\)\{\.tablehint\{display:block\}\}/);
  // L1: a gap between the last field and the button, and under a table.
  assert.match(home.body, /form button\{margin-top:18px\}/);
  // L3: an empty table says so.
  assert.match(home.body, /No teams yet/);
  // L5: one link colour for links and visited links.
  assert.match(home.body, /a,a:visited\{color:#2b5d8a\}/);
  // The clients table in this fixture has a row, so its empty state is not on screen; the teams table above proves the pattern.
  const org = await w.ui2.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(/Organization [^<]*Organization/.test(org.body), false, 'the organization page repeats the word Organization');
  const roles = await w.ui2.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.match(roles.body, /Rank decides who can change what/, 'the roles page does not say what rank does');
});

test('UXR6-H2 the no-check page can run the check on a synthetic file, and says so above the numbers', async () => {
  // A server whose client has no check yet: that is the page a person lands on before any file has been run.
  const w = world(() => null);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], key: 'test-csrf-key-0123456789' });
  const cookie = w.cookie(w.owner);
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: cookie });
  assert.equal(page.status, 200);
  assert.match(page.body, /Run the check on a synthetic file/, 'the page told the person to run the check and offered no way to');
  const csrf = ui.csrfFor(w.sessions.verify(cookie.split('=')[1]));
  const posted = await ui.handle({ method: 'POST', path: '/admin/clients/c1/demo-run', cookieHeader: cookie, body: { csrf } });
  assert.equal(posted.status, 303, 'the demo run answered ' + posted.status);
  assert.match(String(posted.headers?.Location ?? ''), /demo=ok/, 'the demo run did not say it finished');
  const shown = await ui.handle({ method: 'GET', path: '/admin/clients/c1?demo=ok', cookieHeader: cookie });
  assert.match(shown.body, /Synthetic demo run/, 'the result does not say it is a synthetic demo');
  assert.match(shown.body, /own export/, 'the label is on the page but does not say the file is not the seller\'s own');
  assert.match(shown.body, /Nothing from this run is stored in this client's record/);
});

test('UXR7-M1 an org-scoped accountant sees only the pages her role can open', async () => {
  // Round 7 M1: one organization-wide view decided the whole nav, so four of six links were dead ends for an Accountant.
  const w = uxWorld();
  const acc = w.registry.addUser({ orgId: 'o1', displayId: 'acc2' });
  grantRole(w.registry.orgFor({ orgId: 'o1' }), acc.userKey, 'accountant', { level: 'org' });
  const cookie = 'sfa_session=' + w.sessions.mint({ userKey: acc.userKey, orgId: 'o1' }).token;
  const page = await w.ui2.handle({ method: 'GET', path: '/admin', cookieHeader: cookie });
  assert.equal(page.status, 200);
  const nav = /<nav>([\s\S]*?)<\/nav>/.exec(page.body)?.[1] ?? '';
  for (const dead of ['/admin/users', '/admin/roles', '/admin/teams', '/admin/audit']) {
    assert.equal(nav.includes('href="' + dead + '"'), false, 'the nav still offers ' + dead + ' to a role that cannot open it');
  }
  assert.match(nav, /href="\/admin\/clients"/);
  // And the start sentence does not ask her to add a client she cannot add.
  assert.equal(/Add your first client/.test(page.body), false, 'the page asks an accountant to add a client');
});

test('UXR7-M3 the invitation page says where the link works', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const made = await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'newperson', roleId: 'viewer', scopeId: '' } });
  assert.equal(made.status, 201, 'the invitation answered ' + made.status);
  assert.match(made.body, /only works on the computer the app is running on/, 'the page offers a link with no caveat about where it works');
});

test('UXR7-M7 the "Taken back" banner needs an invitation that is actually gone', async () => {
  // Round 7 M7: `?revoked=1` alone showed the banner, so a made-up address said an invitation had been taken back while it still worked.
  const w = uxWorld();
  const made = await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf: w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1])), displayId: 'pending1', roleId: 'viewer', scopeId: '' } });
  assert.equal(made.status, 201);
  const fake = await w.ui2.handle({ method: 'GET', path: '/admin/users?revoked=1', cookieHeader: w.cookie(w.owner) });
  assert.equal(/Taken back/.test(fake.body), false, 'a made-up address claimed an invitation was taken back');
  const waiting = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  const id = /name="id" value="([^"]+)"/.exec(waiting.body)?.[1] ?? '';
  assert.ok(id, 'no invitation id on the page to take back');
  const revoked = await w.ui2.handle({ method: 'POST', path: '/admin/invites/revoke', cookieHeader: w.cookie(w.owner), body: { csrf: w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1])), id } });
  assert.equal(revoked.status, 303);
  const after = await w.ui2.handle({ method: 'GET', path: String(revoked.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /Taken back/, 'a real take-back shows no confirmation');
});

test('UXR7-M4 a table row stacks under 480px and every cell carries its column name', async () => {
  const w = uxWorld();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /<td data-label="[^"]+">/, 'no cell carries its column name, so a stacked row is a pile of bare values');
  const hint = page.body.indexOf('Scroll the table sideways');
  const table = page.body.indexOf('<div class="tablewrap"');
  assert.ok(hint > -1 && table > -1 && hint < table, 'the scroll hint still sits below the table, after every row');
  assert.match(page.body, /@media \(max-width:480px\)/, 'nothing stacks the rows on a narrow screen');
});

test('UXR7-L2 a role reads the same on every page, by its name rather than its id', async () => {
  const w = uxWorld();
  const roles = await w.ui.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.equal(roles.status, 200);
  assert.equal(/<td>org_admin<\/td>/.test(roles.body), false, 'the roles table still shows the internal id');
  assert.match(roles.body, /Org admin/, 'the roles table does not show the role by name');
  const add = await w.ui.handle({ method: 'GET', path: '/admin/users/new', cookieHeader: w.cookie(w.owner) });
  assert.equal(/<option value="org_admin"[^>]*>org_admin</.test(add.body), false, 'the role list still offers the internal id as the label');
});

test('UXR7-L6 the client page counts in plain words and keeps the run id in technical details', async () => {
  const w = uxWorld();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.equal(/finding\(s\)|file\(s\)|item\(s\)/.test(page.body), false, 'a machine plural is still on the page');
  assert.match(page.body, /Technical details:/, 'the run id and rule pack have no technical details line');
});

test('UXR7-M8 the client page offers the export the role builder lists, and the builder says what no page offers', async () => {
  const w = uxWorld();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /href="\/api\/clients\/c1\/export"/, 'the role builder lists Export and no page offers it');
  const roles = await w.ui.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.match(roles.body, /no page offers them yet/, 'the builder does not say which powers no page uses');
});

test('UXR8-M3 a role checkbox is not stretched to the width of a text field, and M1 does not promise a sign-off button', async () => {
  const w = uxWorld();
  const roles = await w.ui.handle({ method: 'GET', path: '/admin/roles', cookieHeader: w.cookie(w.owner) });
  assert.equal(roles.status, 200);
  assert.match(roles.body, /input\[type=checkbox\]\{min-width:0/, 'a checkbox still inherits the 240px minimum width meant for text fields');
  assert.match(roles.body, /fieldset label\{display:flex/, 'a checkbox label is not laid out beside its box');
  assert.equal(/Approve and sign off and Export are used by the client page's own buttons/.test(roles.body), false, 'the roles note still promises a sign-off control that no page has');
  assert.match(roles.body, /Approve and sign off, Delete and Import are recorded on a role for the API, and no page offers them yet/, 'the roles note does not say sign-off has no page');
});
test('UXR8-M4 the Give-someone-a-role dropdown names roles in words, not ids', async () => {
  const w = uxWorld();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  const opts = [...page.body.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => ({ value: m[1], label: m[2] }));
  const roles = opts.filter((o) => /^(super_admin|org_admin|finance_manager|accountant|reviewer|auditor|viewer)$/.test(o.value));
  assert.ok(roles.length > 0, 'the page offers no role to give');
  for (const o of roles) assert.notEqual(o.label, o.value, 'the dropdown shows the internal id ' + o.value + ' instead of a role name');
});

test('UXR8-M6 a second invitation for the same person says so, and cheap layout LOWs hold', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const first = await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'sam', roleId: 'accountant', scopeId: '' } });
  assert.equal(first.status, 201);
  const second = await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'sam', roleId: 'accountant', scopeId: '' } });
  assert.equal(second.status, 400);
  assert.match(second.body, /already has an invitation waiting/, 'a duplicate invitation is blamed on an incomplete form');
  assert.equal(/not filled in completely/.test(second.body), false, 'the page still blames the form');
  // L6: under 480px the rows stack, so the sideways-scroll hint is hidden there. L4: long unbroken text wraps.
  assert.match(second.body, /@media \(max-width:480px\)\{\.tablehint\{display:none\}\}/, 'the scroll hint is still shown where rows stack');
  // UX-9 changed this from `anywhere` to `break-word`: an unbroken string that would overflow the cell is still broken (break-word
  // does that), while an ordinary word is no longer split mid-letter at desktop width.
  assert.match(second.body, /td,th\{overflow-wrap:break-word\}/, 'a long unbroken reason can still widen the page');
});

test('UXR8-L5 giving a role and creating a role both say so, and the main action reads as a button', async () => {
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const given = await w.ui2.handle({ method: 'POST', path: '/admin/grants', cookieHeader: w.cookie(w.owner), body: { csrf, userKey: w.viewer.userKey, roleId: 'accountant', scopeId: '' } });
  assert.equal(given.status, 303);
  const after = await w.ui2.handle({ method: 'GET', path: String(given.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /Role given: Accountant/, 'nothing says the role was given');
  const made = await w.ui2.handle({ method: 'POST', path: '/admin/roles', cookieHeader: w.cookie(w.owner), body: { csrf, id: 'clerk', name: 'Junior clerk', rank: '5', actions_view: '1' } });
  assert.equal(made.status, 303);
  const roles = await w.ui2.handle({ method: 'GET', path: String(made.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(roles.body, /Role created: Junior clerk/, 'nothing says the role was created');
  const people = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(people.body, /<a class="act" href="\/admin\/users\/new">Add a person<\/a>/, 'the main action is still a bare link');
});

test('UXR8-L2/L3/L8 the start sentence is one link, the client code has one label, and the team form has a heading', async () => {
  const w = uxWorld();
  const home = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(/<a href="\/admin\/clients">Add your first client<\/a> to run a check/.test(home.body), false, 'the link is still a sentence fragment');
  const clients = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.owner) });
  const dup = await w.ui.handle({ method: 'POST', path: '/admin/clients', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner), id: 'c1', name: 'Again' } });
  assert.match(clients.body, /Client code \(letters, digits, - or _\)/, 'the form does not call the field a client code');
  assert.match(dup.body, /Client code \(letters, digits, - or _\)/, 'the page after a refusal calls the same field something else');
  const teams = await w.ui.handle({ method: 'GET', path: '/admin/teams', cookieHeader: w.cookie(w.owner) });
  assert.match(teams.body, /<h2>Create a team<\/h2>/, 'the create-team form has no heading');
});

test('R8-L1 a sign-in next value with a line break is ignored, not answered 500', async () => {
  // Round 8 security L1: `next=/admin%0D%0AX-Evil: 1` minted a session and audited the sign-in, then answered 500 because Node
  // refuses a header with a line break. Nothing was injected, but the person got a server fault instead of the product.
  const w = world();
  w.credentials.set(w.owner.userKey, 'a-very-long-password');
  const get = await w.ui.handle({ method: 'GET', path: '/login', cookieHeader: '' });
  const csrfCookie = String(get.headers['Set-Cookie']).split(';')[0];
  const token = /name="csrf" value="([^"]+)"/.exec(get.body)?.[1];
  const r = await w.ui.handle({ method: 'POST', path: '/login', cookieHeader: csrfCookie, body: { displayId: 'owner', password: 'a-very-long-password', csrf: token, next: '/admin\r\nX-Evil: 1' } });
  assert.notEqual(r.status, 500, 'a line break in next still answers 500');
  assert.equal(r.status, 303);
  assert.equal(r.headers.Location, '/admin', 'the line break was carried into the redirect');
});

test('UXR8-M2 the audit log says what each entry was about', async () => {
  // Round 8 UX M2: the log said "Invitation created / owner / Done" and nothing about which person or client, so two identical rows
  // could not be told apart and "who invited whom" could not be answered from the page.
  const w = uxWorld();
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  await w.ui2.handle({ method: 'POST', path: '/admin/invites', cookieHeader: w.cookie(w.owner), body: { csrf, displayId: 'sara', roleId: 'accountant', scopeId: 'c1' } });
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /<th scope="col"[^>]*>What it was about<\/th>/, 'the log has no column saying what an entry was about');
  assert.match(page.body, /invitation for sara/, 'the invitation row does not name the person it was for');
});

test('UXR8-M5 a finding row leads with the sentence the check wrote, not the machine id', async () => {
  const w = uxWorld();
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.equal(/<td>D1:/.test(page.body), false, 'the row still leads with the machine id');
  assert.match(page.body, /per unit went from/, 'the finding sentence is not shown');
  // And a rule code is named in words rather than shown as D1.
  const w2 = uxWorld({ findings: [{ id: 'D1:SYN-SKU-2:FBAPerUnitFulfillmentFee:EUR:Amazon.es:2026-10-01', rule: 'D1', title: 'SYN-SKU-2: one fee type per unit went from 3.95 to 8.00 on 2026-10-01', claimState: 'needs-review', currency: 'EUR', money: '12.40' }] });
  const page2 = await w2.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w2.cookie(w2.owner) });
  assert.equal(page2.status, 200);
  assert.match(page2.body, /Per-unit fee stepped up/, 'the rule code D1 is not named in words');
  assert.equal(/<td>D1:SYN-SKU-2/.test(page2.body), false, 'the row still leads with the D1 machine id');
});

test('UXR8-H1 a report file can be added for a client, is read locally, and the page says so', async () => {
  // Round 8 UX H1: a client could never get a real check from the product, so findings and the decision form were unreachable. The
  // report file is read on this machine and written to this client's record; nothing is sent anywhere.
  let written = null;
  const w = uxWorld({ importReport: (orgId, clientId, report) => { written = { orgId, clientId, report }; return true; } });
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /enctype="multipart\/form-data"/, 'the page has no file form');
  assert.match(page.body, /nothing is sent anywhere/, 'the page does not say the file stays here');
  const token = /name="csrf" value="([^"]+)"/.exec(page.body)?.[1];
  assert.ok(token, 'the form has no csrf token');
  const file = { name: 'report', filename: 'report.json', text: JSON.stringify({ periodId: '2026-10', runId: 'r9', ruleVersion: 'rp-1', report: { findings: [{ id: 'F1', rule: 'D1', title: 'one fee type per unit went from 3.95 to 8.00', claimState: 'claimable', currency: 'USD', money: '12.40' }] } }) };
  const r = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/import', cookieHeader: w.cookie(w.owner), body: { csrf: token }, upload: file });
  assert.equal(r.status, 303, 'the import answered ' + r.status);
  assert.ok(written && written.clientId === 'c1', 'nothing was written');
  assert.equal(written.report.report.findings.length, 1);
  assert.ok(w.audit.list().some((e) => e.event === 'report_imported'), 'the import is not in the record');
  const after = await w.ui2.handle({ method: 'GET', path: String(r.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /Report added: 1 finding/, 'the page does not say the report was added');
  // A file that is not a report is refused with a plain sentence, and nothing is written.
  const bad = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/import', cookieHeader: w.cookie(w.owner), body: { csrf: token }, upload: { name: 'report', filename: 'x.txt', text: 'not json' } });
  assert.equal(bad.status, 400);
  assert.match(bad.body, /not readable as JSON/);
});

test('UXR8-H1b the demo result is a list of findings, not a count that disappears on reload', async () => {
  // The demo runs the engine on the server's own synthetic file. A count alone proved nothing a person could look at, and it was lost
  // on the next page load. The list is capped and says how many of the total it shows.
  const { runSyntheticCheck } = await import('../../src/server/demo-run.js');
  const out = runSyntheticCheck();
  assert.ok(Array.isArray(out.findingsList), 'the demo result carries no findings list');
  assert.ok(out.findingsList.length > 0, 'the synthetic run found nothing to list');
  assert.ok(out.findingsList.every((f) => typeof f.title === 'string' && typeof f.rule === 'string'), 'a listed finding has no sentence or no rule');
  assert.ok(out.findingsShown <= out.findings);
  // The demo result only shows on the page for a client with no check on record, so this world's data lookup answers nothing for c1.
  const w = uxWorld();
  const noCheck = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, importReport: null, decisions: () => null, key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const csrf = noCheck.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const page = await noCheck.handle({ method: 'POST', path: '/admin/clients/c1/demo-run', cookieHeader: w.cookie(w.owner), body: { csrf } });
  assert.equal(page.status, 303);
  assert.match(String(page.headers.Location), /demo=ok/, 'the demo run was refused');
  const shown = await noCheck.handle({ method: 'GET', path: String(page.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(shown.body, /What the demo found/, 'the demo result is still only a count');
  assert.match(shown.body, /Rule D1/, 'the listed findings do not name the rule');
  assert.match(shown.body, /Needs your review|Estimate only/, 'a finding state is shown as a raw code');
  assert.doesNotMatch(shown.body, /needs_review|estimate_only/, 'a finding state is shown as a raw code');
});

test('UXR8-L1 the header is one row: the nav wraps as a row and no link box carries a blank line under it', async () => {
  // Round 8 UX L1: at 390px the nav broke after "Clients" with a blank line before "Audit log", and on desktop each nav link box was
  // 68px tall with empty space under the nav. The header is a flex row now and the links wrap inside one.
  const w = uxWorld();
  const page = await w.ui2.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /header\{[^}]*display:flex[^}]*\}/, 'the header is not a flex row');
  assert.match(page.body, /nav\{[^}]*display:flex[^}]*\}/, 'the nav is not a wrapping row');
  assert.doesNotMatch(page.body, /nav a\{[^}]*padding:12px 4px/, 'a nav link still carries the oversized box');
  assert.doesNotMatch(page.body, /@media \(max-width:700px\)\{header\{padding:0\}/, 'the phone header still drops its own padding');
});

test('UXR8-L7 the first People table has a heading, and no heading repeats the table caption', async () => {
  // Round 8 UX L7: the first table on People had no heading at all, so a reader met a bare grid above "Waiting to join".
  const w = uxWorld();
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/users', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /<h2>Everyone in this organization<\/h2>/, 'the first People table still has no heading');
  // A caption stays for a screen reader; it must not be a second visible copy of the heading above the same table.
  assert.match(page.body, /caption\{[^}]*clip-path:inset\(50%\)/, 'the caption is visible as well as the heading');
});

test('UXR8-L10 the audit intro does not claim the numbers have no gaps, and says why they can', async () => {
  // Round 8 UX L10: the intro read as an apology a non-technical reader could not follow, and the round 6 wording claimed "with no
  // gaps" while one shared log numbers every organization's entries, so a per-organization view does have gaps.
  const w = uxWorld();
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/audit', cookieHeader: w.cookie(w.owner) });
  assert.doesNotMatch(page.body, /with no gaps/, 'the page still says the numbers have no gaps, which is false');
  assert.match(page.body, /you see only your own entries/, 'the intro does not say why the numbers skip');
  assert.match(page.body, /move to an archive file beside it/, 'the intro does not say where old entries go');
  assert.match(page.body, /Nothing is taken out of the log by hand/, 'the intro does not answer "were rows deleted?"');
});

// Platform stage 1: the office overview on the organization page.
test('OV-UI-1 the organization page shows each visible client with its open work and ready money, and a client with no check says so', async () => {
  const report = { findings: [{ id: 'f1', claimState: 'claimable', money: '12.50', currency: 'USD', rule: 'x' }, { id: 'f2', claimState: 'needs_review', rule: 'x' }], totals: { byCurrency: { USD: { claimable: { money: '12.50', minor: 1250, count: 1 } } } } };
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report } : null));
  addClient(w.org, { id: 'c2', name: 'Beta' });
  const owner = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(owner.status, 200);
  assert.match(owner.body, /Your clients at a glance/);
  assert.match(owner.body, /Alpha/); assert.match(owner.body, /Beta/);
  assert.match(owner.body, /12\.50 USD/);
  assert.match(owner.body, /No check yet/);
  assert.match(owner.body, /2 findings|2<\/td>/);
});

test('OV-UI-2 a person scoped to one client sees only that client in the overview', async () => {
  const w = world(() => null);
  addClient(w.org, { id: 'c2', name: 'SecretBeta' });
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients', cookieHeader: w.cookie(w.viewer) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Your clients at a glance/);
  assert.match(page.body, /Alpha/);
  assert.doesNotMatch(page.body, /SecretBeta/);
});

test('OV-UI-3 the overview never prints a rounded or zero figure for a total that cannot be held exactly', async () => {
  const report = { findings: [{ id: 'f1', claimState: 'claimable', rule: 'x' }], totals: { byCurrency: { USD: { claimable: { money: null, minor: null, count: 1, unsafe: true } } } } };
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', report } : null));
  const page = await w.ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(page.body, /0\.00 USD|0 USD/);
});

// ---- The check run on the client page: the seller's own files go in, the record and its evidence pack come out ----

// A world where the client page reads whatever the last run stored, so the page after a run is the record after a run.
const runWorld = (opts = {}) => {
  let kept = null;
  const dataIn = (clientId) => (clientId === 'c1' ? kept : null);
  const w = world(dataIn);
  const data = (orgId, clientId) => dataIn(clientId);
  const ui = createAdminUi({
    authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data,
    importReport: (orgId, clientId, report) => { kept = report; return true; },
    checkRun: opts.checkRun ?? null, evidence: opts.evidence ?? null,
    decisions: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin', now: opts.now ?? (() => Date.now()),
  });
  return { ...w, ui2: ui, kept: () => kept };
};

// A pack store in memory: the same three facts the disk store keeps (organization, client, run id) decide what a request may read.
const memPack = () => {
  const packs = new Map();
  return {
    packs,
    put(orgId, clientId, runId, bytes) { packs.set(runId, { orgId, clientId, bytes }); return { fileName: runId + '.zip', bytes: bytes.length }; },
    get(orgId, clientId, runId) { const e = packs.get(runId); return e && e.orgId === orgId && e.clientId === clientId ? e.bytes : null; },
  };
};

const SYNTH = { seed: 7, days: 56, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }] };
const SELLER_NAME = 'Store-Name-That-Must-Not-Be-Written';
const synthUploads = () => {
  const g = generate(SYNTH);
  const enc = new TextEncoder();
  const uploads = g.files.map((t) => ({ name: 'settlement', filename: SELLER_NAME + '.csv', bytes: enc.encode(t) }));
  uploads.push({ name: 'preview', filename: SELLER_NAME + '-preview.csv', bytes: enc.encode(g.feePreview) });
  return uploads;
};
const csrfOf = (w) => w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));

test('BD-1 a run body cannot date a run: a supplied generatedAt is ignored and the server clock stamps it', async () => {
  // The product's rule is that a confirmation's time is the run's own stamp, and that stamp is made at this one boundary from the server clock.
  // A body that carries its own generatedAt must change nothing. Without this, a request could backdate a confirmation.
  const FIXED = Date.parse('2026-12-05T12:00:00.000Z');
  const w = runWorld({ checkRun: runCheck, evidence: memPack(), now: () => FIXED });
  const r = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.owner),
    body: { csrf: csrfOf(w), generatedAt: '2001-01-01T00:00:00.000Z', at: '2001-01-01T00:00:00.000Z' }, uploads: synthUploads() });
  assert.equal(r.status, 303, 'the check answered ' + r.status + ': ' + String(r.body).slice(0, 200));
  const kept = w.kept();
  assert.ok(kept, 'nothing was written to the client record');
  assert.equal(kept.report.generatedAt, '2026-12-05T12:00:00.000Z', 'the run took its time from the request body: ' + kept.report.generatedAt);
  assert.equal(JSON.stringify(kept).includes('2001-01-01'), false, 'the supplied time reached the stored record');
});

test('CR-UI-1 the client page offers the check itself: settlement files and an optional Fee Preview, read here', async () => {
  const w = runWorld({ checkRun: runCheck, evidence: memPack() });
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /action="\/admin\/clients\/c1\/check"/, 'the page has no check form');
  assert.match(page.body, /name="settlement"[^>]*multiple/, 'the settlement file box does not take a set of files');
  assert.match(page.body, /name="preview"/, 'there is no Fee Preview box');
  assert.match(page.body, /nothing is sent anywhere/, 'the page does not say the files stay on this computer');
  // A role that cannot record decisions is not offered a check it would be refused.
  const viewerPage = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.viewer) });
  assert.equal(viewerPage.body.includes('/check"'), false, 'a viewer is offered the check form');
});

test('CR-UI-2 a posted check stores the report and its pack, the page shows both, and the seller file name is nowhere', async () => {
  const store = memPack();
  const w = runWorld({ checkRun: runCheck, evidence: store });
  const r = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.owner), body: { csrf: csrfOf(w) }, uploads: synthUploads() });
  assert.equal(r.status, 303, 'the check answered ' + r.status + ': ' + String(r.body).slice(0, 200));
  const kept = w.kept();
  assert.ok(kept, 'nothing was written to the client record');
  assert.ok(Array.isArray(kept.report.findings) && kept.report.findings.length > 0, 'the stored report has no findings');
  assert.match(kept.runId, /^run-[a-f0-9]{16}$/, 'the stored run id is not the shape the evidence route accepts: ' + kept.runId);
  assert.match(String(kept.evidence?.sha256), /^[a-f0-9]{64}$/, 'the stored pack has no hash');
  assert.equal(JSON.stringify(kept).includes(SELLER_NAME), false, 'the seller file name is in the client record');
  assert.equal(store.packs.size, 1, 'the evidence pack was not stored');

  const after = await w.ui2.handle({ method: 'GET', path: String(r.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.equal(after.status, 200);
  assert.match(after.body, /Check finished: \d+ findings? from \d+ files?/, 'the page does not confirm the check');
  assert.match(after.body, /per unit went from/, 'the findings the check wrote are not on the page');
  assert.match(after.body, /Download the evidence pack/, 'the page offers no evidence pack');
  assert.match(after.body, /SHA-256/, 'the page does not name the pack hash');
  assert.equal(after.body.includes(SELLER_NAME), false, 'the page shows the seller file name');

  const pack = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1/evidence/' + kept.runId, cookieHeader: w.cookie(w.owner) });
  assert.equal(pack.status, 200, 'the pack did not download: ' + pack.status);
  assert.match(String(pack.headers['Content-Type']), /application\/zip/, 'the pack is not served as a zip');
  assert.equal(Buffer.from(pack.body).length, kept.evidence.bytes, 'the downloaded pack is not the stored one');

  const entry = w.audit.list().find((e) => e.event === 'report_checked');
  assert.ok(entry, 'the check is not in the record');
  assert.equal(JSON.stringify(entry).includes(SELLER_NAME), false, 'the audit entry carries the seller file name');
  assert.equal(entry.detail.findings, kept.report.findings.length, 'the record and the stored report disagree on the finding count');
  assert.equal(entry.detail.evidenceSha256, kept.evidence.sha256, 'the record does not name the pack it stored');
});

test('CR-UI-3 a run that refuses stores nothing, says why, and leaves the earlier record alone', async () => {
  let keptCalls = 0;
  const refusing = async () => ({ ok: false, code: 'TOO_LARGE', message: 'That file is over the size one run can hold. Nothing was checked.', status: 400 });
  const w = runWorld({ checkRun: refusing, evidence: memPack() });
  const before = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(before.status, 200);
  const r = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.owner), body: { csrf: csrfOf(w) }, uploads: synthUploads() });
  assert.equal(r.status, 400);
  assert.match(r.body, /over the size one run can hold/, 'the page does not repeat the refusal sentence');
  assert.match(r.body, /Nothing was stored and nothing was changed/, 'the page does not say nothing changed');
  assert.equal(w.kept(), null, 'a refused run wrote a client record');
  assert.equal(w.audit.list().some((e) => e.event === 'report_check_refused'), true, 'the refusal is not in the record');
  assert.equal(w.audit.list().some((e) => e.event === 'report_checked'), false, 'a refused run is recorded as a check');
  assert.equal(keptCalls, 0);
});

test('CR-UI-4 a person who cannot record decisions is refused, and a post without the form token changes nothing', async () => {
  const store = memPack();
  const w = runWorld({ checkRun: runCheck, evidence: store });
  const asViewer = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.viewer), body: { csrf: 'whatever' }, uploads: synthUploads() });
  assert.equal(asViewer.status, 403, 'a viewer was not refused');
  assert.equal(w.kept(), null);
  assert.equal(store.packs.size, 0, 'a refused post stored a pack');
  const noToken = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.owner), body: {}, uploads: synthUploads() });
  assert.equal(noToken.status, 403, 'a post with no form token was not refused');
  assert.equal(w.kept(), null, 'a post with no form token wrote the record');
  // A post with no file is refused in words rather than reading as a finished run.
  const noFile = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/check', cookieHeader: w.cookie(w.owner), body: { csrf: csrfOf(w) }, uploads: [] });
  assert.equal(noFile.status, 400);
  assert.match(noFile.body, /No settlement file was chosen/);
});

test('CR-UI-5 the pack route answers only for a run this client actually holds', async () => {
  const store = memPack();
  const w = runWorld({ checkRun: runCheck, evidence: store });
  const unknown = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1/evidence/run-0123456789abcdef', cookieHeader: w.cookie(w.owner) });
  assert.equal(unknown.status, 404, 'an unknown run id answered ' + unknown.status);
  const malformed = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1/evidence/../../etc/passwd', cookieHeader: w.cookie(w.owner) });
  assert.equal(malformed.status, 404, 'a path that is not a run id answered ' + malformed.status);
  // A pack stored for one client is not served under another client's address: the route asks the same permission question as the
  // client page, and the store itself only answers for the pair it wrote.
  store.put('o1', 'c1', 'run-0123456789abcdef', new Uint8Array([1, 2, 3]));
  assert.equal(store.get('o1', 'c2', 'run-0123456789abcdef'), null, 'the pack store answers for a client it did not write');
  const other = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c2/evidence/run-0123456789abcdef', cookieHeader: w.cookie(w.owner) });
  assert.notEqual(other.status, 200, 'a pack was served under a client it does not belong to');
});

test('CR-HTTP-1 a check run over a real request: the file bytes arrive through the HTTP layer and the pack comes back as a zip', async () => {
  // The unit tests above call the page handler directly, which never exercises the HTTP layer's own reading of the body: the bigger
  // limit for this one route, the byte-level multipart parse, and the `uploads` the handler receives. This one goes over a socket.
  const { startServer } = await import('../../src/server/http.js');
  const store = memPack();
  const w = runWorld({ checkRun: runCheck, evidence: store });
  const { server, url } = await startServer({ webRoot: new URL('../../web/', import.meta.url).pathname, port: 0, authz: w.authz, adminUi: w.ui2 });
  try {
    const boundary = 'CR-BOUNDARY';
    // Long enough that the body is well over the small admin form cap: this is the route that must read past it.
    const g = generate({ seed: 7, days: 150, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 75, newFee: 800 }] });
    const enc = new TextEncoder();
    const parts = [Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="csrf"\r\n\r\n' + csrfOf(w) + '\r\n')];
    for (const [i, t] of g.files.entries()) {
      parts.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="settlement"; filename="' + SELLER_NAME + '-' + (i + 1) + '.csv"\r\nContent-Type: text/csv\r\n\r\n'));
      parts.push(Buffer.from(enc.encode(t)));
      parts.push(Buffer.from('\r\n'));
    }
    parts.push(Buffer.from('--' + boundary + '--\r\n'));
    const body = Buffer.concat(parts);
    assert.ok(body.length > 400_000, 'the fixture body is only ' + body.length + ' bytes, so it proves nothing about the bigger limit');
    const res = await fetch(url + '/admin/clients/c1/check', {
      method: 'POST', redirect: 'manual', body,
      headers: { Cookie: w.cookie(w.owner), 'Content-Type': 'multipart/form-data; boundary=' + boundary, Origin: 'null' },
    });
    assert.equal(res.status, 303, 'the check answered ' + res.status + ' over a real request');
    const kept = w.kept();
    assert.ok(kept && kept.report.findings.length > 0, 'the run over a real request stored no findings');
    assert.equal(store.packs.size, 1, 'the pack was not stored');
    const pack = await fetch(url + '/admin/clients/c1/evidence/' + kept.runId, { headers: { Cookie: w.cookie(w.owner) } });
    assert.equal(pack.status, 200, 'the pack did not download: ' + pack.status);
    const bytes = new Uint8Array(await pack.arrayBuffer());
    assert.equal(bytes.length, kept.evidence.bytes, 'the pack downloaded over HTTP is not the stored one');
    assert.deepEqual([...bytes.slice(0, 2)], [0x50, 0x4b], 'the pack is not a zip (no PK signature)');
    assert.equal(JSON.stringify(kept).includes(SELLER_NAME), false, 'the seller file name reached the record through the HTTP layer');
  } finally { server.close(); }
});

test('TOT-1 the client page shows the money the check found, per currency, and never a number for a total it cannot hold', async () => {
  // The client's own page had no totals at all: the findings table gave amounts row by row and nothing said what the check found in
  // money. Each currency is counted on its own, and a bucket that cannot be held exactly stays unavailable rather than being rounded.
  const report = { findings: [{ id: 'F1', rule: 'D1', title: 'one fee type per unit went from 3.95 to 8.00', claimState: 'needs_review', currency: 'USD', money: '12.34' }],
    totals: { byCurrency: {
      USD: { claimable: { money: '12.34', minor: 1234, count: 1 }, needsReview: { money: '5.00', minor: 500, count: 1 }, estimate: { money: '5.00', minor: 500, count: 1 } },
      EUR: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { money: null, minor: null, count: 2, unsafe: true }, estimate: { money: null, minor: null, count: 2, unsafe: true } },
      GBP: { claimable: { money: '0.00', minor: 0, count: 0 }, needsReview: { money: '0.00', minor: 0, count: 0 }, estimate: { money: '0.00', minor: 0, count: 0 } },
    } } };
  const w = world((id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report } : null));
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /The money this check found/, 'the page has no totals block');
  assert.match(page.body, /12\.34 USD/, 'the ready-to-claim figure is not shown');
  assert.match(page.body, /5\.00 USD/, 'the needs-review and estimate figures are not shown');
  assert.match(page.body, /Estimate only/, 'an estimate is not named as an estimate');
  assert.match(page.body, /Total unavailable/, 'a total that cannot be held exactly was not marked unavailable');
  assert.doesNotMatch(page.body, /0\.00 EUR/, 'a total that cannot be held exactly was printed as zero');
  // A bucket with nothing in it says so instead of printing a zero that reads like a figure.
  assert.match(page.body, /None/, 'an empty bucket does not say it is empty');
  assert.doesNotMatch(page.body, /0\.00 GBP/, 'an empty bucket was printed as a zero figure');
});

// ---- Sign-off on the page: the store and the API had it, no page offered it ----
const signWorld = (report) => {
  const dataIn = (clientId) => (clientId === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report } : null);
  const w = world(dataIn);
  // Two people, because the store refuses self-approval: one prepares the period, the other signs it off.
  grantRole(w.org, w.acc.userKey, 'reviewer', { level: 'client', id: 'c1' });
  const data = (orgId, clientId) => dataIn(clientId);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data,
    decisions: (orgId, id) => w.service.read().decisions?.[id] ?? [],
    signoffs: (orgId, id) => w.service.read().signoffs?.[id] ?? [],
    key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  return { ...w, ui2: ui };
};

test('SIGN-1 a period goes from not ready, to ready for review, to signed off, on the page', async () => {
  // Nothing to decide in this report, so nothing stands in the way: the state machine is what is being exercised here.
  const w = signWorld({ findings: [] });
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const first = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(first.status, 200);
  assert.match(first.body, /Sign-off/, 'the page has no sign-off section');
  assert.match(first.body, /Ready to send for review/, 'a fresh period with nothing in the way does not say where it stands');
  assert.match(first.body, /action="\/admin\/clients\/c1\/signoff"/, 'the page offers no way to move the period on');
  assert.match(first.body, /Send for review/, 'the first step is not offered');
  const prepared = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { csrf, action: 'request_review' } });
  assert.equal(prepared.status, 303, 'the review request was not recorded: ' + prepared.status + ' ' + (/role="alert">([^<]*)/.exec(prepared.body)?.[1] ?? ''));
  const afterReview = await w.ui2.handle({ method: 'GET', path: String(prepared.headers.Location), cookieHeader: w.cookie(w.owner) });
  assert.match(afterReview.body, /Ready for review/, 'the page does not show the period as ready for review');
  assert.match(afterReview.body, /Sign-off recorded: request review/, 'no confirmation after the review request');
  assert.match(afterReview.body, /value="sign_off"/, 'the sign-off step is not offered once the period is ready');
  // A different person signs it off: the store refuses an approval by the person who prepared the record.
  const csrfAcc = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.acc).split('=')[1]));
  const signed = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.acc), body: { csrf: csrfAcc, action: 'sign_off' } });
  assert.equal(signed.status, 303, 'the sign-off was not recorded: ' + signed.status + ' ' + (/role="alert">([^<]*)/.exec(signed.body)?.[1] ?? ''));
  const afterSign = await w.ui2.handle({ method: 'GET', path: String(signed.headers.Location), cookieHeader: w.cookie(w.acc) });
  assert.match(afterSign.body, /Signed off\./, 'the page does not show the period as signed off');
  assert.ok(w.audit.list().filter((e) => e.event === 'signoff_recorded').length >= 2, 'the sign-off is not in the record');
  // And the person who prepared it cannot approve it: that refusal comes from the store, and the page shows it.
  const selfSign = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { csrf, action: 'sign_off' } });
  assert.notEqual(selfSign.status, 303, 'the person who prepared the period was allowed to sign it off');
});

test('SIGN-2 what stands in the way is shown in the record\'s own words, and a blocked request is refused with that sentence', async () => {
  const w = signWorld({ findings: [{ id: 'F1', rule: 'D1', title: 'one fee type per unit went from 3.95 to 8.00', claimState: 'claimable', currency: 'USD', money: '12.34' }] });
  const csrf = w.ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const page = await w.ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.match(page.body, /What stands in the way/, 'the page does not say what blocks the sign-off');
  assert.match(page.body, /Every claimable or needs-review item has a decision/, 'the blocking checklist item is not shown');
  const refused = await w.ui2.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { csrf, action: 'request_review' } });
  assert.equal(refused.status, 400, 'a request for review with an open item was accepted: ' + refused.status);
  assert.match(refused.body, /Nothing was recorded/, 'the refusal does not say nothing changed');
  assert.equal((w.service.read().signoffs?.c1 ?? []).length, 0, 'a refused request wrote a sign-off');
});

test('MW-UI-1 my work lists what is waiting in the clients I can see, and nothing from a client I cannot', async () => {
  const findings = [{ id: 'F1', sku: 'S1', rule: 'D1', title: 'one fee type per unit went from 3.95 to 8.00', claimState: 'claimable', currency: 'USD', money: '12.34' }];
  const dataIn = (id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings } } : null);
  const w = world(dataIn);
  addClient(w.org, { id: 'c2', name: 'Beta' }); // the owner is organization-scoped, so both clients are theirs to see
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => dataIn(id), decisions: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin/work', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /1 finding is waiting for a decision/, 'the page does not say how much is waiting');
  assert.match(page.body, /Alpha/, 'a client with a waiting finding is not listed');
  assert.match(page.body, /USD 12\.34/, 'the amount is not shown as the check recorded it');
  assert.match(page.body, /has no check yet/, 'a client with no check is not called out');
  assert.match(page.body, /href="\/admin\/work"/, 'the page is not in the navigation');
  assert.match(page.body, /never added together/, 'the page does not say the amounts are not summed');
  // A person scoped to one client sees that client and not the other.
  const scoped = await ui.handle({ method: 'GET', path: '/admin/work', cookieHeader: w.cookie(w.viewer) });
  assert.equal(scoped.status, 200);
  assert.match(scoped.body, /Alpha/);
  assert.equal(scoped.body.includes('Beta'), false, 'a client this person cannot see is listed in their work list');
});

test('MW-UI-2 my work says which clients cannot be signed off yet, and why, in the record\'s own words', async () => {
  // The decisions are built with makeDecision so they carry a fingerprint: a hand-written event reads as stale and would make the
  // page look blocked for the wrong reason.
  const decide = (findings, action, extra = {}) => makeDecision({ decisions: [], clientId: 'c1', run: { runId: 'r1', ruleVersion: 'rv', report: { findings } }, input: { findingKey: findingKey(findings[0]), action, reason: 'checked', by: 'u1' }, at: '2026-12-01T10:00:00.000Z' });
  const held = [{ id: 'F1', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '12.34', claimHold: [{ code: 'HELD_X', text: 'the claim needs the fee preview' }] }];
  const heldData = (id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: held } } : null);
  const heldDecisions = () => [decide(held, 'accept')];
  const w = world(heldData);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => heldData(id), decisions: () => heldDecisions(), signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin/work', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Sign-off/, 'the page has no sign-off column');
  // Accepting an item that carries a claim hold does not clear the hold: the record still refuses to send it for review, and the page
  // must say so in the checklist's own words rather than staying silent because every finding already has a decision.
  assert.match(page.body, /Every item with a claim hold is deferred, dismissed or filed outside\./, 'the blocker is not shown in the record\'s own words');
  assert.match(page.body, /cannot be signed off/, 'the page does not say a client cannot be signed off yet');
  assert.match(page.body, /Clear what stands in the way/, 'the page does not say what to do about it');
  // A client whose only finding is decided and carries no claim hold has nothing in the way, and the page says what to do next.
  const clean = [{ id: 'F2', sku: 'S2', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '9.00' }];
  const cleanData = (id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: clean } } : null);
  const ok = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => cleanData(id), decisions: () => [decide(clean, 'accept')], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const okPage = await ok.handle({ method: 'GET', path: '/admin/work', cookieHeader: w.cookie(w.owner) });
  assert.equal(okPage.status, 200);
  assert.match(okPage.body, /Send it for review\./, 'a client with nothing in the way is not told what to do next');
  assert.equal(okPage.body.includes('cannot be signed off'), false, 'a client with nothing in the way is reported as blocked');
  assert.equal(okPage.body.includes('Every item with a claim hold'), false, 'a blocker is shown for a record that has none');
});

test('PL-UI-1 where the time goes reads the Process Lens from the record, and says what the record cannot answer', async () => {
  const f1 = { id: 'F1', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '12.34' };
  const dataIn = (id) => (id === 'c1' ? { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: [f1] } } : null);
  const accept = [{ findingKey: findingKey(f1), action: 'accept', at: '2026-10-01T09:00:00.000Z', by: 'Nadia Saleh', reason: 'checked the lines' }];
  const w = world(dataIn);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => dataIn(id), decisions: () => accept, key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin', now: () => Date.parse('2026-12-05T06:00:00.000Z') });
  const page = await ui.handle({ method: 'GET', path: '/admin/process', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Where the time goes/);
  assert.match(page.body, /Decided/, 'the Decided stage is missing');
  assert.match(page.body, /1 case<\/strong> in the 1 client you can see/, 'the page does not count the cases it read');
  assert.match(page.body, /No average wait is shown/, 'the page shows an average it cannot support');
  assert.match(page.body, /asked the client/, 'the page does not say that the record has no ask, so no wait can be measured');
  assert.match(page.body, /href="\/admin\/process"/, 'the page is not in the navigation');
  // A deferral is in the record and is not a step of a case: the page counts it and says why.
  const defer = [{ findingKey: findingKey(f1), action: 'defer', at: '2026-10-02T09:00:00.000Z', by: 'Nadia Saleh', reason: 'waiting for the seller' }];
  const ui2 = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => dataIn(id), decisions: () => defer, key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin', now: () => Date.parse('2026-12-05T06:00:00.000Z') });
  const page2 = await ui2.handle({ method: 'GET', path: '/admin/process', cookieHeader: w.cookie(w.owner) });
  assert.equal(page2.status, 200);
  assert.match(page2.body, /deferrals/, 'a deferral in the record is not reported');
  assert.match(page2.body, /does not say who is being waited on/, 'the page does not say why a deferral is not a step');
});

// A guard, not a proof of new behaviour: the process page counts only the cases in the clients the person can see. It is here so a
// later change to that page cannot start counting another client's cases, which is the one privacy question this page raises.
test('PL-UI-2 where the time goes counts only the clients the person can see', async () => {
  const f1 = { id: 'F1', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '12.34' };
  const dataIn = (id) => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: [f1] } });
  const decided = [{ findingKey: findingKey(f1), action: 'accept', at: '2026-10-01T09:00:00.000Z', by: 'Nadia Saleh', reason: 'checked' }];
  const w = world(dataIn);
  addClient(w.org, { id: 'c2', name: 'Beta' });
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => dataIn(id), decisions: () => decided, key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin', now: () => Date.parse('2026-12-05T06:00:00.000Z') });
  const owner = await ui.handle({ method: 'GET', path: '/admin/process', cookieHeader: w.cookie(w.owner) });
  assert.equal(owner.status, 200);
  assert.match(owner.body, /2 cases<\/strong> in the 2 clients you can see/, 'the owner does not see both clients');
  const scoped = await ui.handle({ method: 'GET', path: '/admin/process', cookieHeader: w.cookie(w.viewer) });
  assert.equal(scoped.status, 200);
  assert.match(scoped.body, /1 case<\/strong> in the 1 client you can see/, 'a client-scoped person sees another client\'s cases');
});

// SIGN-3 (security review finding 1): the page offers the prepare-side sign-off actions to a role that holds `edit`, so the route
// behind them must accept that role. Before the fix an accountant's "Send for review" answered 404 "not found" and the whole
// prepare-then-review flow could not run.
test('SIGN-3 an accountant can send a period for review through the page, and gets a sentence when an action needs approval', async () => {
  const clean = { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: [] } };
  const w = world(() => clean);
  const send = (who, action) => w.ui.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(who), body: { action, note: '', csrf: w.csrf(who) } });
  const sent = await send(w.acc, 'request_review');
  assert.equal(sent.status, 303, 'the accountant\'s request for review was not accepted: ' + sent.status + ' ' + String(sent.body ?? '').slice(0, 200));
  assert.match(String(sent.headers?.Location ?? ''), /signed=request_review/);
  // Signing off needs the right to approve. The refusal must be a sentence a person can act on, not "not found".
  const refused = await send(w.acc, 'sign_off');
  assert.equal(refused.status, 403, 'a sign-off by a role without approve did not answer 403: ' + refused.status);
  assert.match(refused.body, /cannot approve/i, 'the refusal does not say what is missing');
});

// SIGN-4 (security review finding 2): the evidence pack holds the original source rows behind every finding, and the API export of a
// client's record needs `export`. The evidence route asked only for `view`, so a viewer could download the same rows through the back
// door. It now needs `export`, and the page offers the link only to a role that has it.
test('SIGN-4 the evidence pack needs the export right, and the page only offers it to a role that has it', async () => {
  const clean = { periodId: 'p1', runId: 'run-0123456789abcdef', ruleVersion: 'rv', report: { findings: [] }, evidence: { fileName: 'e.zip', sha256: 'a'.repeat(64), bytes: 3, files: 1 } };
  const w = world(() => clean);
  const store = { get: () => Buffer.from('zip') };
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: (o, id) => clean, decisions: () => [], evidence: store, key: 'test-csrf-key-0123456789' });
  const asViewer = await ui.handle({ method: 'GET', path: '/admin/clients/c1/evidence/run-0123456789abcdef', cookieHeader: w.cookie(w.viewer) });
  assert.equal(asViewer.status, 403, 'a viewer downloaded the evidence pack: ' + asViewer.status);
  const asOwner = await ui.handle({ method: 'GET', path: '/admin/clients/c1/evidence/run-0123456789abcdef', cookieHeader: w.cookie(w.owner) });
  assert.equal(asOwner.status, 200, 'the owner could not download the evidence pack: ' + asOwner.status);
  const viewerPage = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.viewer) });
  assert.equal(String(viewerPage.body).includes('/evidence/run-0123456789abcdef'), false, 'the page offers a viewer a link it will refuse');
});

// CR-HTTP-2 (security review finding 3+8): the check route raised the body limit for anyone who asked, and the body was read before
// the person was authenticated, so an anonymous 1 MB post was buffered in full. Without a session the small admin cap applies.
test('CR-HTTP-2 a check upload with no session is refused at the small body cap, not read in full', async () => {
  const { startServer } = await import('../../src/server/http.js');
  const store = memPack();
  const w = runWorld({ checkRun: runCheck, evidence: store });
  const { server, url } = await startServer({ webRoot: new URL('../../web/', import.meta.url).pathname, port: 0, authz: w.authz, adminUi: w.ui2 });
  try {
    const body = Buffer.alloc(1024 * 1024, 0x61);
    const res = await fetch(url + '/admin/clients/c1/check', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=B' }, body });
    assert.equal(res.status, 413, 'an anonymous 1 MB upload was accepted for reading: ' + res.status);
    await res.arrayBuffer().catch(() => {});
  } finally { server.close(); }
});

// SIGN-6 (UX review LOW 7): a draft with nothing in the way is ready to send, and the page used to say "Not ready for review yet" over an
// empty blocker list. Security finding 6 (a period that changes under a review request) is still open: the page keeps its old wording
// there, and the record's own refusal explains it.
test('SIGN-6 a draft with nothing in the way says it is ready to send', async () => {
  const w = world();
  const kept = { periodId: 'p1', runId: 'r1', ruleVersion: 'rv', report: { findings: [] } };
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => kept, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Ready to send for review/, 'a draft with nothing in the way still says it is not ready');
  assert.equal(page.body.includes('Not ready for review yet'), false, 'a draft with no blocker is called not ready');
});

// SIGN-7 (security finding 6): the store refuses a sign-off when the record changed after the review was requested ("the period
// changed since review was requested"). The page used to say "Ready for review" and offer Sign off over that, so the person walked
// into a refusal. It now says what happened and stops offering that step. The change here is a new run landing on the period, which
// is what a re-check does; a decision or a note moves the same snapshot.
test('SIGN-7 a period that changed after review was requested says so and offers no sign-off', async () => {
  const f1 = { id: 'F1', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '12.34' };
  let rec = { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [] } };
  const w = world(() => rec);
  grantRole(w.org, w.acc.userKey, 'reviewer', { level: 'client', id: 'c1' });
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => rec,
    decisions: () => [], signoffs: (o, id) => w.service.read().signoffs?.[id] ?? [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const csrf = ui.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const prepared = await ui.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { csrf, action: 'request_review' } });
  assert.equal(prepared.status, 303, 'the review request was not recorded: ' + prepared.status + ' ' + (/role="alert">([^<]*)/.exec(prepared.body)?.[1] ?? ''));
  const before = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.match(before.body, /Ready for review/, 'the period does not show as ready for review');
  assert.match(before.body, /value="sign_off"/, 'the sign-off step is not offered before anything changed');
  rec = { periodId: 'p1', runId: 'r2', ruleVersion: 'rv1', report: { findings: [f1] } };
  const after = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.match(after.body, /Changed after review was requested/, 'the page still calls a changed period ready for review');
  assert.equal(after.body.includes('value="sign_off"'), false, 'the page still offers a sign-off the record will refuse');
});

// UX-8 (UX review LOW 8): a client with no check had a blank cell where every other row says something, and a check that counted no
// money dropped the money section entirely, while the rest of the page says "None" for a zero. Both now say so in words.
test('UX-8 a client with no check, and a check with no money, say so instead of going blank', async () => {
  const w = world(() => null);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.ok((page.body.match(/No check yet/g) ?? []).length >= 2, 'the overview leaves a client with no check blank in one column');
  const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [], totals: { byCurrency: {} } } });
  const w2 = world(rec);
  const ui2 = createAdminUi({ authz: w2.authz, sessions: w2.sessions, audit: w2.audit, registry: w2.registry, data: rec, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const client = await ui2.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w2.cookie(w2.owner) });
  assert.equal(client.status, 200);
  assert.match(client.body, /counted no money in any currency/, 'a check with no money in it drops the money section instead of saying none');
});

// UX-3 (UX review MEDIUM 3): a held file was a dead end. The page listed the blocker in the record's words with no next step, and the
// refusal a person got back was the checklist id ("signoff: blocker stands: files_reconcile"). Both now say what to do in words.
test('UX-3 a held file says what to do, and a refusal reads as a sentence instead of an id', async () => {
  const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { reliable: false, findings: [] } });
  const w = world(rec);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: rec,
    decisions: () => [], signoffs: (o, id) => w.service.read().signoffs?.[id] ?? [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const csrf = ui.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1]));
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /A file in this period is held: either its own lines do not equal the total it states/, 'the page does not say why the file stands in the way');
  assert.match(page.body, /upload it again/i, 'the page gives no way out of a held file');
  const refused = await ui.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.owner), body: { csrf, action: 'request_review' } });
  const alert = /role="alert">([^<]*)/.exec(refused.body)?.[1] ?? '';
  assert.match(alert, /not ready yet/i, 'the refusal is not a sentence: ' + alert);
  assert.equal(/files_reconcile/.test(alert), false, 'the refusal shows the checklist id: ' + alert);
});

// UX-6 (UX review MEDIUM 6): the same money could show in two columns of the money table and nothing on the page said so. The report
// already carries the sentence for a needs-review figure that includes a finding held as possible repeated lines; the page now shows
// the same words, per currency.
test('UX-6 the money table says when a finding in it may be counted twice', async () => {
  const f1 = { id: 'F1', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'needs_review', currency: 'USD', money: '12.34', holds: [{ dupLines: true }] };
  const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [f1], totals: { byCurrency: { USD: { claimable: { minor: 0, count: 0 }, needsReview: { minor: 1234, count: 1 }, estimate: { minor: 0, count: 0 } } } } } });
  const w = world(rec);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: rec, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /USD: 1 finding in it may be double counted, unverified\./, 'the money table does not say a figure may be counted twice');
});

// UX-9 (UX review LOW 9): table cells broke ordinary words mid-letter at desktop width because the cell style was overflow-wrap:anywhere.
// This is a guard on the stylesheet, not a proof of the layout: the visual check is the screenshot taken with a real browser.
test('UX-9 the page does not break ordinary words inside a table cell', async () => {
  const src = readFileSync(new URL('../../src/server/admin-ui.js', import.meta.url), 'utf8');
  assert.ok(src.includes('td,th{overflow-wrap:break-word}'), 'table cells still break words anywhere');
  assert.equal(src.includes('td,th{overflow-wrap:anywhere}'), false, 'table cells break ordinary words mid-letter');
  assert.ok(src.includes('a{overflow-wrap:anywhere}'), 'a long link can no longer wrap, which breaks the layout instead');
});

// Re-review finding 4, the permission half: the big cap is decided by this answer, so it has to be the same check the route makes.
test('SEC-4 canRunCheck is true only for a session that may create on a client that exists', async () => {
  const w = world(() => null);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  assert.equal(ui.canRunCheck(w.cookie(w.owner), 'c1'), true, 'the owner cannot run a check on an existing client');
  assert.equal(ui.canRunCheck(w.cookie(w.owner), 'nope'), false, 'a client that does not exist can still reach the big upload cap');
  assert.equal(ui.canRunCheck('', 'c1'), false, 'an anonymous caller can reach the big upload cap');
  assert.equal(ui.canRunCheck(w.cookie(w.viewer), 'c1'), false, 'a viewer can reach the big upload cap');
});

// Re-review finding 4 (INFO 7): the big cap is gated on hasSession, so a revoked session must stop counting as signed in at once.
// This is a guard on behaviour that already held (sessions.verify returns null for a revoked token), not a fix.
test('SEC-4b a revoked session stops being signed in for the upload cap', async () => {
  const w = world(() => null);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const cookie = w.cookie(w.acc); const token = cookie.split('=')[1];
  assert.equal(ui.hasSession(cookie), true, 'a live session is not signed in');
  assert.equal(ui.canRunCheck(cookie, 'c1'), true, 'a live accountant cannot run a check');
  assert.equal(w.sessions.revoke(token), true, 'the session could not be revoked');
  assert.equal(ui.hasSession(cookie), false, 'a revoked session still counts as signed in');
  assert.equal(ui.canRunCheck(cookie, 'c1'), false, 'a revoked session can still reach the big upload cap');
});

// Re-review finding 5 (LOW): `invalidate` was checked as an edit action on the page and then sent to the approve route, so an accountant
// got the not-found page. It is the approval side, so the page now answers with the sentence that names the missing permission.
test('SEC-5 an accountant asking to invalidate is told why, not shown the not-found page', async () => {
  const w = world(() => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [] } }));
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [] } }), decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const csrf = ui.csrfFor(w.sessions.verify(w.cookie(w.acc).split('=')[1]));
  const r = await ui.handle({ method: 'POST', path: '/admin/clients/c1/signoff', cookieHeader: w.cookie(w.acc), body: { csrf, action: 'invalidate' } });
  assert.equal(r.status, 403, 'the answer is not a refusal with a reason: ' + r.status);
  assert.match(r.body, /cannot approve this period/, 'the page does not name the permission that is missing');
  assert.equal(/That page is not here|Not found/.test(r.body), false, 'the accountant still gets the not-found page');
});

// Diff review of c90be08c, INFO 6: the gate refused a duplicated sfa_session cookie while the page read the first one, so the same header
// meant two different people. The page now uses the gate's own parse, which takes no cookie when the name appears twice.
test('SEC-7 a duplicated session cookie is refused by the page exactly as by the gate', async () => {
  const w = world(() => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [] } }));
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: () => null, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const real = w.cookie(w.owner);
  const token = real.split('=')[1];
  const doubled = `sfa_session=${token}; sfa_session=${token}`;
  assert.equal(ui.hasSession(doubled), false, 'the page accepts a header the gate refuses');
  assert.equal(ui.canRunCheck(doubled, 'c1'), false, 'the big cap is available from a duplicated cookie');
  assert.equal(ui.hasSession(real), true, 'the ordinary cookie no longer works');
});

// MONEY-SUMMARY (bundle blocker): the money summary said "None: this check counted no money in any currency" directly above a finding
// row that stated GBP 0.41. A summary may not contradict the rows under it, so this guard holds for every state a report can be in:
// if the page says no money was counted, no row may state a figure in a currency.
test('MONEY-SUMMARY no state of a report says no money was counted while a row states a figure', async () => {
  const findingTable = (body) => { const a = body.indexOf('<caption>Findings</caption>'); if (a < 0) return ''; const b = body.indexOf('</table>', a); return b < 0 ? body.slice(a) : body.slice(a, b); };
  const claimable = { id: 'F2', sku: 'S1', rule: 'D1', title: 'a fee went up', claimState: 'claimable', currency: 'USD', money: '12.34' };
  const held = { id: 'F1', sku: 'S1', rule: 'D7', title: 'a fee appeared', claimState: 'unverified_file', currency: 'GBP', money: '0.41' };
  const states = [
    ['held only, nothing counted', { findings: [held], totals: { byCurrency: {} } }],
    ['needs review only, nothing counted', { findings: [{ ...claimable, id: 'F3', claimState: 'needs_review' }], totals: { byCurrency: {} } }],
    ['estimate only, nothing counted', { findings: [{ ...claimable, id: 'F4', claimState: 'estimate_only' }], totals: { byCurrency: {} } }],
    ['nothing found', { findings: [], totals: { byCurrency: {} } }],
    ['claimable money', { findings: [claimable], totals: { byCurrency: { USD: { claimable: { minor: 1234, count: 1 } } } } }],
    ['held beside claimable money', { findings: [claimable, held], totals: { byCurrency: { USD: { claimable: { minor: 1234, count: 1 } } } } }],
  ];
  for (const [label, report] of states) {
    const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report });
    const w = world(rec);
    const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: rec, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
    const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
    assert.equal(page.status, 200, label);
    const saysNone = /counted no money in any currency/.test(page.body);
    const stated = /(GBP|USD|EUR|SAR)\s\d/.test(findingTable(page.body));
    assert.equal(saysNone && stated, false, label + ': the summary says no money was counted in any currency while a row states a figure');
    if (label === 'held only, nothing counted') {
      assert.match(page.body, /No money is counted as claimable in this check/, 'the summary does not distinguish counted money from the figures the check found');
      assert.match(page.body, /not counted/i, 'the summary does not say what happens to a figure it found but did not count');
    }
  }
});

// STANDS (bundle blocker): the sign-off panel printed a checklist item's requirement as if it were the cause, so a held file read
// "No file in this period is held (unreliable or unverified). (1)" above a next step saying one was held. Every item under "What
// stands in the way" now reads as a requirement, and what is wrong now is named separately.
test('STANDS no page prints a requirement sentence as the cause', async () => {
  const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { reliable: false, findings: [] } });
  const w = world(rec);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: rec,
    decisions: () => [], signoffs: (o, id) => w.service.read().signoffs?.[id] ?? [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  const ul = /What stands in the way:<\/p><ul>([\s\S]*?)<\/ul>/.exec(page.body);
  assert.ok(ul, 'the page does not list what stands in the way');
  const items = [...ul[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.ok(items.length >= 1, 'the page lists nothing while a file is held');
  for (const item of items) assert.match(item, /^Needed: /, 'a requirement sentence is printed as the cause: ' + item.slice(0, 140));
  assert.match(items[0], /What is wrong: A file in this period is held: either its own lines do not equal the total it states/, 'the item does not say what is wrong now');
});

// CONFIRM-WHY: the split table showed 68.94 and 68.94, so a person read "they agree, why am I being asked?". The block now says why
// agreeing totals are not proof of completeness.
test('CONFIRM-WHY the confirm block says why a settlement whose totals agree is still held', async () => {
  const rec = () => ({ periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', inputs: [{ source: 'settlement', fileName: 'settlement-1.txt', sha256: 'a'.repeat(64) }, { source: 'settlement', fileName: 'settlement-2.txt', sha256: 'b'.repeat(64) }],
    report: { findings: [], health: { files: [{ reconcile: [{ settlementId: '10000011', status: 'split_unverified', splitAcrossFiles: '1 and 2', combinedTotal: '68.94', statedTotal: '68.94' }] }] } } });
  const w = world(rec);
  const ui = createAdminUi({ authz: w.authz, sessions: w.sessions, audit: w.audit, registry: w.registry, data: rec, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin', confirmations: { list: () => [] }, rerun: () => null });
  const page = await ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie(w.owner) });
  assert.equal(page.status, 200);
  assert.match(page.body, /Confirm the file set for a settlement/, 'no confirmation surface for the split settlement');
  assert.match(page.body, /68\.94/, 'the split table is missing');
  assert.match(page.body, /Agreeing totals are not proof that the files are complete parts of one settlement/, 'the form asks for a judgement it has not explained');
});
