// C3 (challenger of the B1 equality claim). Each test attacks one way "chunked AuditReport == reference AuditReport" could be false or empty.
// RED ON PURPOSE: tests whose name starts with "C3 RED" assert the claim and currently FAIL; each is a finding (see docs/b1/C3-CHALLENGE-REPORT.md).
// Tests named "C3 GREEN" pass today and widen the equality evidence (input classes the B1 tests never generated).
// Synthetic data only. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, decodeBytes, SETTLEMENT_COLUMNS } from '../../src/ingest/index.js';
import { runAudit } from '../../src/engine.js';
import { runAuditStream } from '../../src/ingest/stream-audit.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { chunksFromBytes } from '../../src/ingest/stream-source.js';
import { synth } from '../../tools/bench/synth.js';
import { find as findCollision, hash53 } from '../../tools/c3/find-hash53-collision.mjs';

const enc = (s) => new TextEncoder().encode(s);
const COL = Object.fromEntries(SETTLEMENT_COLUMNS.map((c, i) => [c, i]));
function ref(bytes, parse = {}, encoding) { const d = decodeBytes(bytes, encoding ? { encoding } : {}); return parseSettlement(d.text, { decode: d, ...parse }); }
const norm = (r) => { if (!r.ok) return JSON.stringify({ ok: false, error: r.error, message: r.message }); const { streaming, ...rest } = r; return JSON.stringify(rest); };
async function strm(bytes, sz = 1 << 20, parse = {}, encoding) { return parseSettlementStream(chunksFromBytes(bytes, sz), { ...(encoding ? { encoding } : {}), ...parse }); }
async function same(label, bytes, sizes = [1 << 20], parse = {}, encoding) { const A = norm(ref(bytes, parse, encoding)); for (const sz of sizes) assert.equal(norm(await strm(bytes, sz, parse, encoding)), A, `${label} (chunk ${sz})`); return JSON.parse(A); }
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const HEAD = SETTLEMENT_COLUMNS.join('\t');
const line = (o) => SETTLEMENT_COLUMNS.map((c) => o[c] ?? '').join('\t');
const item = (o) => line({ 'settlement-id': '9000000001', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '999-1', 'marketplace-name': 'Amazon.m0', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'posted-date': '2026-09-01', 'posted-date-time': '2026-09-01T10:00:00+00:00', 'order-item-code': '1', sku: 'S1', 'quantity-purchased': '1', ...o });
const summary = (total, o = {}) => line({ 'settlement-id': '9000000001', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-15', 'total-amount': total, currency: 'EUR', ...o });

// ---------------------------------------------------------------------------------------------------------------------------------
test('C3 RED F1: a 53-bit hash collision between two DIFFERENT lines makes the chunked path collapse a line the reference keeps', async () => {
  // Two lines that differ only in the SKU and share hash53 (found by tools/c3/find-hash53-collision.mjs, deterministic).
  const base = item({}).split('\t'); const sk = COL.sku;
  const prefix = base.slice(0, sk).join('\t') + '\t', suffix = '\t' + base.slice(sk + 1).join('\t');
  const c = findCollision(prefix, suffix);
  assert.notEqual(c.skuA, c.skuB); assert.equal(hash53(prefix + c.skuA + suffix), hash53(prefix + c.skuB + suffix), 'the two lines must collide');
  const other = item({ 'order-id': '999-2', amount: '5.00', sku: 'S2' });
  // Lines add to 25.00. The file says 15.00. Reference: two different lines, no duplicate, so MISMATCH. Chunked: the second colliding line looks like a duplicate, 25-10=15 matches, so it is silently dropped.
  const text = [HEAD, summary('15.00'), other, prefix + c.skuA + suffix, prefix + c.skuB + suffix].join('\n') + '\n';
  const bytes = enc(text);
  const R = ref(bytes), S = await strm(bytes);
  assert.equal(R.reconcile[0].status, 'mismatch', 'reference: the file does not add up');
  assert.equal(S.reconcile[0].status, R.reconcile[0].status, 'chunked path says ' + S.reconcile[0].status + ' and dropped ' + S.stats.collapsedDuplicates + ' line(s)');
  assert.equal(norm(S), norm(R));
});
test('C3 RED F1b: the same collision through the whole audit: the report must not hide the line', async () => {
  const base = item({}).split('\t'); const sk = COL.sku; const prefix = base.slice(0, sk).join('\t') + '\t', suffix = '\t' + base.slice(sk + 1).join('\t');
  const c = findCollision(prefix, suffix); const other = item({ 'order-id': '999-2', amount: '5.00', sku: 'S2' });
  const bytes = enc([HEAD, summary('15.00'), other, prefix + c.skuA + suffix, prefix + c.skuB + suffix].join('\n') + '\n');
  const d = decodeBytes(bytes);
  const a = JSON.stringify(runAudit({ settlements: [d.text] }, {}));
  const b = JSON.stringify(await runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 4096) }] }, {}));
  assert.equal(b, a);
});

