// A column that holds a date is typed as a date. The catalogue typed the two exchange-rate DATE columns as decimal, so an ingest that trusted the type
// would have parsed a date as a number. The types are still marked unverified (the Amazon pages give none), but they must at least be the right kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPORT_SCHEMAS } from '../../src/data/report-schemas.js';

const col = (schemaId, key) => REPORT_SCHEMAS.find((s) => s.id === schemaId).columns.find((c) => c.key === key);

test('SD-1 the two exchange-rate date columns are dates, and their rate columns stay decimals', () => {
  assert.equal(col('vat_calculation', 'invoice-level-exchange-rate-date').type, 'date');
  assert.equal(col('vat_transactions', 'vat-inv-exchange-rate-date').type, 'date');
  assert.equal(col('vat_calculation', 'invoice-level-exchange-rate').type, 'decimal');
  assert.equal(col('vat_transactions', 'vat-inv-exchange-rate').type, 'decimal');
  assert.equal(col('vat_calculation', 'invoice-level-exchange-rate-date').typeVerified, false, 'the type is still not an Amazon fact');
});

// A column whose key ends in -date is typed date or unverified, never decimal, integer or string. The e-invoice "last updated" column was the one string-typed date and is a date too (parent ruling 12:10).
test('SD-2 no column named *-date is typed as anything but a date (or unverified)', () => {
  const bad = [];
  for (const s of REPORT_SCHEMAS) for (const c of s.columns ?? []) if (/-date$/.test(c.key) && !['date', 'unverified'].includes(c.type) ) bad.push(`${s.id}:${c.key}:${c.type}`);
  assert.deepEqual(bad, []);
});
