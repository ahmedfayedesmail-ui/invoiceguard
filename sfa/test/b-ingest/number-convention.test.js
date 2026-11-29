// Number-convention analysis for settlement amounts (ingest/numbers.js, ingest/settlement.js).
// Amazon prints amounts in the marketplace locale: Spain and Germany use a DECIMAL COMMA and a DOT thousands
// separator ("95,00", "1.234,56"). Reading such a file with a dot parser turns 95,00 into 9500 and 1.234,56 into
// 1.234: confident wrong money. The convention is settled per file from the amounts present; a file that proves
// two conventions, or none, is REFUSED rather than guessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, parseAmount, analyzeConvention, classifyAmountShape } from '../../src/ingest/index.js';

// parseAmount: what each input reads as under each convention (null = rejected under that convention)
const READS = [
  ['95,00', null, 95],
  ['1.234,56', null, 1234.56],
  ['95.00', 95, null],
  ['1,234.56', 1234.56, null],
  ['1234.56', 1234.56, null],
  ['1234,56', null, 1234.56],
  ['1.234', 1.234, 1234],     // reads BOTH ways: the dangerous shape
  ['1,234', 1234, 1.234],     // reads BOTH ways
  ['1234', 1234, 1234],
  ['0,50', null, 0.5],
  ['0.50', 0.5, null],
  ['€95,00', null, null],     // currency symbol: never reinterpreted
  ['95,00 €', null, null],
  ['€ 1.234,56', null, null],
  ['1 234,56', null, 1234.56],  // non-breaking space is stripped, never a value by itself
  ['1 234.56', 1234.56, null],
  ['-95,00', null, -95],
  ['(95,00)', null, -95],
  ['95,00-', null, -95],
];
test('parseAmount reads each input under each convention exactly as pinned', () => {
  for (const [raw, dot, comma] of READS) {
    assert.equal(parseAmount(raw, 'dot'), dot, JSON.stringify(raw) + ' under dot');
    assert.equal(parseAmount(raw, 'comma'), comma, JSON.stringify(raw) + ' under comma');
  }
});

const SHAPES = [
  ['95,00', 'comma'], ['1.234,56', 'comma'], ['1234,56', 'comma'], ['0,50', 'comma'], ['1.234.567', 'comma'], ['1.234.567,89', 'comma'],
  ['95.00', 'dot'], ['1,234.56', 'dot'], ['1234.56', 'dot'], ['0.50', 'dot'], ['1,234,567', 'dot'], ['1,234,567.89', 'dot'],
  ['1.234', 'ambiguous'], ['1,234', 'ambiguous'], ['12.345', 'ambiguous'],
  ['1234', 'plain'], ['95', 'plain'],
  ['€95,00', 'invalid'], ['95,00 €', 'invalid'], ['abc', 'invalid'], ['1.23,456', 'invalid'], ['12.34.56', 'invalid'],
  ['', 'empty'], ['  ', 'empty'],
];
test('classifyAmountShape pins what each input proves', () => {
  for (const [raw, shape] of SHAPES) assert.equal(classifyAmountShape(raw), shape, JSON.stringify(raw));
});

test('analyzeConvention: one decisive value settles the file', () => {
  assert.equal(analyzeConvention(['95,00', '1.234,56', '1234']).status, 'consistent');
  assert.equal(analyzeConvention(['95,00', '1.234,56', '1234']).convention, 'comma');
  assert.equal(analyzeConvention(['95.00', '1,234.56']).convention, 'dot');
});
test('analyzeConvention: decisive values for BOTH conventions is mixed', () => {
  const a = analyzeConvention(['95,00', '95.00']);
  assert.equal(a.status, 'mixed');
  assert.ok(a.commaExample && a.dotExample);
});
test('analyzeConvention: only ambiguous values cannot settle the file', () => {
  assert.equal(analyzeConvention(['1.234', '2.345']).status, 'ambiguous');
  assert.equal(analyzeConvention(['1,234']).status, 'ambiguous');
  assert.equal(analyzeConvention(['1234', '95']).status, 'consistent'); // plain integers read the same both ways
  assert.equal(analyzeConvention(['1.234', '95,00']).status, 'consistent'); // one decisive value settles it
});

