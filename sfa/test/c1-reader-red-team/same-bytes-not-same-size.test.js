// A chunked read must say "the same file twice" only for the same content, never for two different files that happen to be the same size.
// Found by audit-differential (same_order_two_files, HC-DUP-027, HC-OVR-004): the chunked path handed the engine a byte COUNT where the string path hands text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit, runAuditStream, chunksFromBytes, SETTLEMENT_COLUMNS as H } from '../../src/index.js';
const mk = (o) => H.map((c) => o[c] ?? '').join('\t');
const row = (sid, id, amt) => mk({ 'settlement-id': sid, currency: 'EUR', 'marketplace-name': 'Amazon.es', 'transaction-type': 'Order', 'order-id': id, 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: amt, 'posted-date': '2026-01-02', sku: 'SKU-1', 'quantity-purchased': '1', 'order-item-code': id });
const sum = (sid, total) => mk({ 'settlement-id': sid, 'settlement-start-date': '2026-01-01 00:00:00 UTC', 'settlement-end-date': '2026-01-15 00:00:00 UTC', 'deposit-date': '2026-01-15 00:00:00 UTC', 'total-amount': total, currency: 'EUR' });
const file = (sid, rows, total) => [H.join('\t'), sum(sid, total), ...rows].join('\n') + '\n';
const enc = (t) => new TextEncoder().encode(t);
const viaString = (a, b) => runAudit({ settlements: [a, b] });
const viaStream = (a, b, sz) => runAuditStream({ settlementSources: [a, b].map((t) => ({ name: '', source: chunksFromBytes(enc(t), sz) })) });

test('SB-1 two different files of the same size that share an order are NOT refused as the same file, on either path', async () => {
  const shared = ['404-1', '404-2', '404-3', '404-4'];
  const a = file('S1', [...shared, '404-5'].map((id) => row('S1', id, '-3,10')), '-15,50');
  const b = file('S2', [...shared, '404-9'].map((id) => row('S2', id, '-3,10')), '-15,50');
  assert.equal(enc(a).length, enc(b).length, 'the fixture is two different files of one size'); assert.notEqual(a, b);
  const s = viaString(a, b); assert.notEqual(s.error, 'DUPLICATE_UPLOAD');
  for (const sz of [7, 97, 1 << 20]) { const t = await viaStream(a, b, sz); assert.notEqual(t.error, 'DUPLICATE_UPLOAD', 'chunk ' + sz); assert.equal(t.ok, s.ok, 'chunk ' + sz); }
});
test('SB-2 the same file twice is refused on both paths, for every chunk size', async () => {
  const a = file('S1', [row('S1', '404-1', '-3,10'), row('S1', '404-2', '-3,10'), row('S1', '404-3', '-3,10')], '-9,30');
  assert.equal(viaString(a, a).error, 'DUPLICATE_UPLOAD');
  for (const sz of [7, 97, 1 << 20]) assert.equal((await viaStream(a, a, sz)).error, 'DUPLICATE_UPLOAD', 'chunk ' + sz);
});
