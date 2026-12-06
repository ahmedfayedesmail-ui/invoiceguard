// A refusal states what was observed, not what the author guessed, and the remedy must be able to work given only what was observed.
// The three messages a person meets first when the file is not a settlement report: an unrecognised file, a first line with no header, and a
// declared-dimensions header that is one column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectReportType } from '../../src/ingest/detect.js';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { validateDeclared } from '../../src/ingest/declared.js';
import { parseReimbursements, parseFeePreview } from '../../src/ingest/index.js';

const bytes = (...n) => new Uint8Array(n);

test('an unrecognised file names the kind of file it is, from its own bytes', () => {
  const pdf = detectReportType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x0a, 0x41));
  assert.equal(pdf.type, 'unknown');
  assert.match(pdf.message, /^This is a PDF, not a report this tool reads\./);
  assert.match(pdf.message, /download the report as a tab-delimited text file/);
  const zip = detectReportType(bytes(0x50, 0x4b, 0x03, 0x04, 0x00, 0x00));
  assert.match(zip.message, /spreadsheet or a zip file/);
  const img = detectReportType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a));
  assert.match(img.message, /^This is an image/);
  const html = detectReportType('<html><body>hello</body></html>');
  assert.match(html.message, /web page/);
  // The old sentence guessed nothing and said nothing: it is gone.
  for (const r of [pdf, zip, img, html]) assert.doesNotMatch(r.message, /was not recognised|Choose which report it is/);
});

test('an unrecognised text file states the columns it saw and where to go next', () => {
  const one = detectReportType('a\nb\n');
  assert.match(one.message, /single column, so no column separator was found/);
  assert.match(one.message, /save it as tab-delimited text/);
  const three = detectReportType('a\tb\tc\n1\t2\t3\n');
  assert.match(three.message, /^The first line has 3 columns, and they do not match any report this tool reads\./);
  assert.match(three.message, /download it again from Seller Central and add it without opening it in a spreadsheet/);
});

test('settlement: a first line with too few cells says what it has, not why', () => {
  const two = parseSettlement('a\tb\n1\t2\n');
  assert.equal(two.ok, false); assert.equal(two.error, 'NOT_TSV');
  assert.match(two.message, /^The first line has 2 columns separated by tabs\./);
  assert.match(two.message, /has 24 named columns on its first line/);
  assert.doesNotMatch(two.message, /not a tab-delimited header/, 'the old sentence named no cause and offered no alternative');
  const one = parseSettlement('just one column\n1\n');
  assert.match(one.message, /^The first line has a single column/);
});

test('declared: a header that is one column is a separator problem, not a list of missing columns', () => {
  const r = validateDeclared('sku;longest;median;shortest;dimUnit;weight;weightUnit\nA;3;2;1;cm;1;kg\n');
  assert.equal(r.ok, false); assert.equal(r.error, 'MISSING_COLUMNS');
  assert.match(r.message, /header row is a single column, so no separator was found/);
  assert.match(r.message, /save it as tab- or comma-separated text/);
  assert.doesNotMatch(r.message, /is missing 7 columns/, 'people renamed columns instead of re-exporting, because the sentence told them to');
  // A real list of missing columns still gets the column list.
  assert.match(validateDeclared('sku,longest\nA,1\n').message, /missing 5 columns: median, shortest/);
});

test('a first line with no tabs says what it has, and never tells anyone to re-save an export in a spreadsheet', () => {
  const rb = parseReimbursements('reimbursement-id,amount-total,sku\nR,1,A\n');
  assert.equal(rb.ok, false); assert.equal(rb.error, 'NOT_TSV');
  assert.match(rb.message, /has a single column separated by commas/);
  assert.match(rb.message, /Download it from Seller Central again and add it unopened/);
  assert.doesNotMatch(rb.message, /not tab-delimited/, 'the old sentence asserted a cause it could not see');
  const fp = parseFeePreview('sku,asin,fnsku\nA,B,C\n');
  assert.equal(fp.ok, false); assert.equal(fp.error, 'NOT_TSV');
  assert.match(fp.message, /has a single column separated by commas/);
  assert.doesNotMatch(fp.message, /re-saved from a spreadsheet/);
});
