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
