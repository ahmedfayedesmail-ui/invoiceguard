// The sentence "N exact repeated lines were counted once, because only then do the lines add up to the stated total" is about a person's money.
// It may appear only when the report's own total shows the repeat once. If the total shows the repeat twice, the repeat is kept and the sentence is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, parseSettlementStream } from '../../src/index.js';
import { settlementChecks } from '../../src/report/settlement-check.js';
const H = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-code', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const line = (o) => H.map((h) => o[h] ?? '').join('\t');
const row = (order, amount) => line({ 'settlement-id': '111', 'transaction-type': 'Order', 'order-id': order, 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount, 'posted-date': '2026-09-04', 'order-item-code': '1', sku: 'S1', 'quantity-purchased': '1', currency: 'EUR' });
const summary = (total) => line({ 'settlement-id': '111', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-30', 'total-amount': total, currency: 'EUR' });
const file = (rows, total) => [H.join('\t'), summary(total), ...rows].join('\n') + '\n';
const dup = row('B-2', '-20.00'), other = row('A-1', '-10.00');
const SENTENCE = /exact repeated lines? (?:was|were) counted once/;
const sentences = async (t) => (await settlementChecks({ files: [{ text: t }] })).flatMap((c) => c.checks.map((k) => k.text ?? k.sentence ?? JSON.stringify(k)));

test('RS-1 the total shows the repeat twice: both lines are kept, nothing collapsed, no sentence', async () => {
  const t = file([other, dup, dup], '-50.00');
  for (const p of [parseSettlement(t), await parseSettlementStream(t)]) {
    assert.equal(p.stats.collapsedDuplicates, 0); assert.equal(p.rows.length, 3); assert.equal(p.reconcile[0].status, 'ok');
  }
  assert.equal((await sentences(t)).some((s) => SENTENCE.test(s)), false);
});
test('RS-2 the total shows the repeat once: the repeat is collapsed and the sentence appears with its count', async () => {
  const t = file([other, dup, dup], '-30.00');
  for (const p of [parseSettlement(t), await parseSettlementStream(t)]) {
    assert.equal(p.stats.collapsedDuplicates, 1); assert.equal(p.rows.length, 2); assert.equal(p.reconcile[0].status, 'ok_after_duplicate_collapse');
  }
  const s = await sentences(t); assert.ok(s.some((x) => /^1 exact repeated line was counted once/.test(x)), s.join(' | '));
});
test('RS-3 the total matches neither reading: nothing is collapsed, it is a mismatch, no sentence', async () => {
  const t = file([other, dup, dup], '-40.00');
  for (const p of [parseSettlement(t), await parseSettlementStream(t)]) {
    assert.equal(p.stats.collapsedDuplicates, 0); assert.equal(p.rows.length, 3); assert.equal(p.reconcile[0].status, 'mismatch');
  }
  assert.equal((await sentences(t)).some((s) => SENTENCE.test(s)), false);
});
test('RS-4 no readable total: nothing is collapsed and no sentence', async () => {
  const t = file([other, dup, dup], '');
  const p = parseSettlement(t); assert.equal(p.stats.collapsedDuplicates, 0); assert.equal(p.rows.length, 3);
  assert.equal((await sentences(t)).some((s) => SENTENCE.test(s)), false);
});
test('RS-5 three copies where the total shows two: neither reading fits, all three kept, no sentence', async () => {
  const t = file([other, dup, dup, dup], '-50.00');
  const p = parseSettlement(t); assert.equal(p.stats.collapsedDuplicates, 0); assert.equal(p.rows.length, 4); assert.equal(p.reconcile[0].status, 'mismatch');
  assert.equal((await sentences(t)).some((s) => SENTENCE.test(s)), false);
});
