// The neutral tabular reader and the connector boundary. A file that is not Amazon-shaped, with nothing to do with fees.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTable, toMinor, toDay } from '../../src/connectors/tabular.js';
import { exponentOf, exponentOrNull } from '../../src/contracts/currency.js';
import { csvGeneric } from '../../src/connectors/csv-generic.js';
import { validateConnector, createRegistry } from '../../src/connectors/contract.js';
import { observed } from '../../tools/lib/observed.mjs';

const FILE = new URL('../../fixtures/generic/vendor-invoices-2026-11.csv', import.meta.url).pathname;
const TEXT = readFileSync(FILE, 'utf8');
const MAP = { date: 'Invoice date', amount: 'Amount', currency: 'Currency', reference: 'Invoice no', counterparty: 'Vendor' };

test('money: integer minor units, separators by locale, nothing rounded', () => {
  assert.deepEqual(toMinor('1.234,56', 'EUR', 'eu'), { minor: 123456 });
  assert.deepEqual(toMinor('1234.56', 'EUR', 'us'), { minor: 123456 });
  assert.deepEqual(toMinor('-12,5', 'EUR', 'eu'), { minor: -1250 });
  assert.deepEqual(toMinor('100', 'JPY', 'eu'), { minor: 100 });
  assert.match(toMinor('0,005', 'EUR', 'eu').refused, /more precision than EUR allows/);
  assert.match(toMinor('1.2e3', 'EUR', 'eu').refused, /exponent/);
  assert.match(toMinor('1.234.56', 'EUR', 'eu').refused, /thousands separator is not between groups of three digits/);
  assert.match(toMinor('12,34', '€', 'eu').refused, /not an assigned ISO 4217 code/);
  assert.match(toMinor('12,34', 'ZZZ', 'eu').refused, /not an assigned ISO 4217 code/, 'an unassigned three-letter code is not a currency');
  assert.deepEqual(toMinor('12,34', 'eur', 'eu'), { minor: 1234 }, 'a lower-case code is the same currency');
  assert.equal(toMinor('', 'EUR', 'eu').empty, true);
});

test('dates: a declared format, and an ambiguous date is refused rather than assumed', () => {
  assert.deepEqual(toDay('2026-11-03', 'YYYY-MM-DD'), { day: '2026-11-03' });
  assert.match(toDay('2026-02-30', 'YYYY-MM-DD').refused, /not a real date/);
  assert.match(toDay('03/04/2026', 'DD/MM/YYYY').refused, /ambiguous/);
  assert.deepEqual(toDay('23/11/2026', 'DD/MM/YYYY'), { day: '2026-11-23' });
});

test('an ambiguous amount quotes the cell the file actually wrote, and both readings of that cell', () => {
  // A column that votes both ways settles nothing, so every value with a separator is held. The message must name the cell
  // in front of the seller, not a fixed example: it used to say "1.234 could be 1,234.00 or 1.23" whatever the file said.
  const text = 'Invoice date\tAmount\tCurrency\tInvoice no\tVendor\n2026-11-03\t10.00\tEUR\tA-1\tNorthwind\n2026-11-04\t10,00\tEUR\tA-2\tNorthwind\n2026-11-05\t12.345\tEUR\tA-3\tNorthwind\n';
  const out = readTable({ name: 'mixed-separators.csv', text, mapping: MAP, locale: 'eu', dateFormat: 'YYYY-MM-DD' });
  const amb = out.refusals.find((x) => x.value === '12.345');
  assert.ok(amb, 'the ambiguous cell was not held: ' + JSON.stringify(out.refusals));
  assert.match(amb.reason, /12\.345/, 'the message does not quote the cell: ' + amb.reason);
  assert.ok(!/1\.234/.test(amb.reason), 'the message names a value the file does not contain: ' + amb.reason);
  assert.match(amb.reason, /12345/, 'the message does not state the other reading of the cell: ' + amb.reason);
});

