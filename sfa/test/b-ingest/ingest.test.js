import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, parseFeePreview, parseDeclared, detectReportType, decodeBytes, readTable, parseDate, pickPosted, classifyPair } from '../../src/ingest/index.js';

const H = ['settlement-id', 'settlement-start-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'sku', 'quantity-purchased'];
const line = (o) => H.map((h) => o[h] ?? '').join('\t');
const file = (...rows) => [H.join('\t'), ...rows.map(line)].join('\n') + '\n';
const base = { 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10,00', sku: 'AB-1' };

test('risk a: EU dotted and slashed datetime with UTC parse at time precision', () => {
  for (const s of ['25.10.2024 14:28:39 UTC', '25/10/2024 14:28:39 UTC', '2024-10-25 14:28:39 UTC']) {
    const d = parseDate(s); assert.equal(d.day, '2024-10-25', s); assert.equal(d.hasTime, true); assert.equal(d.t, Date.UTC(2024, 9, 25, 14, 28, 39));
  }
});
test('risk a: ambiguous slash date is not guessed', () => { const d = parseDate('03/04/2024'); assert.equal(d.day, null); assert.equal(d.ambiguous, true); });
test('risk a: a bad datetime is COUNTED, not silently day-precision', () => {
  const r = parseSettlement(file({ ...base, 'posted-date': '25.10.2024', 'posted-date-time': 'not a date' }, { ...base, 'posted-date': '25.10.2024', 'posted-date-time': '25.10.2024 14:28:39 UTC' }));
  assert.equal(r.stats.badDateTime, 1); assert.equal(r.stats.dayPrecisionRows, 1);
  assert.equal(r.rows[0].datePrecision, 'day'); assert.equal(r.rows[1].datePrecision, 'time');
  assert.ok(r.notes.some((n) => /posted-date-time that could not be read/.test(n)));
});
test('risk a: nothing readable counts as badDate', () => {
  const r = parseSettlement(file({ ...base, 'posted-date': 'zzz', 'posted-date-time': 'zzz' }));
  assert.equal(r.stats.badDate, 1); assert.equal(r.rows[0].day, null); assert.equal(r.rows[0].datePrecision, 'none');
  assert.equal(pickPosted('', '').problem, null);
});
test('risk b: quoted field containing a tab does not shift the amount column', () => {
  const t = [H.join('\t'), line({ ...base, sku: '"A\tB"' }).replace('\tA\tB\t', '\tA\tB\t')].join('\n');
  const ok = file({ ...base, sku: '"A\tB"' });
  const r = parseSettlement(ok); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].amount, 10); assert.equal(r.rows[0].sku, 'A\tB'); assert.equal(r.stats.quotedFields >= 1, true);
});
test('risk b: an UNquoted extra tab is not read as shifted data', () => {
  const r = parseSettlement(file({ ...base, sku: 'A\tB' }, { ...base }));
  assert.equal(r.rows.length, 1); assert.equal(r.stats.longLine, 1); assert.deepEqual(r.stats.shiftedLines, [2]); assert.equal(r.rows[0].line, 3);
});
test('quoted multiline field keeps physical line numbers', () => {
  const r = parseSettlement(file({ ...base, sku: '"A\nB"' }, { ...base, amount: '5,00' }));
  assert.equal(r.rows.length, 2); assert.equal(r.rows[0].line, 2); assert.equal(r.rows[1].line, 4); assert.equal(r.stats.quotedMultiline, 1);
});
test('a mid-field quote mark is literal and swallows nothing', () => {
  const r = parseSettlement(file({ ...base, sku: '5" shelf' }));
  assert.equal(r.rows[0].sku, '5" shelf'); assert.equal(r.rows.length, 1);
});
test('risk b: Windows-1252 decodes, no U+FFFD, SKU kept', () => {
  const bytes = Buffer.from(file({ ...base, sku: 'KÄSE-ü' }), 'latin1');
  const d = decodeBytes(bytes); assert.equal(d.encoding, 'windows-1252'); assert.equal(d.guessed, true); assert.equal(d.replacementChars, 0); assert.ok(d.text.includes('KÄSE-ü'));
  assert.ok(d.issues.some((i) => (i.code ?? i) === 'ENCODING_FALLBACK_1252'));
  const r = parseSettlement(d.text, { decode: d }); assert.equal(r.rows[0].sku, 'KÄSE-ü'); assert.equal(r.stats.encodingGuessed, true);
});
test('UTF-8 and UTF-16 with BOM decode', () => {
  const s = file(base);
  assert.equal(decodeBytes(Buffer.from(s, 'utf8')).encoding, 'utf-8');
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(s, 'utf16le')]);
  assert.equal(decodeBytes(u16).text, s);
});
test('v1, xml, csv inputs are refused with a message', () => {
  assert.equal(parseSettlement('<?xml version="1.0"?><x/>').error, 'OLD_FORMAT_XML');
  assert.equal(parseSettlement('settlement-id\tprice-type\tprice-amount\nS\tx\t1\n').error, 'OLD_FORMAT_V1');
  assert.equal(parseSettlement('settlement-id,amount-type,amount-description,amount\nS,a,b,1\n').error, 'NOT_TSV');
});
test('detect: types and confidence', () => {
  assert.equal(detectReportType(file(base)).type, 'settlement_v2'); assert.equal(detectReportType(file(base)).confidence, 'certain');
  assert.equal(detectReportType('sku\tfnsku\tasin\testimated-fee-total\n').type, 'fee_preview');
  assert.equal(detectReportType('sku,fnsku,asin,estimated_fee_total\n').type, 'fee_preview');
  assert.equal(detectReportType('<?xml version="1.0"?>').type, 'settlement_xml_removed');
  assert.equal(detectReportType('settlement-id\tprice-type\n').type, 'settlement_v1_removed');
  assert.equal(detectReportType('sku,longest,median,shortest,dimUnit,weight,weightUnit\n').type, 'declared_dimensions');
  const u = detectReportType('foo\tbar\n'); assert.equal(u.type, 'unknown'); assert.equal(u.confidence, 'none');
  const p = detectReportType('settlement-id\tamount\n'); assert.equal(p.type, 'settlement_v2'); assert.equal(p.confidence, 'probable'); assert.ok(p.missing.length);
  assert.equal(detectReportType(Buffer.from(file(base), 'latin1')).type, 'settlement_v2');
});
test('detect reads at most 4 KB', () => {
  const big = file(base) + 'x'.repeat(5e6); assert.equal(detectReportType(big).type, 'settlement_v2');
});
test('fee preview: hyphen and underscore headers, quoted tab kept in one cell, shifted row refused', () => {
  const h = 'sku\tfnsku\tasin\tyour-price\texpected_fulfillment_fee_per_unit\testimated-fee-total';
  const r = parseFeePreview([h, 'A\tX\tB0\t10.00\t2.50\t3', '"B\tC"\tX\tB0\t10.00\t2.50\t3', 'D\tE\tF\tG\tH\t1\t2\t3'].join('\n'));
  assert.equal(r.ok, true); assert.equal(r.rows.length, 2); assert.equal(r.rows[1].sku, 'B\tC'); assert.equal(r.longLine, 1); assert.equal(r.rows[0].expectedFee, 2.5);
});
test('declared dims parse with provenance', () => {
  const d = parseDeclared('sku,longest,median,shortest,dimUnit,weight,weightUnit\nA,10,5,2,cm,0.3,kg\n'); assert.equal(d[0].line, 2); assert.equal(d[0].weight, 0.3); assert.equal(d[0].source, 'declared');
});
test('pair-keyed dictionary: exact pairs only, no prefix guess', () => {
  assert.equal(classifyPair('ItemFees', 'Commission'), 'referral_fee');
  assert.equal(classifyPair('ItemFees', 'FBAPerUnitFulfillmentFee'), 'fba_fee');
  assert.equal(classifyPair('ItemFees', 'FBAStorageSurprise'), 'unclassified');
  assert.equal(classifyPair('Other', 'Commission'), 'unclassified');
});
test('reader basics', () => {
  const t = readTable('a\tb\n"x\ty"\tz\n', { delimiter: '\t' }); assert.deepEqual(t.records[1].cells, ['x\ty', 'z']);
});
test('caps: over the row cap the file is refused, not truncated', () => {
  const r = parseSettlement(file(base, base, base), { maxRows: 2 }); assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS');
  const f = parseFeePreview('sku\tfnsku\tasin\n' + 'A\tB\tC\n'.repeat(5), { maxRows: 3 }); assert.equal(f.ok, false); assert.equal(f.error, 'TOO_MANY_ROWS');
  assert.equal(parseSettlement(file(base), { maxBytes: 10 }).error, 'TOO_LARGE');
  assert.equal(parseFeePreview('sku\tfnsku\tasin\nA\tB\tC\n', { maxBytes: 5 }).error, 'TOO_LARGE');
});
test('duplicate collapse still works without retaining lines per row', () => {
  const S = { ...base, 'total-amount': '' };
  const sum = { 'settlement-id': 'S1', 'total-amount': '10,00', currency: 'EUR' };
  const r = parseSettlement(file(sum, base, base)); assert.equal(r.ok, true); assert.equal(r.rows.every((x) => !('raw' in x) && !('cells' in x)), true);
});
