// The branch that runs on every real file: a settlement row carries no dimensions and no weight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupOversizeFee as L } from '../../src/oversize/lookup.js';

const noFee = (r) => { assert.equal(r.status, 'not_auditable'); assert.equal(r.fee, null); assert.equal(r.range, null); assert.deepEqual(r.readings, []); assert.ok(!('conditional' in r)); };

test('S1 a settlement-shaped input with no dimensions and no weight is not auditable, with no fee, no range and no zero', () => {
  const row = { store: 'ES', chargeDate: '2026-11-10', sku: 'SYN-SKU-1', amount: -12.5, description: 'FBA fulfilment fee', category: 'not_selected' };
  for (const input of [row, { ...row, sidesCm: null, unitWeightKg: null }, { ...row, sidesCm: undefined, unitWeightKg: undefined }, { ...row, category: undefined }, { ...row, store: 'UK' }, { ...row, store: 'DE', program: 'CEP' }, { store: 'FR', chargeDate: '2026-11-10' }]) {
    const r = L(input); noFee(r);
    assert.deepEqual(r.reasons.map((x) => x.code), ['ITEM_SIZE_UNKNOWN'], JSON.stringify(input));
    assert.match(r.reasons[0].text, /settlement file does not carry/);
  }
});
test('S2 a placeholder in place of the missing size is refused, not priced', () => {
  const ok = { store: 'ES', chargeDate: '2026-11-10', category: 'selected' };
  for (const p of [{ sidesCm: [0, 0, 0], unitWeightKg: 0 }, { sidesCm: [], unitWeightKg: 0.3 }, { sidesCm: [30, 20, 5] }, { unitWeightKg: 0.3 }, { sidesCm: ['', '', ''], unitWeightKg: '' }, { sidesCm: [null, null, null], unitWeightKg: 0.3 }]) {
    const r = L({ ...ok, ...p }); noFee(r);
    assert.equal(r.reasons[0].code, 'INPUT_INVALID', JSON.stringify(p));
  }
});
test('S3 with the size supplied the same row does compute, so the refusal above is about the missing size and nothing else', () => {
  const r = L({ store: 'ES', chargeDate: '2026-11-10', category: 'selected', sidesCm: [30, 20, 5], unitWeightKg: 0.3 });
  assert.equal(r.status, 'computed'); assert.equal(r.fee.minor, 363);
});

test('S4 GIRTH_CONTRADICTION is unreachable without a full size: missing or partial size stops at ITEM_SIZE_UNKNOWN or INPUT_INVALID, and the two outputs differ in shape', () => {
  const row = { store: 'UK', chargeDate: '2026-11-10', category: 'not_selected' };
  for (const extra of [{}, { sidesCm: null }, { unitWeightKg: undefined }, { sku: 'X', amount: -5 }]) {
    const r = L({ ...row, ...extra }); noFee(r);
    assert.equal(r.reasons[0].code, 'ITEM_SIZE_UNKNOWN'); assert.ok(!r.reasons.some((x) => x.code === 'GIRTH_CONTRADICTION'));
    for (const k of ['tier', 'alternativeTier', 'inputs']) assert.ok(!(k in r), k);
  }
  for (const extra of [{ unitWeightKg: 20 }, { sidesCm: [150, 60, 60] }, { sidesCm: [150, 60], unitWeightKg: 20 }, { sidesCm: [150, 60, 'x'], unitWeightKg: 20 }]) {
    const r = L({ ...row, ...extra }); noFee(r);
    assert.equal(r.reasons[0].code, 'INPUT_INVALID'); assert.ok(!r.reasons.some((x) => x.code === 'GIRTH_CONTRADICTION'));
  }
  // with a full size the same store and date does reach the hold, and that output carries the size, both tiers and readings
  const h = L({ ...row, sidesCm: [150, 60, 60], unitWeightKg: 20 });
  assert.equal(h.status, 'held_conflict'); assert.equal(h.reasons[0].code, 'GIRTH_CONTRADICTION');
  assert.deepEqual(h.inputs.sortedSidesCm, ['150', '60', '60']); assert.equal(h.alternativeTier, 'Special oversize'); assert.ok(h.readings.length >= 2);
});
