import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBankStatement } from '../src/platform/bank-statement.js';

const profile = {
  confirmed: true,
  delimiter: 'semicolon',
  dateOrder: 'DMY',
  decimal: ',',
  thousands: '.',
  amountMode: 'absolute-with-direction',
  directionValues: { CREDIT: ['CREDIT', 'HABER'], DEBIT: ['DEBIT', 'DEBE'] },
  columns: {
    date: 'Booking Date', amount: 'Amount', currency: 'Currency',
    reference: 'Reference', transactionId: 'Transaction ID', direction: 'Direction'
  }
};

test('auto-detects semicolon headers in CR-only bank exports', () => {
  const input = [
    'Booking Date;Amount;Currency;Reference;Transaction ID;Direction',
    '06/12/2026;10,25;EUR;INV-1;tx-1;CREDIT',
    '06/12/2026;1,00;EUR;INV-2;tx-2;CREDIT'
  ].join('\\r');
  const out = parseBankStatement(input, { ...profile, delimiter: 'auto' });
  assert.equal(out.source.delimiter, ';');
  assert.equal(out.acceptedCount, 2);
  assert.equal(out.totalsByCurrency.EUR.creditMinor, 1125);
});

test('parses an explicitly mapped EUR statement using decimal comma and thousands dot', () => {
  const input = [
    'Booking Date;Amount;Currency;Reference;Transaction ID;Direction',
    '06/12/2026;1.234,50;EUR;INV-100;tx-1;CREDIT'
  ].join('\n');
  const out = parseBankStatement(input, profile);
  assert.equal(out.acceptedCount, 1);
  assert.equal(out.rejectedCount, 0);
  assert.equal(out.rows[0].amountMinor, 123450);
  assert.equal(out.rows[0].currency, 'EUR');
  assert.equal(out.totalsByCurrency.EUR.creditMinor, 123450);
});

test('sums multiple credits and debits as exact integer minor units', () => {
  const input = [
    'Booking Date;Amount;Currency;Reference;Transaction ID;Direction',
    '06/12/2026;10,25;EUR;INV-1;tx-1;CREDIT',
    '06/12/2026;2,10;EUR;INV-2;tx-2;CREDIT',
    '06/12/2026;1,05;EUR;FEE;tx-3;DEBIT'
  ].join('\n');
  const out = parseBankStatement(input, profile);
  assert.equal(out.acceptedCount, 3);
  assert.equal(out.totalsByCurrency.EUR.creditMinor, 1235);
  assert.equal(out.totalsByCurrency.EUR.debitMinor, 105);
});

test('respects three-decimal currency precision and rejects excess fractional digits', () => {
  const input = [
    'Date,Amount,Currency,Reference',
    '2026-12-01,12.345,KWD,INV-1',
    '2026-12-02,1.2345,KWD,INV-2'
  ].join('\n');
  const out = parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(out.acceptedCount, 1);
  assert.equal(out.rejectedCount, 1);
  assert.equal(out.rows[0].amountMinor, 12345);
});

test('withholds every occurrence of a duplicate stable transaction ID', () => {
  const input = [
    'Booking Date;Amount;Currency;Reference;Transaction ID;Direction',
    '06/12/2026;10,00;EUR;INV-1;duplicate-id;CREDIT',
    '06/12/2026;10,00;EUR;INV-1;duplicate-id;CREDIT'
  ].join('\n');
  const out = parseBankStatement(input, profile);
  assert.equal(out.acceptedCount, 0);
  assert.equal(out.rejectedCount, 2);
  assert.ok(out.rejected.every(row => row.reasons.some(reason => reason.includes('Duplicate transaction ID'))));
});

test('does not invent currency or accept an unconfirmed mapping', () => {
  const input = 'Booking Date;Amount;Currency;Reference;Transaction ID;Direction\n06/12/2026;10,00;EUR;INV-1;tx-1;CREDIT';
  assert.throws(() => parseBankStatement(input, { ...profile, confirmed: false }), /confirmed/);
  const noCurrency = input.replace(';EUR;', ';;');
  const out = parseBankStatement(noCurrency, profile);
  assert.equal(out.acceptedCount, 0);
  assert.equal(out.rejectedCount, 1);
  assert.ok(out.rejected[0].reasons.some(reason => reason.includes('Currency')));
});

