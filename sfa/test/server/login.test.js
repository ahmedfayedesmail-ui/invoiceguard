// Wave 5.1 Phase 2: login, throttling and session minting. Design review items 9, 10 and 15.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createCredentialStore, createAuthHandlers } from '../../src/server/login.js';
import { createThrottle } from '../../src/server/credentials.js';

const world = () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const a = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  registry.addUser({ orgId: 'o1', displayId: 'sara' });
  const credentials = createCredentialStore(); credentials.set(a.userKey, 'a-very-long-password');
  const sessions = createSessionStore({ now: () => 1_700_000_000_000 });
  const audit = createAuditLog({ now: () => 1_700_000_000_000 });
  const throttle = createThrottle({ now: () => 1_700_000_000_000, baseDelayMs: 0, maxDelayMs: 0 });
  const h = createAuthHandlers({ registry, sessions, audit, credentials, throttle, now: () => 1_700_000_000_000 });
  return { registry, sessions, audit, credentials, h, a };
};

test('L-1 a correct password mints a session bound to that user and organization, and the cookie is HttpOnly and SameSite=Strict', async () => {
  const w = world();
  const r = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Strict/); assert.match(r.setCookie, /Path=\//);
  const token = r.setCookie.split(';')[0].split('=')[1];
  const rec = w.sessions.verify(token);
  assert.equal(rec.userKey, w.a.userKey); assert.equal(rec.orgId, 'o1');
});

test('L-2 an unknown user, a wrong password and an empty body give one identical answer', async () => {
  const w = world();
  const a = await w.h.login({ body: { displayId: 'owner', password: 'wrong-password-here' } });
  const b = await w.h.login({ body: { displayId: 'nobody', password: 'wrong-password-here' } });
  const c = await w.h.login({ body: {} });
  for (const r of [a, b, c]) { assert.equal(r.status, 401); assert.deepEqual(r.body, { error: 'invalid_credentials' }); }
});

test('L-3 a password never reaches the audit log, and neither does a token', async () => {
  const w = world();
  const r = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  const dump = JSON.stringify(w.audit.list());
  assert.equal(dump.includes('a-very-long-password'), false, 'the password is in the audit log');
  assert.equal(dump.includes(r.setCookie.split(';')[0].split('=')[1]), false, 'the session token is in the audit log');
});

test('L-4 each login mints a new session, and logout revokes only that one', async () => {
  const w = world();
  const one = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  const two = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  const t1 = one.setCookie.split(';')[0].split('=')[1]; const t2 = two.setCookie.split(';')[0].split('=')[1];
  assert.notEqual(t1, t2);
  const rec = w.sessions.verify(t1);
  w.h.logout({ session: rec, cookieHeader: 'sfa_session=' + t1 });
  assert.equal(w.sessions.verify(t1), null, 'logout did not revoke the session');
  assert.ok(w.sessions.verify(t2), 'logout revoked another session');
});

test('L-5 the throttle delays after repeated failures but never locks out, and clearing happens on success', () => {
  let t = 1_700_000_000_000; const now = () => t;
  const th = createThrottle({ now, perKey: 3, baseDelayMs: 100, maxDelayMs: 800 });
  for (let i = 0; i < 3; i++) { assert.equal(th.delayFor('login:sara'), 0); th.record('login:sara'); }
  assert.ok(th.delayFor('login:sara') > 0, 'no delay after the limit');
  const capped = (() => { for (let i = 0; i < 20; i++) th.record('login:sara'); return th.delayFor('login:sara'); })();
  assert.ok(capped <= 800, 'the delay grew past its cap: ' + capped);
  assert.equal(th.delayFor('login:other'), 0, 'one name throttled another');
  th.clear('login:sara'); assert.equal(th.delayFor('login:sara'), 0, 'a success did not clear the throttle');
});

