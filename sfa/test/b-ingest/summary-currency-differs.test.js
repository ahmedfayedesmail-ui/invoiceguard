import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Synthetic (HC-CUR-002). A settlement whose summary row names one currency while its detail rows name another does not add up in any one currency: the file is held, not claimable.
test('B summary currency differs from the detail rows: held as unreliable, nothing claimable, seller told', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 800 }] });
  const files = g.files.map((t, i) => (i === 1 ? t.split('\n').map((ln) => (/^SYN-SET-\d+\t[^\t]*\t[^\t]*\t[^\t]*\t-?\d/.test(ln) ? ln.replace('\tEUR\t', '\tUSD\t') : ln)).join('\n') : t));
  assert.notEqual(files[1], g.files[1]);
  const r = runAudit({ settlements: files });
  assert.ok(!r.findings.some((f) => f.claimable), 'nothing claimable');
  assert.ok(r.health.files.some((f) => (f.reconcile ?? []).some((x) => x.status === 'mismatch' && /currency/.test(x.reason ?? ''))), 'the reconcile result names the currency difference');
  assert.ok(r.health.dataQuality.some((x) => /currency/i.test(x)), 'disclosed');
});
