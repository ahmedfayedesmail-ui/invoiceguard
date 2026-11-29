// Account-wide change detection groups by currency, marketplace and fee description. Fees differ legitimately per marketplace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveGlobals } from '../../src/engine/derive/globals.js';
import { runD2 } from '../../src/engine/rules/d2-global-change.js';
import { DEFAULTS as p } from '../../src/engine/shared.js';

const DAY = 86400000;
const mkRow = (t) => ({ t, day: new Date(t).toISOString().slice(0, 10), q: 1, orderId: 'o' + t, file: 0, line: 1, unit: 3, amount: 3 });
const step = (sku, mkt, t0, { desc = 'FBAPerUnitFulfillmentFee', cur = 'EUR', pct = 10 } = {}) => ({ sku, desc, cur, mkt, up: true, pct, firstDay: new Date(t0).toISOString().slice(0, 10),
  prev: { level: 3, rows: [mkRow(t0 - 5 * DAY), mkRow(t0 - 4 * DAY), mkRow(t0 - 3 * DAY)] }, seg: { level: 3.3, rows: [mkRow(t0), mkRow(t0 + DAY), mkRow(t0 + 2 * DAY)] } });
const T = Date.parse('2026-10-15T00:00:00Z');
// series keys are sku NUL desc NUL cur NUL mkt, as fee-lines builds them; every SKU has enough rows to be active
const mkC = (skuMkts, upSteps) => ({ p, upSteps, series: new Map(skuMkts.map(([sku, mkt]) => [[sku, 'FBAPerUnitFulfillmentFee', 'EUR', mkt].join('\u0000'), Array(6).fill(0)])), fee: [] });

test('G1 two marketplaces are never one group: steps in DE and ES on the same day do not add up to an account-wide change', () => {
  const c = mkC([['A', 'Amazon.de'], ['B', 'Amazon.de'], ['C', 'Amazon.es'], ['D', 'Amazon.es'], ['E', 'Amazon.es'], ['F', 'Amazon.es']], [step('A', 'Amazon.de', T), step('B', 'Amazon.de', T), step('C', 'Amazon.es', T)]);
  assert.equal(deriveGlobals(c).globalMembers.size, 0, '2 DE + 1 ES is not three SKUs in one marketplace');
});

test('G2 the share of active SKUs is counted inside the marketplace: 3 of 3 in DE is a DE change even with many unaffected ES SKUs', () => {
  const c = mkC([['A', 'Amazon.de'], ['B', 'Amazon.de'], ['C', 'Amazon.de'], ...['D', 'E', 'F', 'G', 'H', 'I'].map((s) => [s, 'Amazon.es'])], ['A', 'B', 'C'].map((s) => step(s, 'Amazon.de', T)));
  const g = deriveGlobals(c); assert.equal(g.globalMembers.size, 3); assert.ok([...g.globalMembers].every((s) => s.mkt === 'Amazon.de'));
});

test('G3 a late joiner must share currency, marketplace and fee description with the group', () => {
  const base = ['A', 'B', 'C'].map((s) => step(s, 'Amazon.de', T));
  const mk = (extra) => deriveGlobals(mkC([['A', 'Amazon.de'], ['B', 'Amazon.de'], ['C', 'Amazon.de'], ['L', 'Amazon.de'], ['M', 'Amazon.es']], [...base, ...extra]));
  const later = T + 3 * DAY;
  assert.equal(mk([step('L', 'Amazon.de', later)]).globalMembers.size, 4, 'same marketplace and description joins');
  assert.equal(mk([step('M', 'Amazon.es', later)]).globalMembers.size, 3, 'another marketplace does not join');
  assert.equal(mk([step('L', 'Amazon.de', later, { desc: 'FBAWeightBasedFee' })]).globalMembers.size, 3, 'another fee description does not join');
});

test('G4 D2 reports one account-wide finding per marketplace and never mixes marketplaces in one finding', () => {
  const steps = [...['A', 'B', 'C'].map((s) => step(s, 'Amazon.de', T)), ...['D', 'E', 'F'].map((s) => step(s, 'Amazon.es', T))];
  const c = mkC(steps.map((s) => [s.sku, s.mkt]), steps); Object.assign(c, deriveGlobals(c));
  const d2 = runD2(c).findings; assert.equal(d2.length, 2);
  assert.deepEqual(d2.map((f) => f.skus.slice().sort().join('')).sort(), ['ABC', 'DEF']); assert.equal(new Set(d2.map((f) => f.id)).size, 2);
  const one = mkC(steps.slice(0, 3).map((s) => [s.sku, s.mkt]), steps.slice(0, 3)); Object.assign(one, deriveGlobals(one));
  assert.equal(runD2(one).findings[0].id, 'D2:*:2026-10-15:EUR|Amazon.de', 'the id is the same whether or not another group exists');
  assert.ok(d2.map((f) => f.id).includes('D2:*:2026-10-15:EUR|Amazon.de'), 'and the DE finding keeps that id when an ES group appears');
});
