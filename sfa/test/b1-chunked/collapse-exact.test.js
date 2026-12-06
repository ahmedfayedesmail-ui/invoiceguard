// C1 F1: duplicate collapse must be decided on the exact raw text. A hash only narrows candidates; a collision must never drop a row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlementStream, parseSettlement } from '../../src/index.js';
const H = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const line = (o) => H.map((h) => o[h] ?? '').join('\t');
const rowOf = (order, amount, extra = {}) => line({ 'settlement-id': '111', 'transaction-type': 'Order', 'order-id': order, 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount, 'posted-date': '2026-09-04', 'order-item-code': '1', sku: 'S1', 'quantity-purchased': '1', currency: 'EUR', ...extra });
const summary = (total) => line({ 'settlement-id': '111', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-30', 'total-amount': total, currency: 'EUR' });
const file = (rows, total) => [H.join('\t'), summary(total), ...rows].join('\n') + '\n';
const strip = (r) => r.reconcile.map((x) => `${x.settlementId}:${x.status}:${x.actual}:${x.collapsed ?? ''}`);
const refOf = (t) => parseSettlement(t);

test('B1 F1: two different rows with the same hash are NOT collapsed (reference says mismatch)', async () => {
  const t = file([rowOf('A-1', '-10.00'), rowOf('B-2', '-20.00')], '-10.00');
  const ref = refOf(t); assert.equal(ref.reconcile[0].status, 'mismatch');
  const s = await parseSettlementStream(t, { __hash: () => 7 }); assert.equal(s.ok, true);
  assert.deepEqual(strip(s), strip(ref)); assert.equal(s.rows.length, ref.rows.length); assert.equal(s.stats.collapsedDuplicates, ref.stats.collapsedDuplicates);
});
test('B1 F1: a true duplicate hidden behind a colliding different row is still collapsed (reference semantics)', async () => {
  const dup = rowOf('B-2', '-20.00'); const t = file([rowOf('A-1', '-10.00'), dup, dup], '-30.00');
  const ref = refOf(t); assert.equal(ref.reconcile[0].status, 'ok_after_duplicate_collapse');
  const s = await parseSettlementStream(t, { __hash: () => 7 });
  assert.deepEqual(strip(s), strip(ref)); assert.equal(s.rows.length, ref.rows.length); assert.equal(s.stats.collapsedDuplicates, 1);
});
test('B1 F1: real hash, true duplicates still collapse and equal the reference', async () => {
  const dup = rowOf('B-2', '-20.00'); const t = file([rowOf('A-1', '-10.00'), dup, dup], '-30.00');
  const ref = refOf(t); const s = await parseSettlementStream(t); assert.deepEqual(strip(s), strip(ref)); assert.equal(s.rows.length, ref.rows.length);
});

test('B1 F1: 40 seeded random files with forced colliding hashes equal the reference (rows kept, reconcile, collapsed count)', async () => {
  let seed = 12345; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  for (let f = 0; f < 40; f++) {
    const pool = []; for (let i = 0; i < 6; i++) pool.push({ order: 'O-' + i, amt: -(1 + rnd(9)) }); const rows = []; let distinctSum = 0, allSum = 0; const seenK = new Set();
    for (let i = 0; i < 30; i++) { const p = pool[rnd(pool.length)]; rows.push(rowOf(p.order, p.amt.toFixed(2))); allSum += p.amt; if (!seenK.has(p.order + p.amt)) { seenK.add(p.order + p.amt); distinctSum += p.amt; } }
    const total = [distinctSum, allSum, distinctSum + 1][f % 3].toFixed(2); const t = file(rows, total); const ref = refOf(t);
    for (const h of [undefined, () => 1, (s) => s.length % 3, (s) => s.charCodeAt(s.length - 9) % 2]) {
      const s = await parseSettlementStream(t, h ? { __hash: h } : {}); assert.equal(s.ok, true, 'file ' + f);
      assert.deepEqual(strip(s), strip(ref), 'file ' + f); assert.equal(s.rows.length, ref.rows.length, 'file ' + f); assert.deepEqual(s.rows.map((r) => r.line), ref.rows.map((r) => r.line), 'file ' + f);
    }
  }
});
