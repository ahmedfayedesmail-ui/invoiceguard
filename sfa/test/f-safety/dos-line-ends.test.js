// S10 (security review): the row budget must count line ends the way the reader splits them. A lone CR is a line end for the reader
// (src/ingest/reader.js), so a CR-only file of tiny rows read as ~1 line at preflight and then as millions of records at parse:
// a 40 MB file killed a 3 GB process (exit 137) while preflight said ok. Reproducer: tools/probes/cr-only-dos.mjs idea, kept here at small size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preflight, BUDGET, countLines } from '../../src/runtime/budget.js';
import { parseSettlement } from '../../src/index.js';
import { readTable } from '../../src/ingest/reader.js';

const HDR = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'].join('\t');
const N = BUDGET.maxRows + 100;
const enc = (s) => new TextEncoder().encode(s);
const utf16 = (s, le = true) => { const u = new Uint8Array(2 + s.length * 2); u[0] = le ? 0xFF : 0xFE; u[1] = le ? 0xFE : 0xFF; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[2 + i * 2] = le ? c & 255 : c >> 8; u[3 + i * 2] = le ? c >> 8 : c & 255; } return u; };
const rows = (eol) => HDR + eol + ('x' + eol).repeat(N);

test('S10 control: an LF file with too many rows is refused at preflight (so the check below can fail)', () => {
  const r = preflight([{ name: 'a.txt', bytes: enc(rows('\n')) }]); assert.equal(r.ok, false); assert.equal(r.code, 'OVER_BUDGET');
});
test('S10 control: CRLF counts the same as LF', () => {
  assert.equal(countLines(enc(rows('\r\n'))), countLines(enc(rows('\n'))));
});
test('S10 a CR-only file is counted by its line ends and refused at preflight', () => {
  assert.equal(countLines(enc(rows('\r'))), countLines(enc(rows('\n'))), 'CR-only file counts as one line');
  const r = preflight([{ name: 'a.txt', bytes: enc(rows('\r')) }]); assert.equal(r.ok, false, 'a CR-only file over the row budget passed preflight'); assert.equal(r.code, 'OVER_BUDGET');
});
test('S10 CR CR LF is one line end, a run of CR with no LF is one line end (same as the reader)', () => {
  assert.equal(countLines(enc('a\r\r\nb\r\r\nc')), 3); assert.equal(countLines(enc('a\r\rb')), 2);
});
test('S10 UTF-16 CR-only files are counted the same way, both byte orders', () => {
  for (const le of [true, false]) assert.equal(countLines(utf16(rows('\r'), le)), countLines(enc(rows('\n'))), 'utf16 le=' + le);
});
test('S10 the parser stops at the row cap instead of building every record first', () => {
  const t = readTable(rows('\r'), { delimiter: '\t', maxRecords: 1000 });
  assert.ok(t.records.length <= 1001, 'readTable built ' + t.records.length + ' records over a cap of 1000'); assert.equal(t.counts.capped, true);
  const r = parseSettlement(rows('\r'), { overCap: 'refuse' }); assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS');
  const f = parseSettlement(rows('\r')); assert.ok(f.ok === false || (f.stats?.rows ?? f.rows?.length ?? 0) <= BUDGET.maxRows + 1, 'the facade read past the cap');
});
