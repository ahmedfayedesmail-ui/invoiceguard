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
