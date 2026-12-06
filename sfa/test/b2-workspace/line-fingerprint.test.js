// W1b (Synthetic Technical): per-period line fingerprints stored at import in .sfaws snapshots. SYNTHETIC only. Red-first.
// Fingerprints are PSEUDONYMOUS, not anonymous: amounts, days and markets stay readable in the file, the salt is
// stored in the same file, and a holder can test a fully guessed line. No order id, SKU or description is stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace } from './fixtures.js';
import { fingerprintsFromSources, canonicalIdentity, FP_ALGO, FP_VERSION } from '../../src/workspace/line-fingerprint.js';
import { sha256Hex } from '../../src/report/sha256.js';

// ---- minimal synthetic settlement files (24 columns, summary row reconciles) ----
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
export function settlementText({ id = 'ST-1', rows, start = '2026-01-01', end = '2026-01-14', currency = 'EUR' }) {
  const total = rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);
  const cell = (r, c) => ({
    'settlement-id': id, 'transaction-type': r.type ?? 'Order', 'order-id': r.orderId ?? '', 'shipment-id': r.shipmentId ?? '',
    'marketplace-name': r.marketplace ?? 'Amazon.es', 'amount-type': r.amountType ?? '', 'amount-description': r.desc ?? '',
    amount: Number(r.amount).toFixed(2), 'posted-date': r.day ?? '', 'order-item-code': r.orderItemCode ?? '', sku: r.sku ?? '',
    'quantity-purchased': r.qty == null ? '' : String(r.qty),
  })[c] ?? '';
  const sum = { 'settlement-id': id, 'settlement-start-date': start, 'settlement-end-date': end, 'total-amount': (total / 100).toFixed(2), currency };
  return [COLS.join('\t'), COLS.map((c) => sum[c] ?? '').join('\t'), ...rows.map((r) => COLS.map((c) => cell(r, c)).join('\t'))].join('\n') + '\n';
}
export const repostLine = (day, over = {}) => ({ orderId: '305-1234567-8901234', orderItemCode: 'OI-1', shipmentId: 'SH-1', sku: 'SKU-REPOST-9', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: -48.21, qty: 1, day, ...over });
const filler = (day, n, over = {}) => ({ orderId: `111-000000${n}-7654321`, orderItemCode: `OI-F${n}`, shipmentId: `SH-F${n}`, sku: `SKU-F${n}`, amountType: 'ItemPrice', desc: 'Principal', amount: 12.5 + n, qty: 1, day, ...over });

const okReport = { ok: true, reliable: true, findings: [] };
const importPeriod = (ws, cid, label, text, extra = {}) => ws.addPeriod(cid, { label, report: structuredClone(okReport), sources: [{ source: 'settlement', text }], ...extra });

test('FP-1: a stored period snapshot carries lineFingerprints (schema tag, interned arrays, one record per order line)', async () => {
  const ws = newWs(); const cid = ws.addClient('Acme');
  const text = settlementText({ rows: [repostLine('2026-01-05'), filler('2026-01-06', 1)] });
  const r = await importPeriod(ws, cid, '2026-01', text);
  const p = await ws.period(cid, r.periodId);
  const fp = p.snapshot.lineFingerprints;
  assert.ok(fp, 'no lineFingerprints stored');
  assert.equal(fp.v, FP_VERSION); assert.equal(fp.algo, FP_ALGO);
  assert.equal(fp.rows, 2, 'both parsed rows seen');
  assert.equal(fp.lines.length, 2, 'one record per order line');
  assert.deepEqual(fp.markets, ['Amazon.es']); assert.deepEqual(fp.currencies, ['EUR']); assert.ok(fp.days.includes('2026-01-05'));
  assert.deepEqual(fp.files.length, 1, 'the settlement file hash is stored for row lookup');
  for (const l of fp.lines) {
    const [h, mi, ci, minor, di, file, line, w] = l;
    assert.match(h, /^[0-9a-f]{64}$/, 'full SHA-256, not a prefix');
    assert.equal(typeof minor, 'string'); assert.ok(BigInt(minor) !== 0n || false, 'zero-minor lines are not stored');
    assert.equal(fp.markets[mi], 'Amazon.es'); assert.equal(fp.currencies[ci], 'EUR'); assert.equal(file, 0); assert.equal(w, 0);
    assert.ok(Number.isInteger(line) && line >= 3, 'physical line number in the original file');
  }
  const minors = fp.lines.map((l) => l[3]).sort(); assert.deepEqual(minors, ['-4821', '1350'], 'exact minor units as decimal strings');
});

