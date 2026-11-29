import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, parseFeePreview, parseDeclared, detectReportType, decodeBytes, readTable, parseDate, pickPosted, classifyPair, classifyPairDetailed, HELD_UNKNOWN_VALUE, OBSERVED_COUNTS, isKnownTransactionType } from '../../src/ingest/index.js';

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
test('pair-keyed dictionary: exact pairs, case-insensitive, unknown is HELD_UNKNOWN_VALUE', () => {
  assert.equal(classifyPair('ItemFees', 'Commission'), 'referral_fee');
  assert.equal(classifyPair('itemfees', 'FBAperOrderFulfillmentFee'), 'fba_fee');
  assert.equal(classifyPair('ItemFees', 'FBAPerOrderFulfillmentFee'), 'fba_fee');
  assert.equal(classifyPair('ItemPrice', 'Shipping'), 'shipping'); assert.equal(classifyPair('Promotion', 'Shipping'), 'promotion');
  assert.equal(classifyPair('Shipment-Fees', 'Shipping'), 'observed_other'); // same description, other type: not the shipping class
  assert.equal(classifyPair('ItemFees', 'FBAStorageSurprise'), HELD_UNKNOWN_VALUE); // no prefix rule
  assert.equal(classifyPair('Other', 'Commission'), HELD_UNKNOWN_VALUE); // known description under an unseen type
  assert.equal(classifyPair('ItemPrice', 'Commission'), HELD_UNKNOWN_VALUE); // pair never seen
  const d = classifyPairDetailed('ItemFees', 'Commission'); assert.equal(d.observed, true); assert.equal(d.authoritative, false);
  assert.deepEqual(OBSERVED_COUNTS.transactionTypes, 12); assert.equal(OBSERVED_COUNTS.amountTypes, 7);
  assert.equal(isKnownTransactionType('order'), true); assert.equal(isKnownTransactionType('Weird'), false);
});
test('unknown values are kept, counted and described, never dropped', () => {
  const r = parseSettlement(file(base, { ...base, 'amount-description': 'BrandNewFee', 'transaction-type': 'NewKind' }));
  assert.equal(r.rows.length, 2); assert.equal(r.stats.unknownValueRows, 1); assert.equal(r.stats.unknownPairs[0].pair, 'ItemPrice | BrandNewFee'); assert.equal(r.stats.unknownTransactionTypeRows, 1);
  const d = Object.fromEntries(describeSettlement(r).map((x) => [x.code, x])); assert.equal(d.HELD_UNKNOWN_VALUE.count, 1); assert.match(d.HELD_UNKNOWN_VALUE.text, /not treated as an error/);
  assert.equal(parseSettlement(file(base)).stats.unknownValueRows, 0);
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

import { validateDeclared, declaredMessage, DECLARED_MESSAGES, describeSettlement, describeFeePreview } from '../../src/ingest/index.js';
const DH = 'sku,longest,median,shortest,dimUnit,weight,weightUnit';
test('declared: valid file, provenance, tab or comma', () => {
  const r = validateDeclared(DH + '\nA,10,5,2,cm,0.3,kg\nB,"12,5",5,2,in,8,oz\n'); assert.equal(r.ok, true);
  assert.equal(r.rows.length, 2); assert.equal(r.rows[0].line, 2); assert.equal(r.rows[1].longest, 12.5);
  assert.equal(validateDeclared(DH.replace(/,/g, '\t') + '\nA\t10\t5\t2\tcm\t0.3\tkg\n').ok, true);
});
test('declared: missing columns, empty, caps give the exact sentence', () => {
  const m = validateDeclared('sku,longest\nA,1\n'); assert.equal(m.error, 'MISSING_COLUMNS'); assert.deepEqual(m.missing, ['median', 'shortest', 'dimUnit', 'weight', 'weightUnit']); assert.match(m.message, /missing the column\(s\): median, shortest/);
  assert.equal(validateDeclared('  \n').message, DECLARED_MESSAGES.EMPTY);
  assert.equal(validateDeclared(DH + '\nA,1,1,1,cm,1,kg\nB,1,1,1,cm,1,kg\n', { maxRows: 1 }).error, 'TOO_MANY_ROWS');
  assert.equal(validateDeclared(DH + '\nA,1,1,1,cm,1,kg\n', { maxBytes: 5 }).error, 'TOO_LARGE');
  assert.equal(parseDeclared('sku\nA\n'), null);
});
test('declared: bad rows are rejected and counted by reason, never corrected', () => {
  const r = validateDeclared([DH, 'A,10,5,2,cm,0.3,kg', ',1,1,1,cm,1,kg', 'C,,5,2,cm,1,kg', 'D,x,5,2,cm,1,kg', 'E,2,5,2,cm,1,kg', 'F,10,5,2,mm,1,kg', 'G,10,5,2,cm,,kg', 'H,10,5,2,cm,0,kg', 'I,10,5,2,cm,1,stone', 'J,10,5,2,cm,1,kg,extra'].join('\n') + '\n');
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.sku), ['A']);
  assert.deepEqual(r.stats.rejected, { missingSku: 1, sideMissing: 1, sideInvalid: 1, sideOrder: 1, dimUnit: 1, weightMissing: 1, weightInvalid: 1, weightUnit: 1, tooManyCells: 1, conflictingDuplicate: 0 });
  assert.equal(r.stats.rejectedTotal, 9); assert.match(r.message, /9 line\(s\)/);
  assert.equal(validateDeclared(DH + '\n,1,1,1,cm,1,kg\n').error, 'NO_VALID_ROWS');
});
test('declared: duplicate SKU identical collapses, conflicting rejects all lines of that SKU (byte-exact SKU)', () => {
  const r = validateDeclared([DH, 'A,10,5,2,cm,1,kg', 'A,10,5,2,cm,1,kg', 'B,10,5,2,cm,1,kg', 'B,11,5,2,cm,1,kg', 'a,10,5,2,cm,1,kg'].join('\n'));
  assert.deepEqual(r.rows.map((x) => x.sku), ['A', 'a']); assert.equal(r.stats.collapsedDuplicates, 1); assert.equal(r.stats.rejected.conflictingDuplicate, 2);
});
test('summary: every ignored thing has a code and a count', () => {
  const H2 = ['settlement-id', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'sku'].join('\t');
  const L = (a, p, pt, sku) => ['S', 'Order', '1', 'ItemPrice', 'Principal', a, p, pt, sku].join('\t');
  const text = [H2, L('1,00', '25.10.2024', 'bad', 'A'), L('zz', '25.10.2024', '', 'A'), L('1,00', '', '', 'A'), L('1,00', '03/04/2024', '', 'A') , L('1,00', '25.10.2024', '', 'A\tB'), 'S\tOrder\t1\tItemPrice'].join('\n') + '\n' + L('1,00', '25.10.2024', '', 'Z') + '\n';
  const r = parseSettlement(text); const d = Object.fromEntries(describeSettlement(r).map((x) => [x.code, x.count]));
  assert.equal(d.LINES_NOT_READ_SHIFTED, 1); assert.equal(d.LINES_NOT_READ_AMOUNT, 1); assert.equal(d.LINES_NOT_READ_SHORT, 1);
  assert.equal(d.DATE_TIME_UNREADABLE_DAY_USED, 1); assert.equal(d.DATE_AMBIGUOUS, 1); assert.equal(r.stats.rowsNotRead, 3);
  const over = describeSettlement(parseSettlement(file(base, base, base), { maxRows: 2 }));
  assert.equal(over[0].code, 'OVER_CAP_ROWS'); assert.equal(over[0].severity, 'held');
  assert.equal(describeSettlement(parseSettlement('settlement-id,amount-type,amount-description,amount\n')).find((x) => x.severity === 'held').code, 'REFUSED_NOT_TSV');
  const g = describeSettlement(parseSettlement(Buffer.from('x').toString() && decodeBytes(Buffer.from(file({ ...base, sku: 'Ä' }), 'latin1')).text, { decode: decodeBytes(Buffer.from(file({ ...base, sku: 'Ä' }), 'latin1')) }));
  assert.ok(g.some((x) => x.code === 'ENCODING_GUESSED'));
  assert.ok(describeFeePreview(parseFeePreview('sku\tfnsku\tasin\nA\tB\tC\tD\tE\n')).some((x) => x.code === 'LINES_NOT_READ_SHIFTED'));
});

