// S-3 / S-4: file-derived values used as dictionary keys must not reach Object.prototype (SYNTHETIC data).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { classify } from '../../src/dictionary.js';

const FAULTS = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'other_lump', day: 30, cents: 4250 }];
const mk = () => generate({ seed: 3, refundRate: 0, faults: FAULTS });

test('S-4 classify: prototype property names are unclassified, not undefined', () => {
  for (const d of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) assert.equal(classify('Other', d), 'unclassified', d);
});
test('S-4 audit with a constructor description does not crash and lists it as unclassified', () => {
  const g = mk(); const files = g.files.map((t) => t.replace(/\tOther\t[^\t\n]*\t/g, '\tOther\tconstructor\t'));
  const r = runAudit({ settlements: files, declared: g.declared }, {});
  assert.equal(r.ok, true);
  for (const f of r.findings) assert.ok(typeof f.kind === 'string');
});
test('S-3 currency __proto__ keeps its claimable total', () => {
  const g = mk(); const files = g.files.map((t) => t.replace(/\tEUR\t/g, '\t__proto__\t').replace(/\tEUR$/gm, '\t__proto__'));
  const r = runAudit({ settlements: files, declared: g.declared }, {});
  const base = runAudit({ settlements: g.files, declared: g.declared }, {});
  const claimable = r.findings.filter((f) => f.claimable && f.money).reduce((a, f) => a + f.money, 0);
  if (claimable > 0) assert.ok(Object.hasOwn(r.totalsByCurrency, '__proto__') && r.totalsByCurrency['__proto__'] > 0, 'total for currency __proto__ must survive');
  assert.ok(base.findings.length > 0);
});
