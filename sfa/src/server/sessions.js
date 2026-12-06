// Server-side sessions. The only place an authenticated identity comes from.
//
// INVARIANTS (pinned by test/server/session.test.js):
// - A session id is 32 random bytes from crypto.randomBytes, base64url. Nothing smaller, nothing derived from a counter.
// - The store keeps only the SHA-256 of the id. A dump of the session store can never be replayed as a cookie.
// - A session is bound to exactly one {userKey, orgId}. Neither can be changed after minting; switching organizations means a new
//   login and a new session, never a header or a body field.
// - Absolute expiry and an idle timeout are checked on every verify. A revoked session is dead immediately, including one revoked
//   in the same tick as the request.
// - No anonymous session is ever created, so there is no pre-login id to fixate. A token the server did not mint is not a session.
// - The clock is injected. This module never reads the wall clock itself, so expiry is testable to the millisecond.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN_BYTES = 32;
const IDLE_MS = 30 * 60 * 1000;
const ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export class SessionError extends Error { constructor(code, message) { super(message); this.name = 'SessionError'; this.code = code; } }

/**
 * @param {{ now?: () => number, idleMs?: number, absoluteMs?: number }} opts
 */
export function createSessionStore({ now = () => Date.now(), idleMs = IDLE_MS, absoluteMs = ABSOLUTE_MS } = {}) {
  /** hash(id) -> { userKey, orgId, createdAt, lastSeenAt, revokedAt, absoluteAt } */
  const byHash = new Map();
  /**
   * Drop records that can no longer be used. Round 4 L4: verify() removed a record only when it was presented again, and revoke()
   * kept its record for ever, so a session nobody came back to stayed in the map for as long as the process ran. The sweep runs on
   * mint, at most once a minute, so the cost is not paid on every request.
   */
  const sweep = () => {
    const t = now(); let removed = 0;
    for (const [hash, rec] of byHash) if (rec.revokedAt !== null || t >= rec.absoluteAt) { byHash.delete(hash); removed += 1; }
    return removed;
  };
  let lastSweepAt = 0;
  const sweepIfDue = () => { const t = now(); if (t - lastSweepAt < 60_000) return 0; lastSweepAt = t; return sweep(); };
  const mint = ({ userKey, orgId }) => {
    sweepIfDue();
    if (typeof userKey !== 'string' || !userKey) throw new SessionError('NO_USER', 'A session needs a user key.');
    if (typeof orgId !== 'string' || !orgId) throw new SessionError('NO_ORG', 'A session needs an organization id.');
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const t = now();
    byHash.set(sha256(token), { userKey, orgId, createdAt: t, lastSeenAt: t, revokedAt: null, absoluteAt: t + absoluteMs });
    return { token, record: { userKey, orgId, createdAt: t, absoluteAt: t + absoluteMs } };
  };
  /** -> record, or null. Null covers: unknown token, wrong shape, expired, idle-expired, revoked. The caller cannot tell which. */
  const verify = (token) => {
    if (typeof token !== 'string' || token.length < 20 || token.length > 128) return null;
    const h = sha256(token); const rec = byHash.get(h);
    if (!rec) return null;
    const t = now();
    if (rec.revokedAt !== null) return null;
    if (t >= rec.absoluteAt) { byHash.delete(h); return null; }
    if (t - rec.lastSeenAt >= idleMs) { byHash.delete(h); return null; }
    rec.lastSeenAt = t;
    return { userKey: rec.userKey, orgId: rec.orgId, createdAt: rec.createdAt, lastSeenAt: t, absoluteAt: rec.absoluteAt, sessionHash: h };
  };
  const revoke = (token) => { if (typeof token !== 'string') return false; const h = sha256(token); const rec = byHash.get(h); if (!rec || rec.revokedAt !== null) return false; rec.revokedAt = now(); return true; };
  const revokeAllForUser = (userKey) => { let n = 0; for (const rec of byHash.values()) if (rec.userKey === userKey && rec.revokedAt === null) { rec.revokedAt = now(); n += 1; } return n; };
  const liveForUser = (userKey) => [...byHash.values()].filter((r) => r.userKey === userKey && r.revokedAt === null && now() < r.absoluteAt).length;
  /** A dump shaped for a test to search: it must never contain a token that would work as a cookie. */
  const dump = () => [...byHash.entries()].map(([hash, r]) => ({ hash, userKey: r.userKey, orgId: r.orgId, revokedAt: r.revokedAt }));
  return { mint, verify, revoke, revokeAllForUser, liveForUser, sweep, size: () => byHash.size, dump, limits: { idleMs, absoluteMs } };
}

/** Read one session cookie value from a raw Cookie header. Duplicate names are a refusal: no cookie is returned. */
export function sessionCookieFrom(header, name = 'sfa_session') {
  if (typeof header !== 'string' || !header) return null;
  const hits = [];
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim(); const v = part.slice(i + 1).trim();
    if (k === name) hits.push(v);
  }
  if (hits.length !== 1) return null; // absent, or sent twice: take none
  return hits[0] || null;
}
