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
  // The old sentence claimed the download carries decimals, which is false for this file. A second report cannot settle one file's
  // format either (parent ruling, 02:26), so the remedy is now the one action that exists: download it again and add it unopened.
  assert.match(r.message, /download it from Amazon again and add it unopened/);   // says what the seller can do
  assert.doesNotMatch(r.message, /Add the same .*report/);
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

// The same per-file convention rules in the other readers: Fee Preview and the evidence reports
// (Reimbursements, Inventory Ledger, Customer Returns). One helper, one pair of sentences.
import { parseFeePreview, parseReimbursements, parseCustomerReturns } from '../../src/ingest/index.js';

const FPH = 'sku\tfnsku\tasin\tamazon-store\tyour-price\tcurrency\texpected-fulfillment-fee-per-unit';
const fp = (rows) => FPH + '\n' + rows.map((r) => r.join('\t')).join('\n') + '\n';
test('fee preview: decimal-comma file reads the prices Amazon meant', () => {
  const r = parseFeePreview(fp([['ES-1', 'X0', 'B0', 'Amazon.es', '24,95', 'EUR', '3,45']]));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rows[0].price, 24.95);
  assert.equal(r.rows[0].expectedFee, 3.45);
});
test('fee preview REFUSED: mixed number formats', () => {
  const r = parseFeePreview(fp([['A-1', 'X0', 'B0', 'Amazon.es', '24,95', 'EUR', '3,45'], ['A-2', 'X1', 'B1', 'Amazon.es', '19.99', 'EUR', '3.22']]));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
});
test('fee preview REFUSED: only ambiguous amounts', () => {
  const r = parseFeePreview(fp([['A-1', 'X0', 'B0', 'Amazon.es', '1.234', 'EUR', '2.345']]));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
});

const RBH = ['approval-date', 'reimbursement-id', 'case-id', 'amazon-order-id', 'reason', 'sku', 'fnsku', 'asin', 'product-name', 'condition', 'currency-unit', 'amount-per-unit', 'amount-total', 'quantity-reimbursed-cash', 'quantity-reimbursed-inventory', 'quantity-reimbursed-total'];
const rb = (rows) => RBH.join('\t') + '\n' + rows.map((o) => RBH.map((h) => o[h] ?? '').join('\t')).join('\n') + '\n';
const RB1 = { 'approval-date': '2026-03-20', 'reimbursement-id': 'R1', 'amazon-order-id': '111-1', sku: 'A-1', 'currency-unit': 'EUR', 'amount-per-unit': '10,00', 'amount-total': '20,00', 'quantity-reimbursed-total': '2' };
test('reimbursements: decimal-comma amounts read as Amazon meant', () => {
  const r = parseReimbursements(rb([RB1]));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rows[0].amountTotal, 20);
});
test('reimbursements REFUSED: mixed number formats', () => {
  const r = parseReimbursements(rb([RB1, { ...RB1, 'reimbursement-id': 'R2', 'amount-total': '5.00' }]));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
});
test('reimbursements REFUSED: only ambiguous amounts', () => {
  const r = parseReimbursements(rb([{ ...RB1, 'amount-per-unit': '1.234', 'amount-total': '1.234' }]));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
});
test('customer returns (no amount columns) is untouched by the convention rules', () => {
  const CRH = ['return-date', 'order-id', 'sku', 'asin', 'fnsku', 'product-name', 'quantity', 'fulfillment-center-id', 'detailed-disposition', 'reason', 'status', 'license-plate-number', 'customer-comments'];
  const s = CRH.join('\t') + '\n' + ['2026-03-20', '111-1', 'A-1', 'B0', 'X0', 'p', '1', 'FC1', 'SELLABLE', 'r', 'OK', 'LP1', 'c'].join('\t') + '\n';
  const r = parseCustomerReturns(s);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rows.length, 1);
});

// S-26: the refusal never echoes an unbounded or odd cell. Only [0-9.,+-] up to 64 chars is printed;
// anything else is named by position. No sanitise-and-truncate middle path.
test('S-26: a 3,000-digit cell is named by position, never echoed, in MIXED_NUMBER_FORMATS', () => {
  const huge = '1.' + '1'.repeat(2998); // decisive dot, 3000 chars
  const r = parseSettlement(file(['95,00', huge], '95,00'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MIXED_NUMBER_FORMATS');
  assert.ok(r.message.length < 600, 'the refusal stays bounded, got ' + r.message.length);
  assert.ok(!r.message.includes('1111'), 'the cell is not echoed');
  assert.match(r.message, /"amount \d+"/);
});
test('S-26: a cell outside [0-9.,+-] is named by position in AMBIGUOUS_NUMBER_FORMAT', () => {
  const r = parseSettlement(file(['(1.234)'], '(1.234)')); // parentheses: a real negative shape, outside the echo class
  assert.equal(r.ok, false);
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
  assert.ok(!r.message.includes('(1.234)'), 'the cell is not echoed');
  assert.match(r.message, /"amount \d+"/);
});
test('S-26: a plain numeric ambiguous value is still echoed', () => {
  const r = parseSettlement(file(['1.234'], '1.234'));
  assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT');
  assert.match(r.message, /"1\.234"/);
});
test('S-26: analyzeConvention never stores an unprintable example', () => {
  const a = analyzeConvention(['1.' + '2'.repeat(5000), '95,00']);
  assert.equal(a.status, 'mixed');
  assert.match(a.dotExample, /^amount \d+$/);
  assert.equal(a.commaExample, '95,00');
});
