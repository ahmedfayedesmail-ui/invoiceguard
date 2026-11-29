// Two guards that keep a step finding honest, each of which survived the extended mutations (X12, X14):
// a baseline needs at least minBase rows before a change can be called a step, and an account-wide change needs at
// least globalMinSkus SKUs showing it. SYNTHETIC series, no file parsing involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveSteps } from '../../src/engine/derive/steps.js';
import { deriveGlobals } from '../../src/engine/derive/globals.js';
import { DEFAULTS } from '../../src/engine/shared.js';

const DAY = 86400000;
const r = (unit, i) => ({ unit, t: Date.parse('2024-10-01') + i * DAY, day: new Date(Date.parse('2024-10-01') + i * DAY).toISOString().slice(0, 10), file: 1, line: i + 1 });
const series = (rows) => new Map([['SKU-1\u0000FBAPerUnitFulfillmentFee\u0000GBP', rows]]);

test('X12: a baseline of 2 rows is not enough to call a fee step, even when the later level is clearly higher', () => {
  const rows = [r(2.89, 0), r(2.89, 1), r(3.50, 2), r(3.50, 3), r(3.50, 4), r(3.50, 5)];
  const c = { p: DEFAULTS, unchecked: [], series: series(rows) };
  const { steps } = deriveSteps(c);
  assert.equal(DEFAULTS.minBase, 3, 'the default baseline is 3 rows');
  assert.equal(steps.length, 0, `a 2-row baseline is too thin for a step, got ${steps.length}`);
});

test('X12: a baseline of 3 rows is enough, so the guard is a threshold and not a blanket refusal', () => {
  const rows = [r(2.89, 0), r(2.89, 1), r(2.89, 2), r(3.50, 3), r(3.50, 4), r(3.50, 5)];
  const c = { p: DEFAULTS, unchecked: [], series: series(rows) };
  const { steps } = deriveSteps(c);
  assert.equal(steps.length, 1, 'a 3-row baseline plus a 3-row run is a step');
  assert.ok(steps[0].up);
});

test('X14: two SKUs moving together is not an account-wide change when three are required', () => {
  const t0 = Date.parse('2024-10-01') + 10 * DAY;
  const six = Array.from({ length: 6 }, (_, i) => r(2.89, i));
  const ser = new Map(['A', 'B', 'C'].map((s) => [`${s}\u0000FBAPerUnitFulfillmentFee\u0000GBP`, six]));
  const up = (sku) => ({ sku, desc: 'FBAPerUnitFulfillmentFee', cur: 'GBP', pct: 21, seg: { rows: [{ t: t0 }] }, prev: { rows: [{ t: t0 - 5 * DAY }] } });
  const { globalMembers } = deriveGlobals({ p: DEFAULTS, series: ser, upSteps: [up('A'), up('B')] });
  assert.equal(DEFAULTS.globalMinSkus, 3);
  assert.equal(globalMembers.size, 0, 'two of three SKUs is not the account-wide change the default asks for');
});
