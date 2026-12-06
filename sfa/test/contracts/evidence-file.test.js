// One skeleton, two finding renderers. The document that leaves the building must define its own numbers, carry a line id on
// every row, state its limits, and never print the same figure sentence twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidenceFile, buildMoneyEvidenceFile } from '../../src/report/evidence-file.js';

const count = (hay, needle) => hay.split(needle).length - 1;

test('a finding that describes itself renders in the shared skeleton', () => {
  const html = buildEvidenceFile({
    title: 'orders-2026-10.csv - October 2026 - evidence file',
    source: [{ label: 'Rows hashed', value: 'No file was uploaded. This is the SHA-256 of the generated rows as written one per line in this page', code: true }],
    figure: { statement: '12 orders waited longer than the usual step', definition: 'The count of orders whose wait between the two named steps was at least three times the median wait for that step.', calculation: 'median wait 2.1 days; 12 of 40 orders at or above 6.3 days', state: 'unverified', reason: '12 of 40 orders are too few to call the step slow.' },
    rows: [{ row: 2, lineId: 'abcdef1234567890', cells: [{ label: 'Order', value: 'A-1' }, { label: 'Wait', value: '6.4 days' }] }],
    refusals: [{ row: 9, column: 'date', value: '31/02/2026', reason: 'that day does not exist' }],
    limits: ['Nothing was compared with another report.'],
  });
  assert.match(html, /orders-2026-10\.csv - October 2026 - evidence file/);
  assert.match(html, /No file was uploaded\. This is the SHA-256 of the generated rows/);
  assert.match(html, /What this figure is: The count of orders/);
  assert.match(html, /How it was computed: median wait 2\.1 days/);
  assert.match(html, /<code>abcdef1234567890<\/code>/, 'the row does not carry its full line id');
  assert.equal(count(html, '<code>abcdef123456</code>'), 0, 'the line id is cut short in a document that leaves the building');
  assert.match(html, /that day does not exist/);
  assert.match(html, /Nothing was compared with another report\./);
  assert.equal(count(html, '12 orders waited longer than the usual step'), 1, 'the figure sentence is printed more than once');
  assert.ok(!/<script/i.test(html), 'the document carries a script');
  assert.ok(!/https?:\/\//i.test(html), 'the document reaches outside itself');
});

test('the money finding is one implementation of that interface, not a second document', () => {
  const records = [
    { id: 'id-one', source: { file: 'f.csv', row: 2 }, values: { day: '2026-11-03', reference: 'A', counterparty: 'X', amountMinor: 123456, currency: 'EUR' } },
    { id: 'id-two', source: { file: 'f.csv', row: 3 }, values: { day: '2026-11-04', reference: 'B', counterparty: 'Y', amountMinor: 8900, currency: 'EUR' } },
  ];
  const html = buildMoneyEvidenceFile({ file: 'f.csv', sha256: 'a'.repeat(64), records, refusals: [{ row: 5, key: 'amount', value: '0,005', reason: 'more precision than EUR allows' }], limits: [], period: 'November 2026' });
  assert.match(html, /f\.csv - November 2026 - evidence file/);
  assert.match(html, /1,234\.56 \+ 89\.00 = 132356 minor units/);
  assert.match(html, /Not verified - 1 row was refused/);
  assert.match(html, /<code>id-one<\/code>/);
  const longId = 'a'.repeat(64);
  const full = buildMoneyEvidenceFile({ file: 'f.csv', sha256: longId, records: [{ id: longId, source: { file: 'f.csv', row: 2 }, values: { amountMinor: 1, currency: 'EUR' } }], refusals: [], limits: [] });
  assert.match(full, new RegExp(`<code>${longId}</code>`), 'the money document cuts a 64 character line id');
  assert.equal(count(html, '1,323.56 EUR'), 1, 'the figure is printed more than once');
});
