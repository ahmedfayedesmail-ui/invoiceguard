import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { resolveTotals, filingSplitMismatches } from '../../src/report/totals.js';
const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test' };
test('A a D6 finding built on a seller-entered rate is estimate_only, never claimable, and the filing split still adds up', () => {
  const g = generate({ seed: 15, faults: [{ kind: 'surcharge', day: 15, inputRatePct: 3.5, chargedRatePct: 4.1 }] });
  const r = runAudit({ settlements: g.files, surcharge: SUR });
  const d6 = r.findings.filter((f) => f.rule === 'D6');
  assert.ok(d6.length >= 3, 'D6 findings exist');
  for (const f of d6) {
    assert.equal(f.claimState, 'estimate_only'); assert.equal(f.claimable, false); assert.equal(f.money, null); assert.ok(f.extraMoney > 0);
    assert.ok(f.reasons.some((x) => x.code === 'ESTIMATE_ONLY' && /rate entered by the seller, not verified/.test(x.text)));
    assert.equal(f.confidence, 'depends on your inputs');
  }
  const t = resolveTotals(r);
  for (const b of Object.values(t.byCurrency)) assert.equal(b.claimable.minor, 0, 'no seller-rate money in claimable');
  assert.deepEqual(filingSplitMismatches(t), []);
  // with a real fee step in the same run the claimable total is non-zero and still excludes every D6 figure
  const g2 = generate({ seed: 15, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'surcharge', day: 15, inputRatePct: 3.5, chargedRatePct: 4.1 }], marketplace: 'Amazon.com (SYNTHETIC)', currency: 'USD' });
  const r2 = runAudit({ settlements: g2.files, feePreview: g2.feePreview, surcharge: SUR }); const t2 = resolveTotals(r2);
  const claimMinor = Object.values(t2.byCurrency).reduce((a, b) => a + b.claimable.minor, 0);
  assert.ok(claimMinor > 0, 'a real step is still claimable');
  assert.equal(claimMinor, Math.round(100 * r2.findings.filter((f) => f.claimState === 'claimable').reduce((a, f) => a + f.money, 0)));
  assert.ok(r2.findings.some((f) => f.rule === 'D6')); assert.ok(r2.findings.filter((f) => f.rule === 'D6').every((f) => f.claimState === 'estimate_only'));
  assert.deepEqual(filingSplitMismatches(t2), []);
});
