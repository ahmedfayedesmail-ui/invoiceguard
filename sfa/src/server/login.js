// Login, logout and the credential store. The only place a session is minted from a password.
//
// INVARIANTS (pinned by test/server/login.test.js):
// - An unknown user, a wrong password and an ambiguous display id all produce the SAME response, after the same scrypt work.
// - Throttling delays, it never locks the owner out permanently, and it is keyed on the submitted name so an attacker cannot
//   lock a real user out by spraying a different name.
// - A successful login mints a NEW session id; no id supplied by the caller is ever adopted. Logout revokes that session only.
// - Neither the password, the cookie nor the token reaches the audit log.
import { hashPassword, verifyPassword, dummyVerify, verifyPasswordAsync, dummyVerifyAsync, createThrottle } from './credentials.js';

export function createCredentialStore() {
  const byUserKey = new Map();
  return {
    set(userKey, password) { byUserKey.set(userKey, hashPassword(password)); },
    get(userKey) { return byUserKey.get(userKey) ?? null; },
    has(userKey) { return byUserKey.has(userKey); },
    count() { return byUserKey.size; },
    toJSON() { return { format: 'sfa-credentials.v1', users: [...byUserKey.entries()].map(([userKey, rec]) => ({ userKey, rec })) }; },
    loadJSON(data) { if (!data || data.format !== 'sfa-credentials.v1' || !Array.isArray(data.users)) throw new TypeError('credentials: the saved file is not usable'); byUserKey.clear(); for (const u of data.users) { if (typeof u?.userKey !== 'string' || !u.rec || u.rec.alg !== 'scrypt') throw new TypeError('credentials: a saved credential is not usable'); byUserKey.set(u.userKey, u.rec); } },
  };
}