test('absurd years are bad dates; UTC offset moves the day', () => {
  assert.equal(parseDate('01.01.1999').bad, true); assert.equal(parseDate('01.01.2101').bad, true);
  assert.equal(parseDate('2024-10-25T23:30:00-05:00').day, '2024-10-26'); assert.equal(parseDate('2024-10-25T01:30:00+02:00').day, '2024-10-24');
});
const SUMH = { 'settlement-id': 'S1', 'total-amount': '10,00', currency: 'EUR' };
test('reconciliation: ok, mismatch, duplicate collapse, cut-off last line, NUL refusal', () => {
  const ok = parseSettlement(file(SUMH, base)); assert.equal(ok.reconcile[0].status, 'ok');
  const bad = parseSettlement(file({ ...SUMH, 'total-amount': '99,00' }, base)); assert.equal(bad.reconcile[0].status, 'mismatch');
  const dup = parseSettlement(file(SUMH, base, base)); assert.equal(dup.stats.collapsedDuplicates, 1); assert.equal(dup.rows.length, 1);
  const cut = parseSettlement(file(SUMH, base).trimEnd() + '\nS1\tx'); assert.equal(cut.stats.truncated, true);
  assert.equal(parseSettlement('s\u0000e\u0000t\u0000\n').error, 'ENCODING');
});