test('C3 RED F2: params.maxRows is honoured by the reference audit and silently ignored by the chunked audit', async () => {
  const bytes = enc(synth(400, 'mixed', 5)); const d = decodeBytes(bytes);
  const a = runAudit({ settlements: [d.text] }, { maxRows: 50 });
  const b = await runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 9000) }] }, { maxRows: 50 });
  assert.equal(JSON.stringify(b), JSON.stringify(a), 'reference refuses (TOO_MANY_ROWS); chunked must refuse the same way');
});

test('C3 RED F3: Japanese Shift_JIS refusal vs XML refusal: the reference and the chunked path pick a different refusal for a file that is both', async () => {
  // Invalid UTF-8 with >=10 Shift_JIS pairs, starting with "<": the reference refuses ENCODING_JAPANESE first, the chunked path OLD_FORMAT_XML first.
  const sj = [...Array(12)].flatMap(() => [0x82, 0xa0]); const bytes = new Uint8Array([0x3c, 0x78, 0x3e, 0x0a, ...sj, 0x0a, ...enc('a\tb\tc\n')]);
  const A = ref(bytes), B = await strm(bytes);
  assert.equal(B.error, A.error); assert.equal(B.message, A.message);
});

test('C3 RED F4: a UTF-8 BOM shifts the Shift_JIS pair window by 3 bytes in the chunked path (head sliced before the BOM is removed)', async () => {
  // Reference counts pairs in the first 20000 bytes AFTER the BOM; the chunked path in the first 20000 bytes INCLUDING it. 9 pairs early, the 10th pair at body offset 19998.
  const body = enc(synth(1200, 'mixed', 21)); const b = new Uint8Array(body); const isL = (x) => (x >= 0x41 && x <= 0x5a) || (x >= 0x61 && x <= 0x7a);
  const pos = []; for (let i = 3000; i < 6000 && pos.length < 9; i++) if (isL(b[i]) && isL(b[i + 1]) && (!pos.length || i - pos[pos.length - 1] >= 5)) pos.push(i);
  assert.equal(pos.length, 9, 'test setup: could not place the early pairs');
  for (const i of pos) b[i] = 0x82; b[19998] = 0x82; b[19999] = 0x41; // the 10th pair sits at body offset 19998 (a numeric cell of one row is overwritten: irrelevant, the file is refused as Japanese by the reference)
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...b]);
  const A = ref(bytes), B = await strm(bytes);
  assert.equal(A.error, 'ENCODING_JAPANESE', 'setup: the reference must see 10 pairs');
  assert.equal(B.error, A.error);
});

test('C3 RED F5: the encoding is decided from a THIRD read; a file that changes between that read and the scan is not refused', async () => {
  const text = synth(300, 'mixed', 8); const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(text)]), without = enc(text);
  let call = 0; const src = { kind: 'bytes', byteLength: without.length, chunks: function* () { call++; yield call === 1 ? withBom : without; } }; // read 1: encoding head; reads 2 and 3: scan and rows
  const r = await parseSettlementStream(src);
  assert.ok(!r.ok && r.error === 'SOURCE_CHANGED', 'got ok=' + r.ok + ' ' + (r.error ?? '') + (r.ok ? ' (header column names were eaten by the BOM skip: ' + JSON.stringify(r.stats.unknownColumns) + ')' : ''));
});

