// S10 (security review): the row budget must count line ends the way the reader splits them. A lone CR is a line end for the reader
// (src/ingest/reader.js), so a CR-only file of tiny rows read as ~1 line at preflight and then as millions of records at parse:
// a 40 MB file killed a 3 GB process (exit 137) while preflight said ok. Reproducer: tools/probes/cr-only-dos.mjs idea, kept here at small size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preflight, BUDGET, countLines } from '../../src/runtime/budget.js';
import { parseSettlement } from '../../src/index.js';
import { readTable } from '../../src/ingest/reader.js';
import { generate } from '../../gen/generate.js';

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
test('S10 CR CR LF is one line end; every CR of a run NOT followed by LF is its own line end (the reader\'s rule)', () => {
  assert.equal(countLines(enc('a\r\r\nb\r\r\nc')), 3); assert.equal(countLines(enc('a\r\rb')), 3); assert.equal(readTable('a\r\rb', { delimiter: '\t' }).records.length, 3);
});
test('S10 a long run of lone CRs is read in linear time (the reader used to rescan the whole run at every CR: 4x per doubling, a 6 MB file never finished)', () => {
  const t = Date.now(); const text = HDR + '\r' + '\r'.repeat(2_000_000); const r = readTable(text, { delimiter: '\t', maxRecords: 1_000_000 }); const ms = Date.now() - t;
  assert.ok(ms < 3000, 'reader took ' + ms + ' ms on 2M lone CRs'); assert.ok(r.counts.capped, 'cap not hit');
  const t2 = Date.now(); const c = countLines(enc(text)); assert.ok(Date.now() - t2 < 3000, 'countLines too slow'); assert.equal(c, 2_000_001, 'count of a 2M CR run: header line end plus every CR');
});
test('S10 differential fuzz: for text with no quote, readTable record count equals countLines, in UTF-8 and UTF-16 (both orders); one tokenizer rule', () => {
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const alpha = ['a', 'b', '\t', '\r', '\n', '\r', '\n']; let bad = [];
  for (let k = 0; k < 20000; k++) {
    const len = Math.floor(rnd() * 14); let t = ''; for (let i = 0; i < len; i++) t += alpha[Math.floor(rnd() * alpha.length)];
    const recs = t.length === 0 ? 0 : readTable(t, { delimiter: '\t' }).records.length;
    for (const [label, bytes] of [['utf8', enc(t)], ['u16le', utf16(t, true)], ['u16be', utf16(t, false)]]) { const c = t.length === 0 ? 0 : countLines(bytes); if (c !== recs) bad.push(`${label} ${JSON.stringify(t)} reader=${recs} count=${c}`); }
  }
  assert.deepEqual(bad.slice(0, 5), [], bad.length + ' disagreements');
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

// S10c: the engine calls parseSettlement(text, { maxRows: p.maxRows }) and p.maxRows is undefined by default. An explicit undefined in the options
// overwrote the default limit ({ ...LIMITS, ...opts }), so the engine path had NO row cap at all: 500,050 rows were read in full, silently, and the
// reader cap from S10 never applied. Reproduced through runAudit before the fix.
import { runAudit } from '../../src/engine.js';
test('S10c an option set to undefined does not remove a limit (parser and reader cap still apply)', () => {
  const r = parseSettlement(rows('\n'), { maxRows: undefined, maxBytes: undefined, overCap: 'refuse' });
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_ROWS', 'the row cap was lost when maxRows was passed as undefined');
});
test('S10c runAudit (which passes p.maxRows through) does not read more than the row cap: 500,050 rows of a valid shape', () => {
  const g = generate({ seed: 41, periodDays: 56, faults: [] }); const lines = g.files[0].split('\n'); const H = lines[0].split('\t'); const ix = (c) => H.indexOf(c);
  const tmpl = lines.slice(1).find((l) => l.split('\t')[ix('sku')] && /FBAPerUnit/.test(l)).split('\t'); const keep = new Set(['settlement-id', 'amount-type', 'amount-description', 'amount', 'transaction-type', 'sku', 'currency'].map(ix));
  const row = tmpl.map((v, k) => (keep.has(k) ? v : '')); row[ix('amount')] = '-1'; const line = row.join('\t');
  const text = lines[0] + '\n' + (line + '\n').repeat(BUDGET.maxRows + 50);
  const r = runAudit({ settlements: [text] });
  const read = (r.health?.files ?? []).map((f) => f.rows ?? 0);
  assert.ok((r.filesNotRead ?? []).length > 0 || r.ok === false || read.every((n) => n <= BUDGET.maxRows), 'runAudit read ' + JSON.stringify(read) + ' rows over the cap of ' + BUDGET.maxRows);
});