test('Japanese Shift_JIS settlement is refused with a named reason, never parsed as mojibake', () => {
  const head = Buffer.from('settlement-id\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tsku\n', 'latin1');
  const jp = Buffer.from([0x82, 0xA0, 0x82, 0xA2, 0x83, 0x41, 0x8A, 0xBF, 0x8E, 0x9A]); // hiragana, katakana, kanji in Shift_JIS
  const rowb = Buffer.concat([Buffer.from('S\tOrder\t1\t', 'latin1'), jp, Buffer.from('\t', 'latin1'), jp, Buffer.from('\t1000\tSKU\n', 'latin1')]);
  const bytes = Buffer.concat([head, ...Array(30).fill(rowb)]);
  const d = decodeBytes(bytes); assert.ok(d.issues.some((i) => i.code === 'ENCODING_MAYBE_SHIFT_JIS'));
  const r = parseSettlement(d.text, { decode: d }); assert.equal(r.ok, false); assert.equal(r.error, 'ENCODING_JAPANESE');
  assert.equal(describeSettlement(r)[0].code, 'REFUSED_ENCODING_JAPANESE');
  // the seller confirms the encoding: decoded as Shift_JIS, not guessed, and read normally
  const c = decodeBytes(bytes, { encoding: 'shift_jis' }); assert.equal(c.guessed, false); assert.ok(c.text.includes('あいア漢字'));
  assert.equal(parseSettlement(c.text, { decode: c }).ok, true);
});
test('German Windows-1252 file is not mistaken for Shift_JIS', () => {
  const rows = Array(60).fill({ ...base, sku: 'Käse-Würfel-ö' }); const d = decodeBytes(Buffer.from(file(...rows), 'latin1'));
  assert.equal(d.encoding, 'windows-1252'); assert.equal(d.issues.some((i) => i.code === 'ENCODING_MAYBE_SHIFT_JIS'), false);
  assert.equal(parseSettlement(d.text, { decode: d }).ok, true);
});

test('BOM-less UTF-16 decodes cleanly, no replacement characters, and the UI summary says it was detected', () => {
  for (const enc of ['utf16le', 'utf16be']) {
    let b = Buffer.from(file({ ...base, sku: 'Käse-ü' }), 'utf16le'); if (enc === 'utf16be') b = b.swap16();
    const d = decodeBytes(b); assert.ok(d.encoding.startsWith('utf-16')); assert.equal(d.replacementChars, 0); assert.ok(d.issues.some((i) => i.code === 'UTF16_NO_BOM'));
    const r = parseSettlement(d.text, { decode: d }); assert.equal(r.ok, true); assert.equal(r.rows[0].sku, 'Käse-ü'); assert.equal(r.stats.replacementChars, 0);
    assert.ok(r.notes.some((n) => /detected as utf-16/.test(n)));
    const it = describeSettlement(r).find((x) => x.code === 'ENCODING_DETECTED_UTF16'); assert.ok(it); assert.match(it.text, /detected, not declared/);
    assert.equal(describeSettlement(r).some((x) => x.code === 'ENCODING_GUESSED'), false);
  }
});

