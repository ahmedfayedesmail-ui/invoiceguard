// A description is read together with its amount-type. "Principal" under ItemFees is not a price and "Commission" under ItemPrice is not a referral fee. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, order } from './redteam/gen.mjs';

test('D5 does not read a Principal line under the wrong amount-type as a price, or a Commission line under the wrong one as a referral fee', () => {
  const rows = []; for (let i = 0; i < 8; i++) { const o = order(i, 4 + i, 'S1', 3); rows.push(...o.map((r) => (r['amount-description'] === 'Principal' ? { ...r, 'amount-type': 'ItemFees' } : r))); rows.push({ ...o[0], 'amount-type': 'ItemPrice', 'amount-description': 'Commission', amount: '-3.00' }); }
  const r = runAudit({ settlements: [tsv(rows)] });
  assert.equal(r.findings.filter((f) => f.rule === 'D5').length, 0);
});
test('FBAWeightBasedFee under ItemFees is a fulfilment fee line and is checked by D1; under another amount-type it is not', () => {
  const rep = (n, v) => Array(n).fill(v); const fees = [...rep(6, 3), ...rep(8, 4)];
  const mk = (type) => tsv(fees.flatMap((f, k) => order(k, 4 + k, 'S1', f, 1, { desc: 'FBAWeightBasedFee' }).map((r) => (r['amount-description'] === 'FBAWeightBasedFee' ? { ...r, 'amount-type': type } : r))));
  assert.ok(runAudit({ settlements: [mk('ItemFees')] }).findings.some((f) => f.rule === 'D1'));
  assert.ok(!runAudit({ settlements: [mk('ItemPrice')] }).findings.some((f) => f.rule === 'D1'));
});
