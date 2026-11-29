// Column coverage against the PUBLISHED Amazon Flat File V2 settlement format.
//
// Source (fetched with a plain page fetch on 2026-11-29, not from memory):
//   https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement
//   Section "Flat File V2 Settlement Report", reportType GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2,
//   "Select to expand list of report attributes", the 24 columns, in this order:
//   settlement-id, settlement-start-date, settlement-end-date, deposit-date, total-amount, currency,
//   transaction-type, order-id, merchant-order-id, adjustment-id, shipment-id, marketplace-name,
//   amount-type, amount-description, amount, fulfillment-id, posted-date, posted-date-time,
//   order-item-code, merchant-order-item-id, merchant-adjustment-item-id, sku, quantity-purchased, promotion-id
//
// The fixture (fixtures/amazon-flat-file-v2-published-format.txt) is BUILT FROM THAT PUBLISHED COLUMN LIST. It is
// not a real seller report. It has awkward values on purpose: a negative amount, a blank amount cell, a fee line
// with no SKU, a second currency, and a description with a comma and double quotes.
//
// How "consumed" is proved: for each documented column, every non-blank data cell is replaced with a marker and the
// whole parse result is compared. A column that changes the result is consumed. A column that does not must be in
// DELIBERATELY_UNHANDLED below, with a reason. A documented column that is silently ignored fails this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSettlement, SETTLEMENT_COLUMNS } from '../../src/ingest/index.js';

const DOCUMENTED = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];

// Columns the parser reads but does not use for any finding. Each is a decision, with the reason.
const DELIBERATELY_UNHANDLED = {
  'settlement-start-date': 'period bounds are not used by any rule',
  'settlement-end-date': 'period bounds are not used by any rule',
  'deposit-date': 'payout date is not used by any rule',
  'merchant-order-id': 'the seller own order id; rules key on Amazon order-id',
  'adjustment-id': 'rules key on merchant-adjustment-item-id',
  'fulfillment-id': 'AFN or MFN flag; not used by any rule',
  'merchant-order-item-id': 'the seller own item id; rules key on order-item-code',
  'promotion-id': 'promotion detail is not used by any rule',
};

const FIX = new URL('./fixtures/amazon-flat-file-v2-published-format.txt', import.meta.url);
const text = fs.readFileSync(FIX, 'utf8');
const mutate = (col) => {
  const lines = text.split('\n'); const head = lines[0].split('\t'); const ix = head.indexOf(col);
  return lines.map((l, i) => { if (i === 0 || !l) return l; const c = l.split('\t'); if (c[ix]) c[ix] = 'MUT-' + i; return c.join('\t'); }).join('\n');
};
// posted-date is only the fallback when posted-date-time is blank or unreadable, so it is proved with that column blanked.
const FALLBACK_ONLY = { 'posted-date': 'posted-date-time' };
const blank = (src, col) => { const lines = src.split('\n'); const ix = lines[0].split('\t').indexOf(col); return lines.map((l, i) => { if (i === 0 || !l) return l; const c = l.split('\t'); c[ix] = ''; return c.join('\t'); }).join('\n'); };
const snap = (r) => JSON.stringify(r);

test('the fixture carries every documented column and the awkward values', () => {
  assert.deepEqual(text.split('\n')[0].split('\t'), DOCUMENTED);
  assert.ok(/\t-\d/.test(text), 'a negative amount');
  assert.ok(text.includes('\t\t\t\n') || /\tItemFees\tCommission\t\t/.test(text), 'a blank amount cell');
  assert.ok(text.includes('GBP') && text.includes('EUR'), 'two currencies');
  assert.ok(text.includes('Subscription "Pro", monthly fee'), 'a comma and quotes in a description');
  const feeNoSku = text.split('\n').find((l) => l.includes('other-transaction'));
  assert.equal(feeNoSku.split('\t')[DOCUMENTED.indexOf('sku')], '', 'a fee line with no SKU');
});

test('the parser knows every documented column and no more', () => {
  assert.deepEqual([...SETTLEMENT_COLUMNS].sort(), [...DOCUMENTED].sort());
});

test('the fixture parses, keeps the blank amount as not read, and never merges currencies', () => {
  const r = parseSettlement(text);
  assert.equal(r.ok, true);
  assert.equal(r.stats.badAmount, 1, 'the blank amount cell is counted, not read as 0');
  assert.deepEqual([...new Set(r.rows.map((x) => x.currency))].sort(), ['EUR', 'GBP']);
  assert.ok(r.rows.some((x) => x.desc.includes('"Pro", monthly')), 'comma and quotes survive');
});

test('every documented column is consumed or named in the deliberately-unhandled list', () => {
  const base = snap(parseSettlement(text));
  const silent = [];
  for (const col of DOCUMENTED) {
    let changed = snap(parseSettlement(mutate(col))) !== base;
    if (!changed && FALLBACK_ONLY[col]) { const noDt = blank(text, FALLBACK_ONLY[col]); const b2 = snap(parseSettlement(noDt)); const m = mutate(col).split('\n'); changed = snap(parseSettlement(blank(m.join('\n'), FALLBACK_ONLY[col]))) !== b2; }
    if (!changed && !(col in DELIBERATELY_UNHANDLED)) silent.push(col);
    if (changed && col in DELIBERATELY_UNHANDLED) assert.fail(`${col} is listed as unhandled but the parser uses it: remove it from the list`);
  }
  assert.deepEqual(silent, [], 'documented columns silently ignored: ' + silent.join(', '));
});

test('the unhandled list names only documented columns', () => {
  for (const c of Object.keys(DELIBERATELY_UNHANDLED)) assert.ok(DOCUMENTED.includes(c), c);
});
