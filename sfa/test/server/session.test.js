// Wave 5.1 Phase 2: sessions. Written from the independent design review's test list (items 7, 9, 10) before the server exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionStore, sessionCookieFrom } from '../../src/server/sessions.js';

const clock = (t = 1_700_000_000_000) => { let v = t; const now = () => v; now.advance = (ms) => { v += ms; }; return now; };

test('S-1 a minted session verifies and carries exactly one userKey and one orgId', () => {
  const s = createSessionStore({ now: clock() }); const { token } = s.mint({ userKey: 'uk-1', orgId: 'o1' });
  const rec = s.verify(token);
  assert.equal(rec.userKey, 'uk-1'); assert.equal(rec.orgId, 'o1');
});

test('S-2 the store keeps only a hash: no dump value can be replayed as a cookie', () => {
  const s = createSessionStore({ now: clock() }); const { token } = s.mint({ userKey: 'uk-1', orgId: 'o1' });
  const dump = JSON.stringify(s.dump());
  assert.ok(!dump.includes(token), 'the raw token is in the store dump');
  for (const row of s.dump()) assert.equal(s.verify(row.hash), null, 'a stored hash was accepted as a token');
});

test('S-3 an unknown, malformed, empty or non-string token is not a session', () => {
  const s = createSessionStore({ now: clock() });
  for (const bad of ['', 'x', 'x'.repeat(200), null, undefined, 0, {}, [], 'A'.repeat(43)]) assert.equal(s.verify(bad), null, 'accepted ' + JSON.stringify(bad));
});

test('S-4 absolute expiry: the session dies at its absolute time and cannot be revived by activity', () => {
  const now = clock(); const s = createSessionStore({ now, absoluteMs: 1000, idleMs: 10_000 });
  const { token } = s.mint({ userKey: 'uk-1', orgId: 'o1' });
  now.advance(500); assert.ok(s.verify(token));
  now.advance(600); assert.equal(s.verify(token), null, 'a session outlived its absolute expiry');
});

test('S-5 idle expiry: activity keeps it alive, silence kills it', () => {
  const now = clock(); const s = createSessionStore({ now, idleMs: 1000, absoluteMs: 100_000 });
  const { token } = s.mint({ userKey: 'uk-1', orgId: 'o1' });
  for (let i = 0; i < 5; i++) { now.advance(900); assert.ok(s.verify(token), 'idle-expired during use at step ' + i); }
  now.advance(1000); assert.equal(s.verify(token), null, 'a silent session never expired');
});

test('S-6 revocation is immediate, including in the same tick, and revoke-all kills every session of one user only', () => {
  const now = clock(); const s = createSessionStore({ now });
  const a = s.mint({ userKey: 'uk-1', orgId: 'o1' }).token; const b = s.mint({ userKey: 'uk-1', orgId: 'o1' }).token; const c = s.mint({ userKey: 'uk-2', orgId: 'o1' }).token;
  assert.ok(s.verify(a)); s.revoke(a); assert.equal(s.verify(a), null, 'revoked session still verified');
  assert.equal(s.revokeAllForUser('uk-1'), 1); assert.equal(s.verify(b), null); assert.ok(s.verify(c), 'revoke-all crossed to another user');
});

test('S-7 there is no anonymous session: nothing exists before a login mints one, so there is no id to fixate', () => {
  const s = createSessionStore({ now: clock() });
  assert.equal(s.dump().length, 0);
  const chosen = 'attacker-chosen-session-id-0123456789';
  assert.equal(s.verify(chosen), null, 'a caller-chosen id was adopted');
  const { token } = s.mint({ userKey: 'uk-1', orgId: 'o1' });
  assert.notEqual(token, chosen);
});

test('S-8 tokens are 32 random bytes, unique across 100k mints, and never repeat', () => {
  const s = createSessionStore({ now: clock() }); const seen = new Set();
  for (let i = 0; i < 100000; i++) { const { token } = s.mint({ userKey: 'u' + (i % 7), orgId: 'o1' }); assert.equal(token.length, 43); assert.ok(!seen.has(token), 'duplicate token'); seen.add(token); }
  assert.equal(seen.size, 100000);
});

test('S-9 minting without a user key or an organization id is refused', () => {
  const s = createSessionStore({ now: clock() });
  for (const bad of [{}, { userKey: 'u' }, { orgId: 'o' }, { userKey: '', orgId: 'o' }, { userKey: 'u', orgId: '' }]) assert.throws(() => s.mint(bad));
});

test('S-10 the cookie parser takes exactly one cookie of the name, and refuses duplicates or junk', () => {
  assert.equal(sessionCookieFrom('sfa_session=abc'), 'abc');
  assert.equal(sessionCookieFrom('a=1; sfa_session=abc; b=2'), 'abc');
  assert.equal(sessionCookieFrom('sfa_session=abc; sfa_session=def'), null, 'duplicate cookie names were accepted');
  assert.equal(sessionCookieFrom(''), null); assert.equal(sessionCookieFrom(undefined), null); assert.equal(sessionCookieFrom('sfa_session='), null);
});

test('L4 a session that is revoked or expired is swept, not kept for the life of the process', () => {
  // Round 4 L4: verify() deleted a record only when the record was presented again, and revoke() kept the record for ever. Nothing
  // ever removed a session nobody came back to, so the map grew for as long as the process ran. The sweep runs on mint, at most once
  // a minute, and drops what can no longer be used.
  let t = 1_000_000;
  const store = createSessionStore({ now: () => t });
  const first = [];
  for (let i = 0; i < 40; i += 1) first.push(store.mint({ userKey: 'u' + i, orgId: 'o1' }));
  for (const s of first.slice(0, 30)) store.revoke(s.token);
  // Ten live sessions plus thirty revoked ones; then the clock passes the absolute lifetime of all of them.
  assert.equal(store.size(), 40);
  t += 9 * 60 * 60 * 1000;
  const later = store.mint({ userKey: 'u-later', orgId: 'o1' });
  assert.equal(store.size(), 1, 'the sweep left dead sessions behind: ' + store.size());
  assert.ok(store.verify(later.token), 'the sweep removed the session that was just minted');
  // A session still inside its lifetime is not swept, revoked or not.
  t += 1000;
  const live = store.mint({ userKey: 'u-live', orgId: 'o1' });
  store.revoke(live.token);
  assert.equal(store.size(), 2);
});
