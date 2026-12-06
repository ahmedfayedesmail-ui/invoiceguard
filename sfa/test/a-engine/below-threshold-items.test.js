import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { coverageLines } from '../../src/report/coverage.js';
// Synthetic. A fee change below the step threshold is listed per SKU with its old and new level, with no money and never a finding.
test('A below-threshold series name the SKU and the two levels, carry no money, and are never findings', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 410 }] });
  const r = runAudit({ settlements: g.files });
  const b = r.health.coverage.belowThreshold;
  assert.ok(Array.isArray(b.items) && b.items.length === 1, 'one item');
  const it = b.items[0];
  assert.equal(it.sku, 'SYN-SKU-002'); assert.equal(it.currency, 'EUR'); assert.equal(it.from, 3.95); assert.equal(it.to, 4.1);
  assert.ok(!('money' in it) && !('claimable' in it));
  assert.ok(!r.findings.some((f) => f.sku === 'SYN-SKU-002' && /^D[14]$/.test(f.rule)));
  const line = coverageLines({ coverage: { filesRead: 1, rowsRead: 5, belowThreshold: { ...b, byCurrency: [{ currency: 'EUR', series: 1 }].reduce((a, x) => ({ ...a, [x.currency]: { series: x.series } }), {}) } } }, null).find((l) => l.includes('below the step threshold'));
  assert.match(line, /SYN-SKU-002/); assert.match(line, /3\.95/); assert.match(line, /4\.1/);
});
