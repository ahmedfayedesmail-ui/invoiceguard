import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { generate } from '../../gen/generate.js';
test('A D8 title says the same values in the fields compared, never "every field identical"', () => {
  const g = generate({ seed: 5, refundRate: 0, faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 10 }] });
  const r = runAudit({ settlements: g.files });
  const d8 = r.findings.filter((f) => f.rule === 'D8');
  assert.ok(d8.length > 0, 'a D8 finding exists');
  for (const f of d8) { assert.match(f.title, /with the same values in the fields compared$/); assert.ok(!/every field/i.test(f.title)); }
});
