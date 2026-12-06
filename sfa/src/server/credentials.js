// Passwords and login throttling. No plaintext is ever stored, and an unknown user costs the same as a wrong password.
//
// INVARIANTS (pinned by test/server/login.test.js):
// - scrypt with a per-user random salt; only {salt, hash, params} is stored.
// - A login for an unknown user runs the same scrypt work against a dummy record, so timing does not reveal which users exist.
// - Verification is a constant-time comparison.
// - Throttling is a delay, not a permanent lock: an owner who mistypes five times waits, and is never locked out for good.
// - The one-time bootstrap credential is stored as a hash, expires in minutes, and is never written to a log.
import { randomBytes, scryptSync, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scryptCb);

const N = 16384, r = 8, p = 1, KEYLEN = 32;
const DUMMY_SALT = 'bootstrap-dummy-salt-not-a-user';

export function hashPassword(password, { salt = randomBytes(16).toString('hex') } = {}) {
  if (typeof password !== 'string' || password.length < 12) throw new TypeError('credentials: a password needs at least 12 characters');
  const hash = scryptSync(password, salt, KEYLEN, { N, r, p }).toString('hex');
  return { alg: 'scrypt', N, r, p, salt, hash };
}
export function verifyPassword(password, record) {
  if (!record || record.alg !== 'scrypt' || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
  if (typeof password !== 'string') return false;
  const got = scryptSync(password, record.salt, KEYLEN, { N: record.N ?? N, r: record.r ?? r, p: record.p ?? p });
  const want = Buffer.from(record.hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}
/**
 * The same checks, off the event loop. scryptSync blocks every other request for the length of the hash, and a security reviewer
 * measured 5.9 seconds of silence during 200 bad logins. Verification on the request path is async; hashing at set-up stays sync.
 */
export async function verifyPasswordAsync(password, record) {
  if (!record || record.alg !== 'scrypt' || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
  if (typeof password !== 'string') return false;
  const got = await scryptAsync(password, record.salt, KEYLEN, { N: record.N ?? N, r: record.r ?? r, p: record.p ?? p });
  const want = Buffer.from(record.hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}
/** The same dummy work, async, for a user that does not exist. */
export async function dummyVerifyAsync(password) {
  try { await scryptAsync(typeof password === 'string' ? password : '', DUMMY_SALT, KEYLEN, { N, r, p }); } catch { /* the work is the point */ }
  return false;
}

/** Spend the same work for a user that does not exist, so a login probe cannot tell the difference by timing. */
export function dummyVerify(password) {
  try { scryptSync(typeof password === 'string' ? password : '', DUMMY_SALT, KEYLEN, { N, r, p }); } catch { /* the work is the point */ }
  return false;
}
export const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');

/** A login throttle: per key and globally, a delay rather than a lockout. */
export function createThrottle({ now = () => Date.now(), perKey = 5, windowMs = 60_000, baseDelayMs = 250, maxDelayMs = 30_000 } = {}) {
  const hits = new Map(); // key -> [times]
  const recent = (k) => (hits.get(k) ?? []).filter((t) => now() - t < windowMs);
  const delayFor = (key) => {
    const list = recent(key);
    if (list.length < perKey) return 0;
    const over = list.length - perKey + 1;
    return Math.min(baseDelayMs * 2 ** Math.min(over - 1, 8), maxDelayMs);
  };
  const record = (key) => { const list = recent(key); list.push(now()); hits.set(key, list); };
  const clear = (key) => hits.delete(key);
  return { delayFor, record, clear, state: () => new Map([...hits].map(([k, v]) => [k, v.length])) };
}
