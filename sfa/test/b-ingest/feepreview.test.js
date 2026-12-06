import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeePreview, feePreviewLookup, describeFeePreviewContribution, describeFeePreview, detectReportType } from '../../src/ingest/index.js';

const US = ['sku', 'fnsku', 'asin', 'amazon-store', 'product-name', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-fee-total', 'estimated-referral-fee-per-unit', 'product-size-tier', 'expected-fulfillment-fee-per-unit'];
const row = (o) => US.map((h) => o[h] ?? '').join('\t');
const good = { fnsku: 'X00', asin: 'B0AAA', 'amazon-store': 'US', 'your-price': '19.99', 'longest-side': '10', 'median-side': '6', 'shortest-side': '2', 'unit-of-dimension': 'inches', 'item-package-weight': '0.5', 'unit-of-weight': 'pounds', currency: 'USD', 'estimated-fee-total': '5.10', 'estimated-referral-fee-per-unit': '3.00', 'product-size-tier': 'Small standard', 'expected-fulfillment-fee-per-unit': '3.22' };
const f = (...rows) => [US.join('\t'), ...rows.map(row)].join('\n') + '\n';

test('fee preview: full row is read with provenance, expected fee, dimensions, weight, units', () => {
  const r = parseFeePreview(f({ ...good, sku: 'A-1' }, { ...good, sku: 'B-2', 'expected-fulfillment-fee-per-unit': '' }), { fileName: 'fp.txt' });
  assert.equal(r.ok, true); assert.equal(r.rows.length, 2);
  const a = r.rows[0]; assert.deepEqual([a.source, a.fileName, a.line], ['fee_preview', 'fp.txt', 2]);
  assert.equal(a.expectedFee, 3.22); assert.equal(a.expectedFeeColumn, 'expected-fulfillment-fee-per-unit'); assert.equal(a.dimUnitNorm, 'in'); assert.equal(a.weightUnitNorm, 'lb'); assert.equal(a.hasDims, true); assert.equal(a.hasWeight, true); assert.equal(a.fnsku, 'X00'); assert.equal(a.asin, 'B0AAA');
  assert.equal(r.rows[1].expectedFee, null); assert.equal(r.stats.withExpectedFee, 1); assert.equal(r.stats.withDims, 2);
  const c = Object.fromEntries(describeFeePreviewContribution(r).map((x) => [x.code, x])); assert.match(c.FP_EXPECTED_FEE.text, /Amazon's own expected fulfilment fee/); assert.match(c.FP_DIMS.text, /not what the product measures/);
});
test('fee preview: EU header spelling and comma decimals, underscore headers', () => {
  const h = 'sku\tasin\tfnsku\tamazon_store\tyour_price\texpected_domestic_fulfilment_fee_per_unit\tlongest_side\tmedian_side\tshortest_side\tunit_of_dimension\titem_package_weight\tunit_of_weight';
  const r = parseFeePreview(h + '\nES-1\tB0\tX0\tAmazon.es\t24,95\t3,45\t30\t20\t10\tcentimeters\t1,2\tkilograms\n');
  assert.equal(r.ok, true); const a = r.rows[0]; assert.equal(a.expectedFee, 3.45); assert.equal(a.expectedFeeColumn, 'expected-domestic-fulfilment-fee-per-unit'); assert.equal(a.price, 24.95); assert.equal(a.weight, 1.2); assert.equal(a.dimUnitNorm, 'cm'); assert.equal(a.weightUnitNorm, 'kg');
});
test('fee preview: no expected-fee column is said plainly', () => {
  const r = parseFeePreview('sku\tasin\tfnsku\tyour-price\nA\tB\tC\t1.00\n'); assert.equal(r.ok, true); assert.equal(r.expectedFeeColumn, null);
  assert.equal(describeFeePreviewContribution(r).some((x) => x.code === 'FP_NO_EXPECTED_FEE_COLUMN'), true);
});
test('fee preview: unknown or wrong schema is refused loudly with a named code', () => {
  assert.equal(parseFeePreview('sku\tnote\nA\thello\n').error, 'UNKNOWN_SCHEMA');
  assert.equal(parseFeePreview('settlement-id\tsku\tamount-type\tamount-description\tamount\nS\tA\ta\tb\t1\n').error, 'WRONG_REPORT');
  assert.equal(parseFeePreview('reimbursement-id\tamount-per-unit\tamount-total\tsku\n1\t1\t1\tA\n').error, 'WRONG_REPORT');
  assert.equal(parseFeePreview('asin\tfnsku\nA\tB\n').error, 'MISSING_COLUMNS');
  assert.equal(parseFeePreview('sku,asin,fnsku\nA,B,C\n').error, 'NOT_TSV');
  assert.equal(parseFeePreview('sku\tasin\tasin\nA\tB\tC\n').error, 'DUPLICATE_COLUMN'); // split from MISSING_COLUMNS: a repeated column is its own defect with its own remedy, not a missing one
  assert.equal(describeFeePreview(parseFeePreview('sku\tnote\nA\thello\n'))[0].severity, 'held');
});
test('fee preview: unreadable values and unknown units are counted by column, not guessed', () => {
  const r = parseFeePreview(f({ ...good, sku: 'A', 'longest-side': 'abc', 'expected-fulfillment-fee-per-unit': 'n/a' }, { ...good, sku: 'B', 'unit-of-weight': 'stones' }));
  assert.equal(r.stats.unreadable['longest-side'], 1); assert.equal(r.stats.unreadable['expected-fulfillment-fee-per-unit'], 1); assert.equal(r.rows[0].expectedFee, null); assert.equal(r.rows[0].hasDims, false);
  assert.equal(r.stats.unknownUnitRows, 1); assert.equal(r.rows[1].hasWeight, false);
  const d = describeFeePreview(r).map((x) => x.code); assert.ok(d.includes('VALUES_UNREADABLE_LONGEST_SIDE')); assert.ok(d.includes('UNKNOWN_UNITS'));
});
test('fee preview: an unknown dimension unit means no usable dimensions', () => {
  const r = parseFeePreview(f({ ...good, sku: 'A', 'unit-of-dimension': 'furlongs' })); assert.equal(r.rows[0].dimUnitNorm, null); assert.equal(r.rows[0].hasDims, false); assert.equal(r.stats.unknownUnitRows, 1);
});
test('fee preview: shifted line and missing SKU are not read and are counted', () => {
  const r = parseFeePreview(f({ ...good, sku: 'A' }, { ...good, sku: '' }) + row({ ...good, sku: 'C' }) + '\textra\n');
  assert.equal(r.rows.length, 1); assert.equal(r.stats.noSku, 1); assert.equal(r.stats.longLine, 1); assert.deepEqual(r.shiftedLines, [4]);
});
test('fee preview: duplicate (store, sku) collapses when identical, is held when different, lookup never picks the last row', () => {
  const r = parseFeePreview(f({ ...good, sku: 'A' }, { ...good, sku: 'A' }, { ...good, sku: 'D' }, { ...good, sku: 'D', 'expected-fulfillment-fee-per-unit': '9.99' }, { ...good, sku: 'E', 'amazon-store': 'UK' }, { ...good, sku: 'E', 'amazon-store': 'US' }));
  assert.equal(r.stats.collapsedDuplicates, 1); assert.equal(r.stats.ambiguousKeys, 1);
  assert.equal(feePreviewLookup(r, 'A').status, 'found'); assert.equal(feePreviewLookup(r, 'D').status, 'ambiguous'); assert.equal(feePreviewLookup(r, 'Z').status, 'absent');
  assert.equal(feePreviewLookup(r, 'a').status, 'absent'); // SKU is byte-exact
  assert.equal(feePreviewLookup(r, 'E').status, 'ambiguous'); assert.equal(feePreviewLookup(r, 'E', { store: 'uk' }).status, 'found'); assert.equal(feePreviewLookup(r, 'E', { store: 'DE' }).status, 'absent');
  assert.equal(feePreviewLookup({ ok: false }, 'A').status, 'absent');
});
test('fee preview: detected by header signature, cap enforced', () => {
  assert.equal(detectReportType(f({ ...good, sku: 'A' })).type, 'fee_preview');
  assert.equal(parseFeePreview(f({ ...good, sku: 'A' }, { ...good, sku: 'B' }), { maxRows: 1 }).error, 'TOO_MANY_ROWS');
});
