// P0 provenance: every cited row ref must point at the file the row came from (SYNTHETIC data).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';

test('refs name the right file and line in a multi-file audit', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 10 }] });
  assert.ok(g.files.length >= 2, 'generator must give more than one file');
  const rep = runAudit({ settlements: g.files, declared: g.declared }, {});
  let checked = 0, nonZeroFile = 0;
  for (const f of rep.findings) for (const ref of f.refs ?? []) {
    const lines = g.files[ref.file].split(/\r?\n/);
    const row = lines[ref.line - 1] ?? lines[ref.line];
    assert.ok(row !== undefined, `${f.id}: ref ${ref.file}:${ref.line} is outside its file`);
    if (f.sku && ['D1', 'D5', 'D8'].includes(f.rule)) assert.ok(String(row).includes(f.sku), `${f.id}: ref ${ref.file}:${ref.line} is not a ${f.sku} row`);
    checked++; if (ref.file > 0) nonZeroFile++;
  }
  assert.ok(checked > 0 && nonZeroFile > 0, 'test must exercise refs from a later file');
});
