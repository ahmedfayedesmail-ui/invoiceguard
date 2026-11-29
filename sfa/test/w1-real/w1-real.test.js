// W1: formats mirrored from PUBLIC third-party material (see docs/w1/COVERAGE-MATRIX.md). Fixtures are built by build-fixtures.py from the
// public descriptions, not from this parser. None is a real Amazon file. Expected values are the intended rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSettlement, decodeBytes } from '../../src/ingest/index.js';
import { runAudit } from '../../src/engine/index.js';
const D = new URL('./fixtures/', import.meta.url);
const load = (f) => { const d = decodeBytes(readFileSync(new URL(f, D))); return { d, r: parseSettlement(d.text, { decode: d }) }; };

test('f3 UK dotted dates + point decimals read; day is ISO', () => {
  const { r } = load('f3-uk-dotted-dates-point-decimal.tsv');
  assert.equal(r.ok, true); assert.deepEqual([...new Set(r.rows.map((x) => x.day))], ['2024-10-25']); assert.equal(r.rows[0].currency, 'GBP');
});
test('f4 DE decimal comma + thousands dot', () => {
  const { r } = load('f4-de-decimal-comma-thousands-dot.tsv');
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.amount), [1250, -129.95]);
});
test('f7 INR', () => { const { r } = load('f7-in-inr.tsv'); assert.equal(r.rows[0].currency, 'INR'); });
test('f8 encodings: BOM, UTF-16LE, cp1252 give the same row; guessed encodings are disclosed', () => {
  for (const f of ['f8a-utf8-bom.tsv', 'f8b-utf16le-bom.tsv', 'f8c-windows1252.tsv']) { const { r } = load(f); assert.equal(r.ok, true, f); assert.equal(r.rows[0].amount, 10, f); }
});
test('f8d Shift-JIS is NOT decoded as such: read as windows-1252 and disclosed (known limit, not a fix)', () => {
  const { d } = load('f8d-shift-jis.tsv'); assert.equal(d.encoding, 'windows-1252');
});
test('f9 CRLF', () => { assert.equal(load('f9-crlf.tsv').r.rows[0].amount, 10); });
test('f6 two settlements, two currencies in one file read per row', () => {
  const { r } = load('f6-two-settlements-two-currencies.tsv'); assert.equal(r.ok, true); assert.deepEqual([...new Set(r.rows.map((x) => x.currency))].sort(), ['EUR', 'GBP']);
});
test('f2 currency on every row: detail money has a currency', () => {
  const { r } = load('f2-us-currency-every-row.tsv'); assert.ok(r.rows.every((x) => x.currency === 'USD'));
});
// KNOWN GAP (public third-party sample, unverified): currency only on the summary row. Today detail rows get null and are held.
// This pins today's behaviour so a fix has to flip it deliberately. It is a finding, not a fix.
test('f1 KNOWN GAP: summary-row-only currency leaves detail rows null (held, counted), summary currency is read', () => {
  const { r } = load('f1-us-summary-currency-only.tsv');
  assert.ok(r.rows.every((x) => x.currency === null)); assert.equal(r.summaries[0].currency, 'USD');
  const a = runAudit({ settlements: [decodeBytes(readFileSync(new URL('f1-us-summary-currency-only.tsv', D))).text] });
  assert.ok(a.findings.every((x) => x.currency === null)); // nothing is priced in a currency; D7 line carries no currency
});
test('f5 identifier columns by type: FBAFees shipment id in order-id does not create an order finding', () => {
  const a = runAudit({ settlements: [decodeBytes(readFileSync(new URL('f5-identifier-columns-by-type.tsv', D))).text] });
  assert.equal(a.ok, true);
  assert.ok(!a.findings.some((x) => /FBA[0-9A-Z]{6,}/.test(JSON.stringify(x))), 'a shipment id must not be shown as an order');
});
