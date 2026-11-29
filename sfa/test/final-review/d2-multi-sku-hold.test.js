// Survivor (QA): a finding that spans several SKUs (D2, sku null, skus list) is held when ANY of its SKUs has identical repeated lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const fees = [...rep(3, 6), ...rep(3.5, 8)];
const go = (dupSku) => {
  const rows = ['A', 'B', 'C', 'D'].flatMap((k, i) => run(fees, 'E' + k, i * 20, 1));
  const dup = dupSku ? run(fees, 'E' + dupSku, ['A', 'B', 'C', 'D'].indexOf(dupSku) * 20, 1) : [];
  return runAudit({ settlements: [tsv([...rows, ...dup], { sid: '9001', cur: 'EUR', mk: 'Amazon.es' })] });
};
const d2 = (r) => r.findings.filter((f) => f.rule === 'D2');
test('control: no repeats, the multi-SKU D2 finding has no duplicate-line hold', () => {
  const f = d2(go(null)); assert.equal(f.length, 1); assert.deepEqual(f[0].skus, ['EA', 'EB', 'EC', 'ED']);
  assert.ok(!(f[0].holds ?? []).some((h) => h.dupLines));
});
for (const k of ['A', 'B', 'C', 'D']) test(`identical repeats on SKU E${k} alone hold the whole multi-SKU finding (first, middle and last position)`, () => {
  const f = d2(go(k)); assert.equal(f.length, 1);
  assert.ok((f[0].holds ?? []).some((h) => h.dupLines), 'held through the skus list');
});