test('B4: physical line numbers survive CRLF, BOM and doubled CR (CR CR LF); a spreadsheet row number matches', () => {
  const plain = file(base, { ...base, sku: 'B' }, { ...base, sku: 'C' });
  const phys = (t) => t.split('\n'); // physical lines as a spreadsheet shows them
  for (const t of [plain, plain.replace(/\n/g, '\r\n'), '\uFEFF' + plain.replace(/\n/g, '\r\n'), '\uFEFF' + plain.replace(/\n/g, '\r\r\n')]) {
    const r = parseSettlement(t); assert.equal(r.ok, true);
    for (const w of r.rows) assert.ok(phys(t)[w.line - 1].replace(/^\uFEFF/, '').includes(`\t${w.sku}\t`), `line ${w.line} is the row for ${w.sku}`);
    assert.deepEqual(r.rows.map((w) => w.line), [2, 3, 4]);
  }
  assert.equal(parseSettlement(plain.replace(/\n/g, '\r\r\n')).stats.oddLineEnd, 4);
  assert.equal(describeSettlement(parseSettlement(plain.replace(/\n/g, '\r\r\n'))).some((x) => x.code === 'ODD_LINE_ENDINGS'), true);
  const q = file({ ...base, sku: '"A\r\r\nB"' }, { ...base, sku: 'Z' }).replace(/\n(?!B")/g, '\r\r\n');
  assert.equal(parseSettlement(q).rows.at(-1).line >= 3, true);
});

test('B5: a settlement file without transaction-type or order-id is refused with a named code (not read as reliable)', () => {
  for (const col of ['transaction-type', 'order-id']) {
    const drop = (t) => t.split('\n').map((l) => l.split('\t').filter((_, i) => i !== H.indexOf(col)).join('\t')).join('\n');
    const f = drop(file(base, base));
    const r = parseSettlement(f); assert.equal(r.ok, false); assert.equal(r.error, 'MISSING_CONTEXT_COLUMNS'); assert.deepEqual(r.missing, [col]);
    assert.equal(describeSettlement(r)[0].severity, 'held');
    const d = detectReportType(f); assert.equal(d.type, 'settlement_v2'); assert.equal(d.confidence, 'probable'); assert.deepEqual(d.missing, [col]);
    const g = parseSettlement(f, { allowMissingContext: true }); assert.equal(g.ok, true); assert.equal(g.gaps[0].column, col); assert.equal(g.gaps[0].severity, 'needs_review');
    assert.equal(describeSettlement(g).some((x) => x.code.startsWith('GAP_MISSING_COLUMN_') && x.severity === 'held'), true);
  }
});

test('hybrid: V2 file plus a legacy-named column is read as V2, same findings, blind spot named', () => {
  const plain = file(base, { ...base, 'order-id': '2', amount: '5,00' });
  const withLegacy = plain.split('\n').map((l, i) => (l === '' ? l : l + '\t' + (i === 0 ? 'price-type' : 'x'))).join('\n');
  const a = parseSettlement(plain), b = parseSettlement(withLegacy);
  assert.equal(a.ok, true); assert.equal(b.ok, true);
  assert.deepEqual(b.rows, a.rows); assert.equal(b.stats.used, a.stats.used);
  assert.deepEqual(b.stats.legacyColumnsIgnored, ['price-type']); assert.deepEqual(a.stats.legacyColumnsIgnored, []);
  const d = Object.fromEntries(describeSettlement(b).map((x) => [x.code, x])); assert.match(d.LEGACY_COLUMNS_NOT_READ.text, /legacy-named columns \(price-type\), which were not read/);
  assert.equal(describeSettlement(a).some((x) => x.code === 'LEGACY_COLUMNS_NOT_READ'), false);
  // V1 refusal stays when the V2 amount columns are absent, even if only one is missing
  assert.equal(parseSettlement('settlement-id\tprice-type\tamount-type\tamount\nS\tx\ty\t1\n').error, 'OLD_FORMAT_V1');
});
test('missing optional columns are named, not silent', () => {
  const drop = (cols) => { const keep = H.filter((h) => !cols.includes(h)); return [keep.join('\t'), keep.map((h) => base[h] ?? '').join('\t')].join('\n') + '\n'; };
  const codes = (cols) => describeSettlement(parseSettlement(drop(cols))).map((x) => x.code);
  assert.ok(codes(['settlement-id']).includes('MISSING_COLUMN_SETTLEMENT_ID'));
  assert.ok(!codes([]).includes('MISSING_COLUMN_SETTLEMENT_ID')); assert.ok(codes([]).includes('MISSING_COLUMN_MARKETPLACE_NAME'));
  const withMp = describeSettlement(parseSettlement(file(base).replace('settlement-id\t', 'settlement-id\tmarketplace-name\t').replace('\nS1\t', '\nS1\tamazon.de\t'))).map((x) => x.code); assert.ok(!withMp.includes('MISSING_COLUMN_MARKETPLACE_NAME'));
  assert.ok(codes(['posted-date', 'posted-date-time']).includes('NO_POSTED_DATE_COLUMNS'));
  assert.ok(!codes(['posted-date']).includes('NO_POSTED_DATE_COLUMNS'));
});

test('seller-facing texts do not claim what Amazon does or does not publish; the limit is stated as ours', async () => {
  const { HELD_UNKNOWN_VALUE_TEXT, DICTIONARY_SOURCE } = await import('../../src/ingest/dictionary.js');
  assert.match(HELD_UNKNOWN_VALUE_TEXT, /The list is ours and incomplete, so a name that is not in it is kept as unclassified and never guessed/);
  assert.doesNotMatch(HELD_UNKNOWN_VALUE_TEXT + DICTIONARY_SOURCE, /Amazon (does not publish|publishes no)|community sources/);
  const odd = parseSettlement(file({ ...base, 'amount-type': 'Zzz', 'amount-description': 'Qqq' }));
  const t = describeSettlement(odd).find((x) => x.code === 'HELD_UNKNOWN_VALUE').text; assert.match(t, /ours and incomplete/); assert.doesNotMatch(t, /Amazon does not publish/);
});
