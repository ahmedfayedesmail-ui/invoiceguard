import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Synthetic. A referral rate that goes DOWN is explained, never an overcharge finding and never claimable.
const base = generate({ seed: 7, refundRate: 0, faults: [] });
test('D5 a referral rate going down gives no finding and no money, only an explained line', () => {
  const r = runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-002', day: 20, rate: 8 }] }).files });
  assert.ok(!r.findings.some((f) => f.rule === 'D5'), 'no D5 finding for a drop');
  assert.ok(r.explained.some((e) => e.rule === 'D5' && /went down/.test(e.text) && e.sku === 'SYN-SKU-002'), 'listed as explained');
  assert.ok(!r.findings.some((f) => f.claimable));
  assert.ok(base.files.length > 0);
});
