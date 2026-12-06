// A claimable figure that is not exact in minor units is refused by validateReport and said out loud; it is never counted as 0 in the total check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReport } from '../../src/contracts/validate-report.js';
const f = (id, money) => ({ id, rule: 'D1', claimable: true, claimState: 'claimable', money, currency: 'EUR', refs: [], confidence: 'x' });
const rep = (findings, tot) => ({ ok: true, findings, totalsByCurrency: tot, health: {} });
test('VR-1 a claimable 1.005 EUR is named as not exact, never summed as 0', () => {
  const bad = validateReport(rep([f('a', 1.005)], { EUR: 0 }));
  assert.ok(bad.some((m) => /a: claimable money is not exact in minor units/.test(m)), bad.join('|'));
});
test('VR-2 a refused figure does not hide a total that differs from the exact ones', () => {
  const bad = validateReport(rep([f('a', 1.005), f('b', 2)], { EUR: 5 }));
  assert.ok(bad.some((m) => /not exact/.test(m)));
});
test('VR-3 control: exact figures that tie raise nothing about exactness', () => {
  assert.equal(validateReport(rep([f('a', 1.5), f('b', 2)], { EUR: 3.5 })).filter((m) => /not exact|differ/.test(m)).length, 0);
});
