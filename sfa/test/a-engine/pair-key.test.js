// A description is read together with its amount-type. "Principal" under ItemFees is not a price and "Commission" under ItemPrice is not a referral fee. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, order, commissionOrder } from './redteam/gen.mjs';

test('D5: a real rate step is found; the same rows with Principal under the wrong amount-type give no D5 (the pair is the key)', () => {
  const rows = []; for (let i = 0; i < 14; i++) rows.push(...commissionOrder(i, 3 + i, 'S1', 20, i < 7 ? 0.08 : 0.15));
  assert.ok(runAudit({ settlements: [tsv(rows)] }).findings.some((f) => f.rule === 'D5'), 'control: the step is found when the pair is right');
  const wrong = rows.map((x) => (x['amount-description'] === 'Principal' ? { ...x, 'amount-type': 'ItemFees' } : x));
  assert.ok(!runAudit({ settlements: [tsv(wrong)] }).findings.some((f) => f.rule === 'D5'));
});
test('FBAWeightBasedFee under ItemFees is a fulfilment fee line and is checked by D1; under another amount-type it is not', () => {
  const rep = (n, v) => Array(n).fill(v); const fees = [...rep(6, 3), ...rep(8, 4)];
  const mk = (type) => tsv(fees.flatMap((f, k) => order(k, 4 + k, 'S1', f, 1, { desc: 'FBAWeightBasedFee' }).map((r) => (r['amount-description'] === 'FBAWeightBasedFee' ? { ...r, 'amount-type': type } : r))));
  assert.ok(runAudit({ settlements: [mk('ItemFees')] }).findings.some((f) => f.rule === 'D1'));
  assert.ok(!runAudit({ settlements: [mk('ItemPrice')] }).findings.some((f) => f.rule === 'D1'));
});

test('a file with no currency column: the figure is held for the blank key (HELD_MISSING_KEY), is in no total, and the word "null" is printed nowhere', () => {
  const rep = (n, v) => Array(n).fill(v); const fees = [...rep(6, 3), ...rep(8, 4)];
  const base = tsv(fees.flatMap((f, k) => order(k, 4 + k, 'S1', f)));
  const L = base.split('\n'), ci = L[0].split('\t').indexOf('currency');
  const s = L.map((l) => { const c = l.split('\t'); c.splice(ci, 1); return c.join('\t'); }).join('\n');
  const r = runAudit({ settlements: [s] }); const d1 = r.findings.find((f) => f.rule === 'D1');
  assert.ok(d1, 'the step is still reported');
  assert.equal(d1.claimState, 'held_missing_key'); assert.equal(d1.claimable, false); assert.equal(d1.currency, null);
  assert.ok(d1.reasons.some((x) => x.code === 'HELD_MISSING_KEY'));
  assert.ok(d1.reasons.some((x) => /currency the file leaves blank/.test(x.text)), 'the sentence names the blank currency');
  assert.deepEqual(r.totalsByCurrency, {});
  assert.ok(!/\bnull\b/.test(d1.formula + d1.title + d1.id), 'no "null" in seller-facing text');
});