test('C3 RED F6: size limit counts a different thing on the two paths (UTF-16 file: bytes vs characters)', async () => {
  const t = synth(200, 'mixed', 3); const u16 = new Uint8Array([0xff, 0xfe, ...[...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  const limit = t.length + 100; // above the number of characters, below the number of bytes
  const A = ref(u16, { maxBytes: limit }), B = await strm(u16, 1 << 20, { maxBytes: limit });
  assert.equal(B.ok, A.ok, `reference ok=${A.ok} ${A.error ?? ''}; chunked ok=${B.ok} ${B.error ?? ''}`);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Differential fuzz over classes the B1 generators never produced.
function fuzzFile(seed) {
  const r = rng(seed); const pick = (a) => a[Math.floor(r() * a.length)]; const comma = r() < 0.35; const fmt = (cents) => { let s = (Math.abs(cents) / 100).toFixed(2); if (comma) s = s.replace('.', ','); return (cents < 0 ? '-' : '') + s; };
  const sid = ['9000000001', '9000000002'][Math.floor(r() * 2)]; const rows = []; const sums = new Map();
  const nSettle = 1 + Math.floor(r() * 3); const lines = [];
  for (let s = 0; s < nSettle; s++) {
    const id = '90000000' + (10 + s); const cur = pick(['EUR', 'EUR', 'GBP', 'USD']); const start = '2026-09-0' + (1 + Math.floor(r() * 3)), end = '2026-09-1' + Math.floor(r() * 5); let total = 0; const body = [];
    const n = 2 + Math.floor(r() * 12);
    for (let i = 0; i < n; i++) {
      const amt = Math.round((r() - 0.3) * 5000); const sub = r() < 0.08; const day = pick([start, end, '2026-08-31', '2026-09-16', '2026-09-17', '2026-09-30', start, end]);
      const o = { 'settlement-id': id, currency: r() < 0.1 ? '' : r() < 0.05 ? 'eur' : cur, 'order-id': '123-' + Math.floor(r() * 5), 'amount-description': pick(['Principal', 'FBA per unit fulfilment fee', 'Commission', 'Principal']), 'amount-type': pick(['ItemPrice', 'ItemFees']), amount: sub ? fmt(amt) + '4' : fmt(amt), 'fulfillment-id': pick(['', 'AFN', 'afn', 'MFN', 'Amazon', 'a', 'AFN1', ' AFN ']), 'posted-date': day, 'posted-date-time': r() < 0.1 ? 'garbage' : r() < 0.1 ? '' : day + 'T23:30:00+00:00', sku: pick(['S1', 'S2', ' S3 ', 'sku\u00e9', '']), 'quantity-purchased': pick(['1', '2', '99999', '100000', '0', '1.0', '', ' 3 ']), 'transaction-type': pick(['Order', 'Order', 'Refund', 'Weird']), 'shipment-id': pick(['', 'sh1']) };
      const l = item(o); body.push(l); total += Math.round(Number((o.amount.replace(',', '.'))) * 100); if (r() < 0.15) { body.push(l); if (r() < 0.7) { /* a real duplicate: leave the total as the sum without it */ } else total += Math.round(Number(o.amount.replace(',', '.')) * 100); }
    }
    const tot = r() < 0.1 ? 'x' : r() < 0.1 ? ' ' + fmt(total) + ' ' : r() < 0.1 ? fmt(total + 1) : fmt(total);
    lines.push(...(r() < 0.5 ? [summary(tot, { 'settlement-id': id, currency: r() < 0.2 ? '' : cur, 'settlement-start-date': start, 'settlement-end-date': r() < 0.1 ? '2026-08-01' : end }), ...body] : [...body, summary(tot, { 'settlement-id': id, currency: cur, 'settlement-start-date': start, 'settlement-end-date': end })]));
    if (r() < 0.1) lines.push('');
  }
  let header = HEAD; if (r() < 0.2) header = header.toUpperCase(); else if (r() < 0.15) header = header.replace('sku', ' sku ').replace('promotion-id', 'promotion-id\tcolor'); 
  let t = [header, ...(r() < 0.1 ? [''] : []), ...lines].join(pick(['\n', '\n', '\r\n', '\r\r\n'])); if (r() < 0.6) t += '\n'; if (r() < 0.2) t += '\n\n'; if (r() < 0.12) t += 'x\ty'; if (r() < 0.1) t = t.replace(/EUR/, 'EUR\t');
  return t;
}
test('C3 GREEN D1: 250 seeded fuzz files (comma decimals, sub-cent, period edges, lowercase currency, channel/qty variants, duplicates, uppercase headers, CR CR LF) are equal at 3 chunk sizes', async () => {
  let ok = 0, collapsed = 0, outside = 0, sub = 0, carried = 0, mismatch = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const bytes = enc(fuzzFile(seed)); const A = norm(ref(bytes));
    for (const sz of [29, 1500, 1 << 20]) assert.equal(norm(await strm(bytes, sz)), A, `fuzz seed ${seed} chunk ${sz}`);
    const j = JSON.parse(A); if (j.ok) { ok++; collapsed += j.stats.collapsedDuplicates; outside += j.stats.rowsOutsidePeriod; sub += j.stats.subCentAmounts ?? 0; carried += j.stats.currencyCarriedRows; mismatch += j.reconcile.filter((x) => x.status === 'mismatch').length; }
  }
  assert.ok(ok >= 120, 'generator keeps most files readable: ' + ok);
  assert.ok(collapsed > 0 && outside > 0 && sub > 0 && carried > 0 && mismatch > 0, `coverage: collapsed ${collapsed} outside ${outside} subcent ${sub} carried ${carried} mismatch ${mismatch}`);
});
test('C3 GREEN D2: whole AuditReport equal on 40 fuzz files, one and two files per run', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const list = seed % 2 ? [enc(fuzzFile(seed))] : [enc(fuzzFile(seed)), enc(fuzzFile(seed + 500))];
    const a = JSON.stringify(runAudit({ settlements: list.map((b) => { const d = decodeBytes(b); return (d.issues ?? []).length || d.guessed ? { name: '', text: d.text, decode: d } : d.text; }) }, {}));
    const b = JSON.stringify(await runAuditStream({ settlementSources: list.map((x) => ({ name: '', source: chunksFromBytes(x, 997) })) }, {}));
    assert.equal(b, a, 'audit fuzz seed ' + seed);
  }
});
test('C3 GREEN D3: row cap sweep: every record count around maxRows, with and without trailing blank lines, same result and same refusal', async () => {
  const base = synth(40, 'mixed', 2).split('\n').filter(Boolean);
  for (const maxRows of [5, 10]) for (let n = maxRows - 1; n <= maxRows + 4; n++) for (const tail of ['', '\n', '\n\n', '\n\n\n']) {
    const t = base.slice(0, 1 + n).join('\n') + tail; await same(`maxRows ${maxRows} lines ${n} tail ${JSON.stringify(tail)}`, enc(t), [13, 1 << 20], { maxRows });
  }
});
test('C3 GREEN D4: string sources (kind text) with BOM char, CRLF and a one-character chunk equal the bytes path', async () => {
  const t = synth(150, 'mixed', 13).replace(/\n/g, '\r\n'); const A = norm(parseSettlement(t)); // a string input has no decode facts, so the string path is the reference
  for (const s of ['\ufeff' + t, t]) { assert.equal(norm(parseSettlement(s)), A); const r = await parseSettlementStream(s); assert.equal(norm(r), A); }
});
test('C3 GREEN D5: encodings x chunk size 1..3: UTF-16 BE/LE with and without BOM, double BOM, explicit labels', async () => {
  const t = synth(60, 'mixed', 14); const le = [...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]), be = [...t].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255]);
  const cases = { leBom: [0xff, 0xfe, ...le], beBom: [0xfe, 0xff, ...be], be: be, le: le, dbl: [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, ...enc(t)], bomOnly: [0xef, 0xbb, 0xbf], one: [0x41] };
  for (const [k, v] of Object.entries(cases)) await same(k, new Uint8Array(v), [1, 2, 3, 4097]);
  await same('explicit-utf16le', new Uint8Array([0xff, 0xfe, ...le]), [1, 3], {}, 'utf-16le'); await same('explicit-utf8-bom', new Uint8Array([0xef, 0xbb, 0xbf, ...enc(t)]), [1, 2], {}, 'utf-8'); await same('explicit-bad-label', enc(t), [5], {}, 'no-such-label');
});
test('C3 GREEN D6: refusal parity for 14 malformed inputs (same code, same wording) at chunk sizes 1 and 1MB', async () => {
  const good = synth(30, 'mixed', 15).split('\n'); const h = good[0];
  const bad = { empty: '', ws: '   \n', xml: '<?xml version="1.0"?><a/>', csv: 'a,b,c\n1,2,3\n', semis: 'a;b;c\n1;2;3\n', nul: 'a\tb\u0000\tc\n1\t2\t3\n', v1: 'price-type\titem-related-fee-type\tamount\n1\t2\t3\n', hdr2: 'a\tb\n1\t2\n', missing: 'settlement-id\tamount\tfoo\n1\t2\t3\n', dupcol: h + '\tamount\n' + good.slice(1).join('\n'), noctx: ['settlement-id', 'amount-type', 'amount-description', 'amount'].join('\t') + '\n1\tItemPrice\tPrincipal\t1.00\n', mixednum: [h, item({ amount: '1,50' }), item({ amount: '2.50' })].join('\n'), amb: [h, item({ amount: '1.234' })].join('\n'), headeronly: h + '\n', nl: '\n' + good.join('\n') };
  for (const [k, v] of Object.entries(bad)) await same(k, enc(v), [1, 1 << 20]);
});
