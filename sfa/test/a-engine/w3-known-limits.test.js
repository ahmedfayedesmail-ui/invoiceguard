import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../../src/engine/shared.js';
import { rowsFor } from '../../bench/w3/d5-panel.mjs';
import { LIMITS } from '../../src/engine/derive/coverage.js';
import { deriveSteps } from '../../src/engine/derive/steps.js';
test('W3: panel rows are deterministic, cent-rounded and stay in a similar-price band', () => {
  const all = rowsFor(7919, [1, 3], 15, 0.4);
  assert.deepEqual(all, rowsFor(7919, [1, 3], 15, 0.4));
  assert.equal(all.length, 60);
  const prices = all.filter((x) => x.cls === 'item_price').map((x) => x.amount);
  assert.ok(Math.max(...prices) / Math.min(...prices) < 1.1);
  for (const x of all) assert.ok(Math.abs(x.amount * 100 - Math.round(x.amount * 100)) < 1e-9);
});
test('W3: product coverage discloses rounding allowance and period-edge blind spot', () => {
  assert.match(LIMITS.D5(DEFAULTS).join(' '), /rounding/);
  assert.match(LIMITS.D5(DEFAULTS).join(' '), /[Ss]maller/);
  assert.match(LIMITS.D1(DEFAULTS).join(' '), /no later/);
});
test('W3: trailing 1-2 rows are an uncertain dated note, never money or a step', () => {
  for (const n of [1, 2]) {
    const unchecked = [];
    const rows = Array.from({ length: 8 + n }, (_, i) => ({ unit: i < 8 ? 3 : 4, day: `2026-01-${String(i + 1).padStart(2, '0')}` }));
    const r = deriveSteps({ p: { ...DEFAULTS }, unchecked, series: new Map([['W3\u0000Fee\u0000EUR\u0000Amazon.de', rows]]) });
    assert.equal(r.steps.length, 0);
    const u = unchecked.find((x) => /may begin/.test(x.reason));
    assert.ok(u);
    assert.match(u.reason, /2026-01-09/);
    assert.equal(Object.hasOwn(u, 'money'), false);
  }
});
