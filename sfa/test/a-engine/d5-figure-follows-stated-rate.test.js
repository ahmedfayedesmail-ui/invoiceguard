// A finding's money must follow from the inputs it states. D5 stated the earlier rate rounded to 2 decimals but priced with the unrounded level, so the evidence bundle refused to build (found by the sim corpus, case 9868).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { buildBundle } from '../../src/report/index.js';
import { sellerCase } from '../../sim/fleet.mjs';

test('sim case 9868: the evidence bundle builds and the D5 figure reproduces from its stated earlier rate', async () => {
  const c = sellerCase(9868); const g = generate(c.config); const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
  const f = r.findings.find((x) => x.rule === 'D5' && x.sku === 'SYN-SKU-004'); assert.ok(f);
  const b = await buildBundle(r, { generatedAt: '2026-12-01T00:00:00Z', sources: g.files.map((text, i) => ({ source: 'settlement', fileName: `s${i + 1}.txt`, text })) });
  assert.ok(b.zip);
});
