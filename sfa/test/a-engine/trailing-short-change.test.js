import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
const run = (faults) => runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults }).files });
// Synthetic. A fee change on the last 2 lines of a series (fewer than 3, no return to the old level) was silent: no finding, no note, no unchecked entry.
test('A a fee change on only the last 2 lines is listed as not checked, with what is missing, and is never flagged or claimable', () => {
  const none = run([]);
  assert.ok(!none.unchecked.some((u) => /last 2 lines/.test(u.reason)), 'no entry without a change');
  const r = run([{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 52, newFee: 800 }]);
  const u = r.unchecked.find((x) => x.rule === 'D1' && x.sku === 'SYN-SKU-002' && /last 2 lines/.test(x.reason));
  assert.ok(u, 'an unchecked entry names the SKU and the two lines');
  assert.match(u.whatWouldUnlockIt, /more/i);
  assert.ok(!r.findings.some((f) => f.sku === 'SYN-SKU-002' && f.rule === 'D1'), 'never a finding');
});