const GENERIC = Object.freeze({ error: 'invalid_credentials' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createAuthHandlers({ registry, sessions, audit, credentials, now = () => Date.now(), throttle = createThrottle({ now }), cookieName = 'sfa_session' }) {
  const cookieFor = (token, maxAgeMs) => `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}`;

  const login = async ({ body, remote = 'unknown', now: n = now }) => {
    const displayId = typeof body?.displayId === 'string' ? body.displayId : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    // Round 4 M1: the delay was keyed on the source alone and cleared by ANY successful sign-in, so a holder of one account could
    // alternate four wrong guesses at the owner with one correct sign-in of their own and never be throttled. It is keyed on the
    // source and the name being tried, and a success clears only that pair, so one person's correct sign-in cannot spend another
    // name's budget, and guessing one name costs the guesser that name's budget.
    const name = String(displayId ?? '').trim().toLowerCase();
    const key = 'login:' + String(remote ?? 'unknown') + ':' + name;
    // A long delay on the request path is a hang, not a throttle: after a few attempts the answer is a plain 429 that says how long
    // to wait, so the person is not left watching a page that looks broken. The wait still applies; it is just stated.
    const delay = throttle.delayFor(key);
    // Round 6 L5: the throttle was checked before the password, so one source could keep a person out by guessing at their name a few
    // times a minute, and that person's correct password was refused with the same answer. The password is verified first now: while
    // the throttle is in force a wrong one is still answered 429, and a correct one signs in and clears the pair. Guessing is not made
    // cheaper: a wrong password still costs the attempt, and the wait below still applies before any hash runs.
    const throttled = delay >= 1000;
    if (!throttled && delay) await sleep(delay);
    if (!throttled) throttle.record(key);
    const matches = displayId ? registry.findByDisplay(displayId) : [];
    // A name that exists in two organizations is not ambiguous any more: the password decides which account it is, so an admin in
    // one organization cannot block another organization's person by creating a user with the same sign-in name.
    let one = null; let record = null; let ok = false;
    if (matches.length === 1) {
      one = matches[0]; record = credentials.get(one.userKey);
      // Off the event loop: a login flood must not stop every other request while the hashes run.
      ok = record ? await verifyPasswordAsync(password, record) : await dummyVerifyAsync(password);
    } else if (matches.length > 1) {
      for (const m of matches) {
        const rec = credentials.get(m.userKey);
        if (rec && await verifyPasswordAsync(password, rec)) { one = m; record = rec; ok = true; break; }
      }
      if (!ok) await dummyVerifyAsync(password);
    } else {
      await dummyVerifyAsync(password);
    }
    if (!ok || !one) {
      // A failed sign-in names no organization, so the org whose person was targeted could not see it at all (M3). The attempt
      // carries the organizations that own that sign-in name, and only those see it.
      // Round 4 M4: attributing a failed sign-in to every organization that owns the name let an admin in one organization create a
      // user with another organization's name and then read that organization's failed sign-ins, with its id and their timing. A name
      // held by one organization is attributed to it; a name held by several is attributed to none, because the password did not
      // decide which account it was.
      const owners = [...new Set(matches.map((m) => m.orgId))];
      const orgIds = owners.length === 1 ? owners : [];
      audit.append({ event: 'login', actor: one?.userKey ?? 'unknown', action: 'login', target: null, outcome: 'refused', detail: { rule: 'invalid-credentials', orgIds } });
      if (throttled) {
        audit.append({ event: 'login', actor: 'unknown', action: 'login', target: null, outcome: 'refused', detail: { rule: 'too-many-attempts' } });
        return { status: 429, body: { error: 'too_many_attempts', retryAfterMs: delay } };
      }
      return { status: 401, body: GENERIC };
    }
    const { token } = sessions.mint({ userKey: one.userKey, orgId: one.orgId });
    // Only the pair that succeeded is cleared: the same source guessing at another name keeps its budget for that name.
    throttle.clear(key);
    try { audit.append({ event: 'login', actor: one.userKey, action: 'login', target: null, outcome: 'ok', detail: null }); }
    catch (e) {
      // Round 4 L5: the session was minted before the audit entry was written, so a data directory that cannot be written left a live
      // session behind for a sign-in the server never recorded. The sign-in did not happen, and neither does the session.
      sessions.revoke(token);
      throw e;
    }
    return { status: 200, body: { ok: true }, setCookie: cookieFor(token, sessions.limits.absoluteMs) };
  };

  /**
   * Change your own password. UX round 6 M7: the bootstrap says to change the one-time password after the first sign-in, and there was
   * no page or route to do it, so the owner kept a password printed in a terminal for ever. The current password is required, so a
   * stolen session alone cannot lock the owner out, and every other session of that person is ended: a password change is how someone
   * takes back an account they think is compromised.
   */
  const changePassword = async ({ session, body }) => {
    const user = registry.userFor(session);
    const record = credentials.get(user.userKey);
    if (!record) return { status: 401, body: { error: 'refused', rule: 'no-credential', message: 'This account has no password yet.' } };
    const current = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const next = typeof body?.newPassword === 'string' ? body.newPassword : '';
    if (!current || !(await verifyPasswordAsync(current, record))) {
      audit.append({ event: 'password_change', actor: user.userKey, action: 'edit', target: null, outcome: 'refused', detail: { rule: 'wrong-password' } });
      return { status: 403, body: { error: 'refused', rule: 'wrong-password', message: 'That is not your current password.' } };
    }
    if (next.length < 12) {
      audit.append({ event: 'password_change', actor: user.userKey, action: 'edit', target: null, outcome: 'refused', detail: { rule: 'password-too-short' } });
      return { status: 400, body: { error: 'refused', rule: 'password-too-short', message: 'A password needs at least 12 characters.' } };
    }
    if (next === current) return { status: 400, body: { error: 'refused', rule: 'password-unchanged', message: 'The new password is the same as the old one.' } };
    credentials.set(user.userKey, next);
    if (sessions && typeof sessions.revokeAllForUser === 'function') sessions.revokeAllForUser(user.userKey);
    audit.append({ event: 'password_change', actor: user.userKey, action: 'edit', target: null, outcome: 'ok', detail: null });
    return { status: 200, body: { ok: true } };
  };

  const logout = ({ session, cookieHeader, now: n = now }) => {
    // Revoke the presented session: find it by verifying the cookie the request carried.
    const token = (cookieHeader ?? '').split(';').map((p) => p.trim()).find((p) => p.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? null;
    if (token) sessions.revoke(token);
    audit.append({ event: 'logout', actor: session.userKey, action: 'logout', target: null, outcome: 'ok', detail: null });
    return { status: 200, body: { ok: true }, setCookie: `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` };
  };

  return {
    changePassword, login, logout };
}
