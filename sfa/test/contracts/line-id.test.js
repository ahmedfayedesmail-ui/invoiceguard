// A line id must survive the file being re-exported, and must be the same for the same line in two documents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lineId } from '../../src/contracts/line-id.js';

const L = { day: '2026-11-03', amountMinor: 123456, currency: 'EUR', reference: 'INV-2026-0042', counterparty: 'Northwind Supplies' };

test('the id is stable for the same line and different for a different one', () => {
  assert.equal(lineId({ ...L }), lineId({ ...L }));
  assert.notEqual(lineId({ ...L }), lineId({ ...L, amountMinor: 123457 }));
  assert.notEqual(lineId({ ...L }), lineId({ ...L, reference: 'INV-2026-0043' }));
  assert.match(lineId(L), /^[0-9a-f]{64}$/);
});

test('formatting that a re-export changes does not change the id', () => {
  assert.equal(lineId({ ...L, counterparty: '  Northwind   Supplies ' }), lineId(L), 'whitespace changed the id');
  assert.equal(lineId({ ...L, currency: 'eur' }), lineId(L), 'the case of the currency code changed the id');
});

test('a line with no amount still has an id, and it is not the id of a line with a zero amount', () => {
  const none = lineId({ ...L, amountMinor: null });
  assert.match(none, /^[0-9a-f]{64}$/);
  assert.notEqual(none, lineId({ ...L, amountMinor: 0 }), 'an unknown amount must not share an id with a zero');
});

test('the same line in two documents has the same id, which is what makes a duplicate visible', () => {
  assert.equal(lineId({ document: 'one.csv', ...L }), lineId({ document: 'two.csv', ...L }));
});