test('L-6 two organizations with the same display name are told apart by the password, never by guessing', async () => {
  // This test used to assert that an ambiguous name could not be logged into at all. A security reviewer showed what that costs:
  // an admin in one organization could stop another organization's owner from signing in just by creating a user with the same
  // name. The password decides which account it is, and a wrong password still gets the one generic answer.
  const w = world(); w.registry.addOrg({ id: 'o2', name: 'Two' });
  const other = w.registry.addUser({ orgId: 'o2', displayId: 'owner' }); w.credentials.set(other.userKey, 'another-long-password');
  const r = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  assert.equal(r.status, 200, 'the real owner could not sign in because someone else took the name');
  const wrong = await w.h.login({ body: { displayId: 'owner', password: 'not-either-password' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, { error: 'invalid_credentials' });
});

test('L-EVENTLOOP a login flood does not stop the server answering', async () => {
  // A security reviewer measured 5.9 seconds in which the server answered nothing while 200 bad logins hashed on the event loop.
  // Verification runs in the thread pool now: a timer keeps ticking while the logins are in flight.
  const w = world();
  let ticks = 0;
  const iv = setInterval(() => { ticks += 1; }, 1);
  await Promise.all(Array.from({ length: 12 }, () => w.h.login({ body: { displayId: 'nobody-' + Math.random(), password: 'wrong-password-xx' } })));
  clearInterval(iv);
  assert.ok(ticks > 3, 'the event loop was blocked during the logins: ' + ticks + ' ticks');
});

test('L-SPRAY a wrong-name spray does not delay the real person signing in', async () => {
  // A security reviewer sprayed the name "owner" from one source and made the real owner's login sleep. The delay is the
  // source's now, so spraying a name costs only the sprayer.
  const w = world();
  const throttled = createAuthHandlers({ registry: w.registry, sessions: w.sessions, audit: w.audit, credentials: w.credentials, throttle: createThrottle({ baseDelayMs: 200, maxDelayMs: 200 }), now: () => 1_700_000_000_000 });
  for (let i = 0; i < 8; i++) await throttled.login({ body: { displayId: 'owner', password: 'wrong-password-xx' }, remote: '10.1.1.1' });
  const started = Date.now();
  const ok = await throttled.login({ body: { displayId: 'owner', password: 'a-very-long-password' }, remote: '10.2.2.2' });
  assert.equal(ok.status, 200, 'the real owner could not sign in after a spray');
  assert.ok(Date.now() - started < 1000, 'the real owner was made to wait by someone else\'s spray');
});

test('L-AMBIG two organizations may each have a person called the same thing, and each signs in with their own password', async () => {
  // Login looked the name up across every organization and refused when it was ambiguous, so an admin in org B could stop org A's
  // owner from signing in by creating a user with the same name. The password decides which account it is.
  const w = world();
  w.registry.addOrg({ id: 'o2', name: 'Two' });
  const b = w.registry.addUser({ orgId: 'o2', displayId: 'owner' });
  w.credentials.set(b.userKey, 'another-long-password');
  const first = await w.h.login({ body: { displayId: 'owner', password: 'a-very-long-password' } });
  assert.equal(first.status, 200);
  const second = await w.h.login({ body: { displayId: 'owner', password: 'another-long-password' } });
  assert.equal(second.status, 200);
  const wrong = await w.h.login({ body: { displayId: 'owner', password: 'not-the-password-xx' } });
  assert.equal(wrong.status, 401);
});

test('L-LOCKOUT a repeated wrong password answers 429 with how long to wait instead of hanging (round 3 HIGH 2)', async () => {
  // A round-3 UX reviewer measured responses delayed 0.25s, 0.5s, 1s ... 16s with the same "did not match" text: the page simply
  // hung, so a person re-clicked or assumed it had broken. The throttle still applies; it says so and says how long.
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const a = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const credentials = createCredentialStore(); credentials.set(a.userKey, 'a-very-long-password');
  const sessions = createSessionStore(); const audit = createAuditLog();
  const throttle = createThrottle({ baseDelayMs: 250, maxDelayMs: 16_000, perKey: 5 });
  const h = createAuthHandlers({ registry, sessions, audit, credentials, throttle });
  const started = Date.now();
  let last = null;
  for (let i = 0; i < 8; i++) last = await h.login({ body: { displayId: 'owner', password: 'wrong-password-here' }, remote: '10.1.2.3' });
  const took = Date.now() - started;
  assert.equal(last.status, 429, 'a long throttle answered ' + last.status);
  assert.ok(Number(last.body?.retryAfterMs) > 0, 'no wait was stated');
  assert.ok(took < 3000, 'the answer took ' + took + 'ms, which is a hang rather than a throttle');
});

test('L-M1 the guessing budget belongs to the source and the name, and one account\'s success does not clear another\'s (round 4 M1)', async () => {
  // Round 4 M1: the budget was keyed on the source alone and cleared by any success, so one valid account let a guesser alternate
  // wrong guesses at the owner with a correct sign-in of their own and never be throttled.
  const w = world();
  const throttled = createAuthHandlers({ registry: w.registry, sessions: w.sessions, audit: w.audit, credentials: w.credentials, throttle: createThrottle({ perKey: 1, baseDelayMs: 1200, maxDelayMs: 1200 }), now: () => 1_700_000_000_000 });
  const attempt = (displayId, password) => throttled.login({ body: { displayId, password }, remote: '127.0.0.1' });
  assert.equal((await attempt('sara', 'wrong-password-1')).status, 401, 'the first wrong guess was not a plain refusal');
  assert.equal((await attempt('sara', 'wrong-password-2')).status, 429, 'the guesser was not throttled on the name they are guessing');
  assert.equal((await attempt('owner', 'a-very-long-password')).status, 200, 'the owner was answered ' + 'instead of signing in');
  assert.equal((await attempt('sara', 'wrong-password-3')).status, 429, 'another name\'s success cleared the guessing budget');
});

test('L-M4 a failed sign-in is attributed only when one organization owns the name (round 4 M4)', async () => {
  // Round 4 M4: a name held in two organizations was stamped with both, so an admin in one organization could read the other's
  // failed sign-ins. A name held by several organizations is attributed to none.
  const w = world();
  w.registry.addOrg({ id: 'o2', name: 'Two' });
  w.registry.addUser({ orgId: 'o2', displayId: 'owner' });
  const both = await w.h.login({ body: { displayId: 'owner', password: 'wrong-password-here' } });
  assert.equal(both.status, 401);
  const entries = w.audit.list().filter((e) => e.event === 'login' && e.outcome === 'refused');
  assert.deepEqual(entries.pop().detail.orgIds, [], 'a shared name was attributed to an organization');
  const one = await w.h.login({ body: { displayId: 'sara', password: 'wrong-password-here' } });
  assert.equal(one.status, 401);
  assert.deepEqual(w.audit.list().filter((e) => e.event === 'login' && e.outcome === 'refused').pop().detail.orgIds, ['o1']);
});

test('L-R6-L5 a correct password still signs in while the name is throttled, and a wrong one is still refused', async () => {
  // Round 6 L5: the throttle was checked before the password, so any local process (everything on loopback shares one source) could
  // keep the owner out by sending six wrong attempts a minute, and the owner's correct password got the same 429.
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const credentials = createCredentialStore(); credentials.set(owner.userKey, 'a-very-long-password');
  const sessions = createSessionStore(); const audit = createAuditLog();
  const throttle = createThrottle({ baseDelayMs: 200, maxDelayMs: 60_000 });
  const h = createAuthHandlers({ registry, sessions, audit, credentials, throttle });
  for (let i = 0; i < 8; i++) await h.login({ body: { displayId: 'owner', password: 'wrong-' + i }, remote: '127.0.0.1' });
  const throttled = await h.login({ body: { displayId: 'owner', password: 'still-wrong' }, remote: '127.0.0.1' });
  assert.equal(throttled.status, 429, 'a wrong password was not throttled: ' + throttled.status);
  const right = await h.login({ body: { displayId: 'owner', password: 'a-very-long-password' }, remote: '127.0.0.1' });
  assert.equal(right.status, 200, 'the correct password was refused while throttled: ' + right.status);
});
