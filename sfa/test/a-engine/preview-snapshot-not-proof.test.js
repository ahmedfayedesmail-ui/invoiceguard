// A Fee Preview is a current snapshot with no period. Its presence for a SKU is not evidence that a past fee was wrong.
// It supplies the item's measurements for a claim. When its expected per-unit fee is at or above the level the file shows after a fee step, the step agrees with the current Fee Preview, so the finding stays in needs review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const US = { cur: 'USD', mk: 'Amazon.com' };
const file = (desc) => tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'SKU1', 0, 1, 1, desc ? { desc } : {}), US);
const HDR = 'sku\tamazon-store\tlongest-side\tmedian-side\tshortest-side\tunit-of-dimension\titem-package-weight\tunit-of-weight\tcurrency\texpected-domestic-fulfilment-fee-per-unit\n';
const prev = (fee) => HDR + `SKU1\tAmazon.com\t10\t8\t4\tinches\t1\tpounds\tUSD\t${fee}\n`;
const d1 = (r) => r.findings.find((f) => f.rule === 'D1');

test('Fee Preview expects less than the new level: the fee-step finding is claimable on the US route (unchanged)', () => {
  const r = runAudit({ settlements: [file()], feePreview: prev('3.00') }); assert.equal(d1(r).claimState, 'claimable'); assert.equal(r.totals.byCurrency.USD.claimable.minor, 400);
});
for (const fee of ['3.50', '4.00']) test(`Fee Preview expects ${fee}, the same as or more than the new level: needs review, nothing claimable, the reason says so`, () => {
  const r = runAudit({ settlements: [file()], feePreview: prev(fee) }); const f = d1(r);
  assert.equal(f.claimState, 'needs_review'); assert.equal(f.claimable, false);
  assert.equal(r.totals.byCurrency.USD.claimable.minor, 0); assert.equal(r.totals.byCurrency.USD.needsReview.minor, 400);
  assert.ok(f.reasons.some((x) => /Fee Preview/.test(x.text) && /snapshot|current/i.test(x.text)), JSON.stringify(f.reasons));
});
test('Fee Preview without an expected fee column gives measurements only: it cannot back the level, so the step stays in needs review', () => {
  const noFee = prev('3.50').split('\n').map((l) => l.split('\t').slice(0, 9).join('\t')).join('\n');
  const r = runAudit({ settlements: [file()], feePreview: noFee }); const f = d1(r);
  assert.equal(f.claimState, 'needs_review'); assert.equal(r.totals.byCurrency.USD.claimable.minor, 0);
  assert.ok(f.reasons.some((x) => /no expected fee/i.test(x.text)), JSON.stringify(f.reasons));
});
test('a Fee Preview row for another SKU never releases or holds the finding', () => {
  const other = prev('3.50').replace('SKU1', 'OTHER'); const f = d1(runAudit({ settlements: [file()], feePreview: other }));
  assert.equal(f.claimState, 'needs_review'); assert.ok(f.reasons.some((x) => x.code === 'HELD_CLAIM_REPORT_MISSING'));
});
for (const bad of ['', 'n/a', 'abc']) test(`Fee Preview has the expected fee column but this row's value is unreadable ("${bad}"): the finding stays in needs review`, () => {
  const r = runAudit({ settlements: [file()], feePreview: prev(bad) }); const f = d1(r);
  assert.equal(f.claimState, 'needs_review'); assert.equal(r.totals.byCurrency.USD.claimable.minor, 0);
  assert.ok(f.reasons.some((x) => /could not read/i.test(x.text) && /Fee Preview/.test(x.text)), JSON.stringify(f.reasons));
});
