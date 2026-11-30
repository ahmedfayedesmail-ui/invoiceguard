// Round 2, 4b: D10 lists a refunded order line where a fee was charged and no refund line for that fee exists.
// Listing only, no amount, and a part-refunded fee must NOT fire (Amazon keeps a refund administration fee).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const PRICE = { 'order-id': '402-0000000-0000001', 'order-item-code': '1', sku: 'SKU-1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '20.00', 'posted-date': '2026-10-05', quantity: 1 };
const FEE = { ...PRICE, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.00' };
const REFUND = { ...PRICE, 'transaction-type': 'Refund', amount: '-20.00' };
const FEE_REFUND = { ...FEE, 'transaction-type': 'Refund', amount: '3.00' };
const FEE_REFUND_PART = { ...FEE, 'transaction-type': 'Refund', amount: '1.00' };
const audit = (rows) => runAudit({ settlements: [tsv(rows)] });
const d10 = (r) => (r.findings ?? []).filter((f) => f.rule === 'D10');

test('a refunded order line with a fee and no fee refund line is listed once, with no amount', () => {
  const r = audit([PRICE, FEE, REFUND]);
  const f = d10(r); assert.equal(f.length, 1, JSON.stringify(r.findings.map((x) => x.rule)));
  assert.match(f[0].title, /no refund line found for this fee on a refunded order; check whether it applies/);
  assert.equal(f[0].money, null); assert.equal(f[0].netAmount, null);
  assert.match(f[0].doesNotProve, /no Amazon source|does not say a refund was owed/i);
});

test('a part-refunded fee does not fire: Amazon keeps the refund administration fee', () => {
  assert.deepEqual(d10(audit([PRICE, FEE, REFUND, FEE_REFUND_PART])), [], 'a partial fee refund is still a fee refund');
});

test('a fully refunded fee does not fire', () => {
  assert.deepEqual(d10(audit([PRICE, FEE, REFUND, FEE_REFUND])), []);
});

test('a file with no refund lines has no D10 finding', () => {
  assert.deepEqual(d10(audit([PRICE, FEE])), []);
});

test('the finding never enters a total, and the report.md line claims no money', async () => {
  const { reportMarkdown } = await import('../../src/export.js');
  const { resolveTotals } = await import('../../src/report/totals.js');
  const r = audit([PRICE, FEE, REFUND]);
  const by = resolveTotals(r).byCurrency?.EUR ?? {};
  for (const k of ['claimable', 'needsReview', 'estimate']) assert.ok(!(by[k]?.minor > 0), k + ' took the D10 figure');
  const md = reportMarkdown(r, {});
  assert.match(md, /no refund line found for this fee on a refunded order/);
  const line = md.split('\n').filter((l) => /refund line found/.test(l)).join(' ');
  assert.doesNotMatch(line, /\bowed\b|you are owed/i);
});

// QA round: unclassifiable refund-ish rows, adjustments and mixed or blank currencies keep D10 quiet and become an unchecked entry.
const unchecked = (r) => (r.unchecked ?? []).filter((u) => u.rule === 'D10');
test('a refund row with a fee-like name we cannot classify keeps D10 quiet and lists the order line as unchecked', () => {
  const r = audit([PRICE, FEE, REFUND, { ...FEE, 'transaction-type': 'Refund', 'amount-description': 'SomeNewFeeName', amount: '3.00' }]);
  assert.deepEqual(d10(r), []); assert.equal(unchecked(r).length, 1, JSON.stringify(r.unchecked));
  assert.match(unchecked(r)[0].reason, /cannot classify/);
});
test('an Adjustment or other-transaction row with a fee on the order line keeps D10 quiet', () => {
  for (const extra of [{ 'transaction-type': 'Adjustment', 'amount-description': 'SomeAdjustment', amount: '3.00' }, { 'transaction-type': 'other-transaction', 'amount-type': 'other-transaction', 'amount-description': 'Odd', amount: '3.00' }]) {
    const r = audit([PRICE, FEE, REFUND, { ...FEE, ...extra }]);
    assert.deepEqual(d10(r), [], JSON.stringify(extra));
  }
});
test('a refund in another currency than the fee, or a blank currency, is unchecked and never a finding', () => {
  for (const cur of ['GBP', '']) {
    const r = audit([{ ...PRICE, currency: 'EUR' }, { ...FEE, currency: 'EUR' }, { ...REFUND, currency: cur }]);
    assert.deepEqual(d10(r), [], 'currency ' + cur); assert.equal(unchecked(r).length, 1, 'currency ' + cur + ' ' + JSON.stringify(r.unchecked));
  }
});
