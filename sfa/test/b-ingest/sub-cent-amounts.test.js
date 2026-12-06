import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Synthetic (HC-LOC-018). An amount written with more than 2 decimals is read to the cent, so the money follows the rows the file total adds up to, and the seller is told.
const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 800 }];
const d1 = (r) => r.findings.find((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002');
test('B amounts such as -8.0049 are read to the cent and disclosed', () => {
  const g = generate({ seed: 7, refundRate: 0, faults });
  const plain = runAudit({ settlements: g.files });
  const edited = g.files.map((t) => t.split('\n').map((ln) => (ln.includes('SYN-SKU-002') && ln.includes('FBAPerUnitFulfillmentFee') ? ln.replace('\t-8.00\t', '\t-8.0049\t') : ln)).join('\n'));
  assert.notEqual(edited.join('\n'), g.files.join('\n'), 'the edit changed the file');
  const r = runAudit({ settlements: edited });
  assert.equal(d1(r).money, d1(plain).money, 'money equals the cent-rounded rows');
  assert.ok(r.health.dataQuality.some((x) => /more decimal places than their currency's smallest unit/.test(x)), 'disclosed');
  assert.ok(!plain.health.dataQuality.some((x) => /more decimal places than their currency's smallest unit/.test(x)));
});