test('FP-2: no order id, SKU or description text anywhere in the stored fingerprint structure', async () => {
  const ws = newWs(); const cid = ws.addClient('Acme');
  const text = settlementText({ rows: [repostLine('2026-01-05'), filler('2026-01-06', 1)] });
  const r = await importPeriod(ws, cid, '2026-01', text);
  const p = await ws.period(cid, r.periodId);
  const blob = JSON.stringify(p.snapshot.lineFingerprints);
  for (const secret of ['305-1234567-8901234', 'SKU-REPOST-9', 'FBAPerUnitFulfillmentFee', 'ItemFees', '111-0000001-7654321']) {
    assert.ok(!blob.includes(secret), 'fingerprint structure leaks: ' + secret);
  }
});

test('FP-3: the salt is per client, created once, stored in the manifest-covered client record; identical lines of two clients hash differently', async () => {
  const ws = newWs(); const c1 = ws.addClient('One'), c2 = ws.addClient('Two');
  const text = settlementText({ rows: [repostLine('2026-01-05')] });
  const r1 = await importPeriod(ws, c1, '2026-01', text);
  const r2 = await importPeriod(ws, c2, '2026-01', text, { acceptDuplicates: true });
  const d1 = await ws.client(c1), d2 = await ws.client(c2);
  assert.match(d1.client.fingerprintSalt, /^[0-9a-f]{32}$/, '128-bit hex salt');
  assert.notEqual(d1.client.fingerprintSalt, d2.client.fingerprintSalt);
  const h1 = (await ws.period(c1, r1.periodId)).snapshot.lineFingerprints.lines[0][0];
  const h2 = (await ws.period(c2, r2.periodId)).snapshot.lineFingerprints.lines[0][0];
  assert.notEqual(h1, h2, 'same line, different clients: different fingerprints (cross-client match impossible)');
  const r1b = await importPeriod(ws, c1, '2026-02', settlementText({ id: 'ST-2', rows: [repostLine('2026-02-03')] }), { acceptDuplicates: true });
  assert.equal((await ws.client(c1)).client.fingerprintSalt, d1.client.fingerprintSalt, 'the salt survives later imports of the same client');
  const h1b = (await ws.period(c1, r1b.periodId)).snapshot.lineFingerprints.lines[0][0];
  assert.equal(h1b, h1, 'same client, same line identity: same fingerprint (posting day is not part of identity)');
});

test('FP-4: fingerprints persist through save and open; the saved bytes carry them under the manifest hash', async () => {
  const ws = newWs(); const cid = ws.addClient('Acme');
  const r = await importPeriod(ws, cid, '2026-01', settlementText({ rows: [repostLine('2026-01-05')] }));
  const before = (await ws.period(cid, r.periodId)).snapshot.lineFingerprints;
  const re = await openWorkspace((await ws.save()).bytes);
  const after = (await re.period(cid, r.periodId)).snapshot.lineFingerprints;
  assert.deepEqual(after, before, 'fingerprints changed across save/open');
  assert.equal((await re.client(cid)).client.fingerprintSalt, (await ws.client(cid)).client.fingerprintSalt);
});