test('the reader reads the invoice list and refuses only what it cannot read', () => {
  const out = readTable({ name: 'vendor-invoices-2026-11.csv', text: TEXT, mapping: MAP, locale: 'eu', dateFormat: 'YYYY-MM-DD' });
  assert.equal(out.ok, true, out.reason);
  assert.equal(observed(out.records.length, 'records read from the invoice fixture'), out.records.length);
  assert.equal(out.records.length, 5);
  assert.equal(out.refusals.length, 2);
  assert.deepEqual(out.refusals.map((r) => r.row), [5, 6]);
  assert.match(out.refusals[0].reason, /more precision than EUR allows/);
  assert.match(out.refusals[1].reason, /exponent/);
  const first = out.records[0];
  assert.equal(first.values.amountMinor, 123456);
  assert.equal(first.values.day, '2026-11-03');
  assert.equal(first.values.counterparty, 'Northwind Supplies');
  assert.equal(first.source.file, 'vendor-invoices-2026-11.csv');
  assert.equal(first.source.row, 2);
  assert.match(first.source.sha256, /^[0-9a-f]{64}$/);
  assert.equal(first.raw.amount, '1.234,56', 'the raw cell text is kept next to the parsed value');
});

test('an empty amount is unknown, never zero, and the record still exists', () => {
  const out = readTable({ name: 'x.csv', text: TEXT, mapping: MAP, locale: 'eu', dateFormat: 'YYYY-MM-DD' });
  const missing = out.records.find((r) => r.values.reference === 'INV-2026-0047');
  assert.ok(missing, 'the row with no amount is not dropped');
  assert.equal(missing.values.amountMinor, null);
  assert.notEqual(missing.values.amountMinor, 0);
  assert.ok(out.limits.some((l) => /kept as unknown, never as zero/.test(l)));
});

test('a missing required column refuses the whole file, never a partial read', () => {
  const out = readTable({ name: 'x.csv', text: TEXT, mapping: { ...MAP, amount: 'Total due' }, locale: 'eu' });
  assert.equal(out.ok, false);
  assert.match(out.reason, /does not have the columns this connector needs/);
  assert.equal(out.records, undefined, 'no records are produced from a refused file');
});

test('an empty file, an unclosed quote and a header-only file are each refused or stated', () => {
  assert.equal(readTable({ name: 'e.csv', text: '', mapping: MAP }).ok, false);
  const q = readTable({ name: 'q.csv', text: 'a,b\n"unclosed,2\n', mapping: { a: 'a' } });
  assert.equal(q.refusals.length, 1);
  assert.match(q.refusals[0].reason, /unclosed quote/);
  const head = readTable({ name: 'h.csv', text: 'Invoice date;Amount;Currency\n', mapping: { date: 'Invoice date', amount: 'Amount', currency: 'Currency' }, locale: 'eu' });
  assert.equal(head.ok, true);
  assert.equal(head.records.length, 0);
  assert.ok(head.limits.some((l) => /header and no rows/.test(l)));
});

test('the connector contract refuses an incomplete connector and a duplicate id', () => {
  assert.equal(validateConnector(csvGeneric).ok, true);
  const broken = { ...csvGeneric, read: undefined };
  assert.equal(validateConnector(broken).ok, false);
  assert.throws(() => createRegistry([csvGeneric, csvGeneric]), /already registered/);
});

test('a file is claimed by the connector that recognises it, and a tie is reported rather than resolved', () => {
  const reg = createRegistry([csvGeneric]);
  const claim = reg.forFile(TEXT);
  assert.equal(claim.connector?.id, 'csv-generic');
  const twin = { ...csvGeneric, id: 'csv-twin' };
  const tie = createRegistry([csvGeneric, twin]).forFile(TEXT);
  assert.equal(tie.connector, null);
  assert.match(tie.why, /same confidence/);
});

test('an unassigned currency refuses instead of defaulting to two decimals', () => {
  // The engine's exponentOf keeps its ISO default for codes it does not list, which is right for a code that is a
  // currency and wrong for one that is not. exponentOrNull is the strict form every outside-facing boundary uses.
  assert.equal(exponentOf('ZZZ'), 2, 'the old behaviour: an unassigned code silently gets two decimals');
  assert.equal(exponentOrNull('ZZZ'), null);
  assert.equal(exponentOrNull('€'), null);
  assert.equal(exponentOrNull(''), null);
  assert.equal(exponentOrNull('EUR'), 2);
  assert.equal(exponentOrNull('JPY'), 0);
  assert.equal(exponentOrNull('KWD'), 3);
});
