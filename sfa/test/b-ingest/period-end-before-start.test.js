import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Synthetic (HC-OVR-005). A settlement whose end date is before its start date has no usable period: held as not adding up, with the reason in the seller note.
test('B period end before period start holds the file and says why', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 800 }] });
  const files = g.files.map((t, i) => (i === 1 ? t.split('\n').map((ln) => { const c = ln.split('\t'); if (/^SYN-SET-\d+$/.test(c[0]) && /^-?\d/.test(c[4] ?? '')) { const x = c[1]; c[1] = c[2]; c[2] = x; } return c.join('\t'); }).join('\n') : t));
  assert.notEqual(files[1], g.files[1]);
  const r = runAudit({ settlements: files });
  assert.ok(r.health.files.some((f) => (f.reconcile ?? []).some((x) => x.status === 'mismatch' && /period/.test(x.reason ?? ''))), 'reconcile names the period');
  assert.ok(r.health.dataQuality.some((x) => /period/i.test(x)), 'disclosed');
});
