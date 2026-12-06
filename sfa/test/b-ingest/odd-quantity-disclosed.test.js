import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Synthetic (HC-LOC-027, HC-NEG-007). A quantity that is not a whole positive number (1.5, -1) on a fee line is counted and the seller is told. Blank quantities are not counted here.
const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 800 }] });
const withQty = (val) => { let done = false; return g.files.map((t) => { const L = t.split('\n'); const h = L[0].split('\t'); const qi = h.indexOf('quantity-purchased'); return L.map((ln) => { if (!done && ln.includes('SYN-SKU-002') && ln.includes('FBAPerUnitFulfillmentFee')) { const c = ln.split('\t'); if (/^\d+$/.test(c[qi] ?? '')) { c[qi] = val; done = true; return c.join('\t'); } } return ln; }).join('\n'); }); };
for (const v of ['1.5', '-1']) test(`B quantity "${v}" on a fee line is disclosed`, () => {
  const r = runAudit({ settlements: withQty(v) });
  assert.ok(r.health.dataQuality.some((x) => /quantity/.test(x) && /not a whole/.test(x)), 'disclosed');
  assert.ok(!runAudit({ settlements: g.files }).health.dataQuality.some((x) => /not a whole/.test(x)));
});