// Whole settlement files
const H = 'settlement-id\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\n';
const file = (amounts, total) => {
  let s = H + `S1\t${total}\tEUR\t\t\t\t\t\t\n`;
  amounts.forEach((a, i) => { s += `S1\t\tEUR\tOrder\t111-${i}\tItemPrice\tPrincipal\t${a}\t10.10.2024\n`; });
  return s;
};

test('ES decimal-comma file reads the amounts Amazon meant', () => {
  const r = parseSettlement(file(['95,00', '1.234,56'], '1.329,56'));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.convention, 'comma');
  assert.deepEqual(r.rows.map((w) => w.amount), [95, 1234.56]);
  assert.equal(r.reconcile[0].status, 'ok');
});
test('dot-convention file reads the amounts Amazon meant', () => {
  const r = parseSettlement(file(['95.00', '1,234.56'], '1,329.56'));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.convention, 'dot');
  assert.deepEqual(r.rows.map((w) => w.amount), [95, 1234.56]);
});
test('a thousands-looking value follows the settled convention', () => {
  const r = parseSettlement(file(['95,00', '1.234'], '1.329,00'));
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.rows.map((w) => w.amount), [95, 1234]); // "1.234" is ES thousands here, not 1.234
});
test('spaces around separators are stripped before the convention is settled', () => {
  const r = parseSettlement(file(['1 234,56'], '1 234,56'));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.convention, 'comma');
  assert.deepEqual(r.rows.map((w) => w.amount), [1234.56]);
});
test('the summary total helps settle the convention', () => {
  const r = parseSettlement(file(['1234', '95'], '1.329,00'));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.convention, 'comma');
});

test('REFUSED: only "1.234"-style values, nothing settles the convention', () => {
  const r = parseSettlement(file(['1.234', '2.345'], '3.579'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
  assert.match(r.message, /"\d\.\d{3}"/);     // names an actual value that made it ambiguous
  assert.match(r.message, /not read/);
  assert.match(r.message, /factor of a thousand/);
  assert.match(r.message, /as downloaded/i);   // says what the seller can do
});
test('REFUSED: only "1,234"-style values', () => {
  const r = parseSettlement(file(['1,234'], '1,234'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
});
test('REFUSED: one file proving both conventions, equal counts', () => {
  const r = parseSettlement(file(['95,00', '95.00'], '190,00'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
  assert.match(r.message, /comma/);
  assert.match(r.message, /dot/);
});
test('REFUSED: mixed file with a majority, no majority vote', () => {
  const r = parseSettlement(file(['95,00', '10,00', '5.00'], '110,00'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
});
test('REFUSED: dot file with a single comma-formatted row', () => {
  const r = parseSettlement(file(['95.00', '10.00', '5,00'], '110.00'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
});

test('currency symbols are never reinterpreted: the row is counted unreadable, the rest of the file parses', () => {
  const r = parseSettlement(file(['95,00', '€10,00'], '105,00'));
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.rows.map((w) => w.amount), [95]);
  assert.equal(r.stats.badAmount, 1);
});
test('a file whose every amount carries a currency symbol is refused, not zeroed', () => {
  const r = parseSettlement(file(['€95,00'], '€95,00'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'NO_ROWS');
});
test('REFUSED: a single ambiguous amount and no summary row at all - no fallback guess', () => {
  const s = H + 'S1\t\tEUR\tOrder\t111-0\tItemPrice\tPrincipal\t1.234\t10.10.2024\n';
  const r = parseSettlement(s);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
});
test('integer-only file parses under either convention (both read it the same)', () => {
  const r = parseSettlement(file(['1234', '95'], '1329'));
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.rows.map((w) => w.amount), [1234, 95]);
});
