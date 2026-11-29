// S11 (security review): safePattern allowed two unbounded quantifiers ("at most 2 repeats: quadratic at worst"). Unanchored, two of them are CUBIC:
// ".*.*x" on one 500-char description (the field cap) took about 19 ms, so 330k rows would take well over an hour and a seller's own pattern could hang a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { safePattern } from '../../src/rulepack.js';

const LONG = 'a'.repeat(499) + 'b';
const timeMs = (re, n) => { const t = Date.now(); for (let i = 0; i < n; i++) re.test(LONG); return Date.now() - t; };

test('S11 control: ordinary patterns are still accepted and match', () => {
  for (const [p, hit] of [['Surcharge', 'Fuel Surcharge Q4'], ['sur.*charge', 'sur-x-charge'], ['^fee?s$', 'fes'], ['a{1,3}b', 'aab']]) { const re = safePattern(p); assert.ok(re, 'rejected ' + p); assert.ok(re.test(hit), p + ' did not match'); }
});
test('S11 two unbounded quantifiers are rejected (cubic backtracking on a 500-char field)', () => {
  for (const p of ['.*.*x', '\\w+\\w+x', '.+.*x', 'a*b*c*', '[a-z]+\\d*x', 'a{1,}b+', 'x{2,}y*']) assert.equal(safePattern(p), null, p + ' was accepted');
});
test('S11 every accepted shape runs fast on the longest allowed field: 2000 x 500 chars under 3 s', () => {
  for (const p of ['.*x', '\\w+x', '(?:a|b)x', 'a?a?a?a?x', '.{0,30}x', 'x.*', '^.*$']) { const re = safePattern(p); if (!re) continue; const ms = timeMs(re, 2000); assert.ok(ms < 3000, `${p} took ${ms} ms`); }
  assert.ok(safePattern('.*x'), 'sanity: ".*x" must stay accepted so the timing loop ran');
});

test('S11b stacked large bounded quantifiers are rejected: ".{0,400}.{0,400}x" cost 353 ms per 500-char row, about 32 hours at 330k rows', () => {
  for (const p of ['.{0,400}.{0,400}x', 'a{1,500}a{1,500}x', '.{0,100}.*x', '.{50,200}\\w{50,200}']) assert.equal(safePattern(p), null, p + ' was accepted');
});
test('S11b character classes are not quantifiers: [*+][*+]x is accepted and an escaped star is plain text', () => {
  assert.ok(safePattern('[*+][*+]x'), '[*+][*+]x refused'); assert.ok(safePattern('a\\*b\\+c'), 'escaped quantifier characters refused');
});
test('S11b every ACCEPTED pattern in a corpus (large bounded ones included) runs 2000 x 500 chars under 3 s; nothing is skipped without being counted', () => {
  const corpus = ['.*x', '\\w+x', '(?:a|b)x', 'a?a?x', '.{0,30}x', '.{0,400}x', 'a{1,500}x', '.{0,8}.*x', '.*.{0,8}x', 'x.*', '^.*$', '[*+][*+]x', 'a{200}b', '.{0,100}.{0,8}x', '.{0,9}.{0,9}x', '(?:.|a)*x', '[a-z]+@[a-z]+', 'ab?c?d?e?x'];
  let accepted = 0; const slow = [];
  for (const p of corpus) { const re = safePattern(p); if (!re) continue; accepted++; const ms = timeMs(re, 2000); if (ms >= 3000) slow.push(`${p} ${ms} ms`); }
  assert.deepEqual(slow, []); assert.ok(accepted >= 10, 'only ' + accepted + ' corpus patterns were accepted: the timing loop proves little');
});

test('S11 quantifier count: three small quantifiers are refused (the count cap is its own rule, the product cap does not cover it)', () => {
  for (const p of ['a?b?c?x', 'a?b?c?d?e?f?g?h?i?x']) assert.equal(safePattern(p), null, 'accepted ' + p);
  assert.ok(safePattern('a?b?x'), 'two quantifiers must still be accepted');
});