test('rejects totals that would exceed JavaScript safe integer precision', () => {
  const input = [
    'Booking Date;Amount;Currency;Reference;Transaction ID;Direction',
    '06/12/2026;90071992547409,90;EUR;INV-1;tx-1;CREDIT',
    '06/12/2026;90071992547409,90;EUR;INV-2;tx-2;CREDIT'
  ].join('\n');
  assert.throws(() => parseBankStatement(input, profile), /safe integer precision/);
});


test('parses quoted multiline descriptions and escaped quote characters without shifting row provenance', () => {
  const input = [
    'Booking Date,Amount,Currency,Reference,Description',
    '2026-12-06,12.50,EUR,INV-1,"Service fee',
    'including ""manual"" adjustment"'
  ].join('\n');
  const out = parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Booking Date', amount: 'Amount', currency: 'Currency', reference: 'Reference', description: 'Description' }
  });
  assert.equal(out.acceptedCount, 1);
  assert.equal(out.rows[0].row, 2);
  assert.equal(out.rows[0].description, 'Service fee\nincluding "manual" adjustment');
});

test('rejects malformed or unterminated quoted fields rather than guessing', () => {
  const input = [
    'Date,Amount,Currency,Reference',
    '2026-12-06,12.50,EUR,INV-1,"unfinished'
  ].join('\n');
  assert.throws(() => parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  }), /unterminated quoted field/);
});


test('uses the pinned ISO minor-unit exponent for zero-, three- and four-decimal codes', () => {
  const make = (currency, amount, ref) => [
    'Date,Amount,Currency,Reference',
    '2026-12-06,' + amount + ',' + currency + ',' + ref
  ].join('\n');
  const parse = (currency, amount) => parseBankStatement(make(currency, amount, 'INV-1'), {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(parse('JPY', '1234').rows[0].amountMinor, 1234);
  assert.equal(parse('CLF', '1.2345').rows[0].amountMinor, 12345);
  assert.equal(parse('KWD', '1.234').rows[0].amountMinor, 1234);
  assert.equal(parse('EUR', '1.23').rows[0].amountMinor, 123);
});

test('does not assume two decimals for unknown or N.A. currency codes; only an explicit profile override permits parsing', () => {
  const make = (currency, amount) => [
    'Date,Amount,Currency,Reference',
    '2026-12-06,' + amount + ',' + currency + ',INV-1'
  ].join('\n');
  const parse = (currency, amount, overrides) => parseBankStatement(make(currency, amount), {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    currencyPrecisionOverrides: overrides,
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(parse('XXX', '1.00').acceptedCount, 0);
  assert.equal(parse('ZZZ', '1.00').acceptedCount, 0);
  assert.equal(parse('ZZZ', '1.00', { ZZZ: 2 }).rows[0].amountMinor, 100);
  assert.equal(parse('XXX', '1.00', { XXX: 2 }).acceptedCount, 0);
});

test('uses explicit currency precision overrides for provider-specific amount conventions', () => {
  const input = 'Date,Amount,Currency,Reference\n2026-12-06,5.00,ISK,TX-1';
  const out = parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    currencyPrecisionOverrides: { ISK: 2 },
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(out.rows[0].amountMinor, 500);
  assert.equal(out.rows[0].currencyPrecisionSource, 'SELLER_CONFIRMED_PROVIDER_OVERRIDE');
});


test('blank physical records are accounted as ignored and never silently dropped', () => {
  const input = [
    '',
    'Date,Amount,Currency,Reference',
    '',
    '2026-12-06,10.00,EUR,INV-1',
    '   ',
    '2026-12-06,20.00,EUR,INV-2'
  ].join('\n');
  const out = parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(out.acceptedCount, 2);
  assert.equal(out.sourceRecordCount, 4);
  assert.equal(out.ignoredCount, 2);
  assert.deepEqual(out.ignoredRows.map(x => x.row), [3, 5]);
  assert.equal(out.leadingBlankLineCount, 1);
  assert.equal(out.status, 'PARTIAL_REVIEW');
});

test('blank physical records count toward the safe row limit', () => {
  const lines = ['Date,Amount,Currency,Reference'];
  // join() does not emit a final empty physical record; add one extra empty cell to create 20,001 blank records.
  for (let i = 0; i < 20002; i++) lines.push('');
  const input = lines.join('\n');
  assert.throws(() => parseBankStatement(input, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '',
    amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  }), /20,000-row safe preview limit/);
});
