// Differential only: runAuditStream (B1) vs runAudit on the string path, whole report JSON, over the sim/hard catalogue (synthetic) plus authored refund / period / cross-file cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit, runAuditStream, decodeBytes, chunksFromBytes } from '../../src/index.js';
const cat = JSON.parse(readFileSync(new URL('../../sim/hard/catalogue.json', import.meta.url), 'utf8'));
const bytesOf = (f) => (f.b64 !== undefined ? new Uint8Array(Buffer.from(f.b64, 'base64')) : new TextEncoder().encode(f.text));
const refInput = (list) => list.map((b) => { const d = decodeBytes(b); const noted = (d.issues ?? []).length > 0 || d.guessed === true; return noted ? { name: '', text: d.text, decode: d } : d.text; });
const side = (f) => (f ? decodeBytes(bytesOf(f)).text : undefined);
async function both(files, preview, sz, params = {}) {
  const list = files.map(bytesOf);
  let a; try { a = JSON.stringify(runAudit({ settlements: refInput(list), feePreview: side(preview) }, params)); } catch (e) { a = 'THREW ' + String(e.message).slice(0, 80); }
  let b; try { b = JSON.stringify(await runAuditStream({ settlementSources: list.map((x) => ({ name: '', source: chunksFromBytes(x, sz) })), feePreview: side(preview) }, params)); } catch (e) { b = 'THREW ' + String(e.message).slice(0, 80); }
  return [a, b];
}
const cases = cat.cases.filter((c) => c.cat !== 'BIG' && c.cat !== 'HUG');
for (const sz of [1 << 20, 4099, 61]) {
  test(`audit differential on ${cases.length} sim/hard cases, chunk ${sz} bytes`, async () => {
    const bad = [];
    for (const c of cases) { const [a, b] = await both(c.input.files, c.input.preview, sz); if (a !== b) bad.push(c.id); }
    assert.deepEqual(bad, [], 'reports differ for: ' + bad.join(', '));
  });
}
// authored: refunds (full and partial, in a later period), period edges (a line on the start day, end day, a day after the end, a day before the start), the same order in two files
import { SETTLEMENT_COLUMNS as H } from '../../src/index.js';
const mk = (o) => H.map((c) => o[c] ?? '').join('\t');
const L = (sid, o) => mk({ 'settlement-id': sid, currency: 'EUR', 'marketplace-name': 'Amazon.es', ...o });
const sumRow = (sid, s, e, total) => mk({ 'settlement-id': sid, 'settlement-start-date': s + ' 00:00:00 UTC', 'settlement-end-date': e + ' 00:00:00 UTC', 'deposit-date': e + ' 00:00:00 UTC', 'total-amount': total, currency: 'EUR' });
const ord = (sid, id, day, price, fee, sku = 'SKU-1', qty = '1') => [L(sid, { 'transaction-type': 'Order', 'order-id': id, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: price, 'posted-date': day, sku, 'quantity-purchased': qty, 'order-item-code': id }), L(sid, { 'transaction-type': 'Order', 'order-id': id, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: fee, 'posted-date': day, sku, 'quantity-purchased': qty, 'order-item-code': id })];
const refund = (sid, id, day, price, fee, sku = 'SKU-1') => [L(sid, { 'transaction-type': 'Refund', 'order-id': id, 'adjustment-id': 'ADJ-' + id, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: price, 'posted-date': day, sku, 'merchant-adjustment-item-id': 'AI-' + id }), L(sid, { 'transaction-type': 'Refund', 'order-id': id, 'adjustment-id': 'ADJ-' + id, 'amount-type': 'ItemFees', 'amount-description': 'RefundCommission', amount: fee, 'posted-date': day, sku, 'merchant-adjustment-item-id': 'AI-' + id })];
const file = (sid, s, e, rows) => { const cents = (x) => Math.round(parseFloat(x.split('\t')[H.indexOf('amount')].replace(',', '.')) * 100); const total = rows.reduce((t, r) => t + cents(r), 0); return { text: [H.join('\t'), sumRow(sid, s, e, (total / 100).toFixed(2).replace('.', ',')), ...rows].join('\n') + '\n' }; };
const authored = {
  refunds_full_and_partial: [file('S1', '2026-01-01', '2026-01-15', [...ord('S1', '404-1', '2026-01-02', '20,00', '-3,10'), ...ord('S1', '404-2', '2026-01-03', '20,00', '-3,10'), ...ord('S1', '404-3', '2026-01-04', '20,00', '-3,50'), ...refund('S1', '404-1', '2026-01-10', '-20,00', '1,00'), ...refund('S1', '404-2', '2026-01-11', '-7,50', '0,30')])],
  refund_in_later_file: [file('S1', '2026-01-01', '2026-01-15', [...ord('S1', '404-1', '2026-01-02', '20,00', '-3,10'), ...ord('S1', '404-2', '2026-01-14', '20,00', '-4,50')]), file('S2', '2026-01-15', '2026-01-29', [...refund('S2', '404-1', '2026-01-20', '-20,00', '1,00'), ...refund('S2', '404-2', '2026-01-21', '-5,00', '0,20')])],
  period_edges: [file('S1', '2026-01-01', '2026-01-15', [...ord('S1', '404-1', '2025-12-31', '20,00', '-3,10'), ...ord('S1', '404-2', '2026-01-01', '20,00', '-3,10'), ...ord('S1', '404-3', '2026-01-15', '20,00', '-4,50'), ...ord('S1', '404-4', '2026-01-16', '20,00', '-4,50'), ...ord('S1', '404-5', '2026-01-14', '20,00', '-4,50')])],
  same_order_two_files: [file('S1', '2026-01-01', '2026-01-15', [...ord('S1', '404-1', '2026-01-02', '20,00', '-3,10'), ...ord('S1', '404-2', '2026-01-05', '20,00', '-3,10')]), file('S2', '2026-01-15', '2026-01-29', [...ord('S2', '404-1', '2026-01-02', '20,00', '-3,10'), ...ord('S2', '404-9', '2026-01-20', '20,00', '-4,50')])],
  overlapping_periods_same_rows: (() => { const rows = [...ord('S1', '404-1', '2026-01-10', '20,00', '-3,10'), ...ord('S1', '404-2', '2026-01-12', '20,00', '-4,50')]; return [file('S1', '2026-01-01', '2026-01-15', rows), file('S1B', '2026-01-08', '2026-01-22', rows.map((r) => r.replace(/^S1/, 'S1B')))]; })(),
  identical_file_twice: (() => { const f = file('S1', '2026-01-01', '2026-01-15', ord('S1', '404-1', '2026-01-02', '20,00', '-3,10')); return [f, f]; })(),
  duplicate_line_in_file_collapsible: (() => { const rows = ord('S1', '404-1', '2026-01-02', '20,00', '-3,10'); const f = file('S1', '2026-01-01', '2026-01-15', rows); f.text = f.text + rows[1] + '\n'; return [f]; })(),
  step_with_refunds: [file('S1', '2026-01-01', '2026-01-28', [...Array.from({ length: 27 }, (_, i) => ord('S1', '404-' + (100 + i), '2026-01-' + String(1 + i).padStart(2, '0'), '20,00', i < 10 ? '-3,10' : '-4,50')).flat(), ...refund('S1', '404-112', '2026-01-25', '-20,00', '1,00'), ...refund('S1', '404-115', '2026-01-26', '-9,99', '0,50')])],
};
for (const [name, files] of Object.entries(authored)) for (const sz of [1 << 20, 97, 7]) test(`audit differential authored: ${name} chunk ${sz}`, async () => {
  const [a, b] = await both(files, undefined, sz); assert.equal(a.startsWith('THREW'), false, 'reference threw'); assert.equal(b, a);
});
// non-vacuity: the comparison must include reports that actually carry findings
test('non-vacuity: step_with_refunds and the catalogue produce findings, so equal reports are not just equal empties', () => {
  const r = runAudit({ settlements: refInput(authored.step_with_refunds.map(bytesOf)) }, {}); assert.notEqual(r.ok, false); assert.ok((r.findings ?? []).length > 0, 'step_with_refunds has no findings');
  let n = 0; for (const c of cases) { const x = runAudit({ settlements: refInput(c.input.files.map(bytesOf)), feePreview: side(c.input.preview) }, {}); if ((x.findings ?? []).length) n++; }
  assert.ok(n >= 50, 'only ' + n + ' catalogue cases carry findings');
});

// beyond 100k rows: full report equality on synthetic profiles at sizes the string path still accepts (limit 60 MB)
import { synth } from '../../tools/bench/synth.js';
for (const [profile, n, seed, sz] of [['mixed', 150000, 41, 1 << 20], ['uniqueSku', 120000, 42, 65537], ['manyFindings', 120000, 43, 9973], ['globalStep', 150000, 44, 1 << 20]]) {
  test(`audit differential large: ${profile} ${n} rows, chunk ${sz}`, async () => {
    const b = new TextEncoder().encode(synth(n, profile, seed)); const [a, c] = await both([{ b64: Buffer.from(b).toString('base64') }], undefined, sz);
    assert.ok(!a.startsWith('THREW')); assert.equal(c.length, a.length, 'report length'); assert.equal(c, a);
  });
}