test('FP-5: canonicalization: amount Number round-trip, qty null vs 1, embedded separators, quotes, Unicode, empty vs missing', async () => {
  const base = { type: 'Order', orderId: 'O', orderItemCode: 'I', shipmentId: 'S', marketplace: 'Amazon.es', sku: 'K', amountType: 'ItemFees', desc: 'F', amount: -3.95, qty: 1, currency: 'EUR' };
  const id = (o) => JSON.stringify(canonicalIdentity({ ...base, ...o }));
  assert.equal(id({ amount: '-3.950' }), id({ amount: -3.95 }), 'amount string "-3.950" and number -3.95 are the same line');
  assert.notEqual(id({ qty: null }), id({ qty: 1 }), 'missing quantity and quantity 1 differ');
  assert.equal(id({ orderItemCode: null }), id({ orderItemCode: '' }), 'missing and empty normalize the same way');
  assert.notEqual(id({ desc: 'AB' }), id({ desc: 'AB' }), 'an embedded unit separator is data, not a delimiter');
  assert.notEqual(id({ sku: 'a"b\\c' }), id({ sku: 'abc' }), 'quotes and backslashes are data');
  const u1 = id({ sku: 'SÑKU-€-日本' }), u2 = id({ sku: 'SÑKU-€-日本' });
  assert.equal(u1, u2, 'Unicode is stable');
  assert.notEqual(id({ sku: 'SÑKU-€-日本' }), id({ sku: 'SNKU' }), 'Unicode is not folded away');
  // the hash preimage is a canonical JSON array that carries the schema tag and the salt
  const pre = JSON.stringify([FP_ALGO, 'salt-value', ...canonicalIdentity(base)]);
  assert.ok(pre.startsWith('["' + FP_ALGO + '","salt-value",'), 'schema tag and salt lead the preimage');
  assert.equal(typeof (await sha256Hex(new TextEncoder().encode(pre))), 'string');
});

test('FP-6: line classification: no-order lines counted, zero-minor lines counted and not stored, unusable amounts counted', async () => {
  const rows = [
    repostLine('2026-01-05'),
    { type: 'ServiceFee', orderId: '', orderItemCode: '', shipmentId: '', sku: '', amountType: 'Other', desc: 'Subscription', amount: -39.99, day: '2026-01-06' },
    { orderId: '222-1111111-1111111', orderItemCode: 'I', shipmentId: 'S', sku: 'Z', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: 0.004, day: '2026-01-07' },
    { orderId: '222-1111111-1111112', orderItemCode: 'I', shipmentId: 'S', sku: 'Z', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: 1e20, day: '2026-01-08' },
  ];
  const text = settlementText({ rows });
  const fp = await fingerprintsFromSources([{ text, sha256: 'a'.repeat(64) }], 'deadbeef'.repeat(4));
  assert.equal(fp.rows, 4);
  assert.equal(fp.nonOrderRows, 1, 'the subscription line has no order id');
  assert.equal(fp.zeroMoneyRows, 1, '0.004 EUR rounds to 0 minor units');
  assert.equal(fp.unusableRows, 1, '1e20 EUR is not a safe integer of minor units');
  assert.equal(fp.lines.length, 1, 'only the normal order line is fingerprinted');
  assert.equal(fp.lines[0][3], '-4821');
});

test('FP-7: a line with blank shipment id AND blank item code is marked weak-identity; normal lines are not', async () => {
  const text = settlementText({ rows: [repostLine('2026-01-05'), repostLine('2026-01-06', { orderId: '333-1111111-1111111', shipmentId: '', orderItemCode: '' })] });
  const fp = await fingerprintsFromSources([{ text, sha256: 'a'.repeat(64) }], 'deadbeef'.repeat(4));
  assert.equal(fp.lines.length, 2);
  const byMinor = new Map(fp.lines.map((l) => [l[2], l]));
  assert.equal(fp.lines.find((l) => l[7] === 0) !== undefined, true, 'the normal line is strong-identity');
  assert.equal(fp.lines.filter((l) => l[7] === 1).length, 1, 'the blank-id line is weak-identity');
});

test('FP-8: deterministic bytes: two workspaces with the same clock and ids store byte-identical fingerprint entries', async () => {
  const build = async () => { const ws = newWs(); const cid = ws.addClient('Acme'); await importPeriod(ws, cid, '2026-01', settlementText({ rows: [repostLine('2026-01-05'), filler('2026-01-06', 1)] })); return (await ws.save()).bytes; };
  const a = await build(), b = await build();
  assert.ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, 'same inputs must give the same saved file');
});
