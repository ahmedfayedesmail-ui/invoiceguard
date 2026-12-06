// Wave 5.1 Phase 2/6: request rate limiting before the engine, so an uncapped refusal log cannot be flooded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../../src/server/ratelimit.js';

test('RL-1 requests up to the limit are allowed and the budget is reported', () => {
  const rl = createRateLimiter({ limit: 3, now: () => 0 });
  assert.equal(rl.check('u1').allowed, true); assert.equal(rl.check('u1').allowed, true);
  const third = rl.check('u1'); assert.equal(third.allowed, true); assert.equal(third.remaining, 0);
  const fourth = rl.check('u1'); assert.equal(fourth.allowed, false); assert.equal(fourth.retryAfterMs, 60000);
});

test('RL-2 a window resets after its length, and the counter starts again', () => {
  let t = 0; const rl = createRateLimiter({ limit: 2, now: () => t });
  rl.check('u1'); rl.check('u1'); assert.equal(rl.check('u1').allowed, false);
  t = 60001; assert.equal(rl.check('u1').allowed, true);
});

test('RL-3 one actor\'s flood does not spend another actor\'s budget', () => {
  const rl = createRateLimiter({ limit: 2, now: () => 0 });
  rl.check('flooder'); rl.check('flooder'); assert.equal(rl.check('flooder').allowed, false);
  assert.equal(rl.check('quiet').allowed, true);
});

test('RL-4 only the first refusal in a window is marked for the log, and the suppressed count rises', () => {
  const rl = createRateLimiter({ limit: 1, now: () => 0 });
  rl.check('u1');
  const a = rl.check('u1'); assert.equal(a.firstRefusal, true); assert.equal(a.suppressed, 1);
  const b = rl.check('u1'); assert.equal(b.firstRefusal, false); assert.equal(b.suppressed, 2);
  const c = rl.check('u1'); assert.equal(c.suppressed, 3);
});

test('RL-5 a new window can log again: the next window\'s first refusal is its own entry', () => {
  let t = 0; const rl = createRateLimiter({ limit: 1, now: () => t });
  rl.check('u1'); assert.equal(rl.check('u1').firstRefusal, true);
  t = 60001; rl.check('u1'); assert.equal(rl.check('u1').firstRefusal, true);
});

test('RL-6 the limiter never allows a request it has already refused in the same window', () => {
  const rl = createRateLimiter({ limit: 1, now: () => 0 });
  rl.check('u1'); for (let i = 0; i < 50; i++) assert.equal(rl.check('u1').allowed, false);
  assert.equal(rl.size(), 1);
});

