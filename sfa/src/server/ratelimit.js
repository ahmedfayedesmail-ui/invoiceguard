// Request rate limiting, before the engine. The refusal log is uncapped by design (every distinct refusal keeps its entry), so the
// only honest place to bound volume is here: a flood is stopped at the door, and the log records that it was stopped rather than
// recording ten thousand identical permission refusals or silently merging them.
//
// INVARIANTS (pinned by test/server/ratelimit.test.js):
// - A window is per actor: one user's flood cannot spend another user's budget.
// - The limiter refuses at the request layer, before authorization, so a flood never reaches the store and never grows the
//   refusal log. It records ONE audit entry per window per actor, carrying how many attempts that window suppressed.
// - It never turns a refusal into an allow: a request over the limit is refused whatever its route or role.
export function createRateLimiter({ limit = 60, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  return {
    /** Count one request for `key`. Returns {allowed, remaining, retryAfterMs, suppressed, firstRefusal}. */
    check(key) {
      const t = now();
      let b = buckets.get(key);
      if (!b || b.resetAt <= t) { b = { count: 0, resetAt: t + windowMs, logged: false, suppressed: 0 }; buckets.set(key, b); }
      b.count += 1;
      if (b.count <= limit) return { allowed: true, remaining: limit - b.count };
      b.suppressed += 1;
      const firstRefusal = !b.logged;
      b.logged = true;
      return { allowed: false, retryAfterMs: Math.max(0, b.resetAt - t), suppressed: b.suppressed, firstRefusal };
    },
    size: () => buckets.size,
    reset: (key) => buckets.delete(key),
  };
}
