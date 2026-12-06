// One place for the settlement refusal sentences (C1 residual 1). The chunked reader and the whole-file reader both print these, so a sentence that
// lives in two files can be edited in one and not the other: that is exactly how the NOT_TSV sentence drifted. These tests pin each builder to its
// exact words, then check both readers print the builder's words, then check the stream reader carries no copy of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSettlement } from '../../src/ingest/index.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { SETTLEMENT_REFUSALS as R } from '../../src/ingest/settlement.js';

const got = (r) => r?.refusal ?? r;

test('each settlement refusal sentence is pinned to its builder', () => {
  assert.equal(R.notTsvSeparator('commas'), 'The first line is separated by commas, not tabs. Use the original tab-delimited Flat File V2 settlement report as downloaded. A file re-saved from a spreadsheet is not read, because splitting it would shift columns.');
  assert.equal(R.notTsvSeparator('semicolons'), 'The first line is separated by semicolons, not tabs. Use the original tab-delimited Flat File V2 settlement report as downloaded. A file re-saved from a spreadsheet is not read, because splitting it would shift columns.');
  assert.equal(R.notTsvHeader(1), 'The first line has a single column separated by tabs. A Flat File V2 settlement report has 24 named columns on its first line. Check that the column names are on the first line, then download the report from Seller Central and add it without opening it in a spreadsheet.');
  assert.equal(R.notTsvHeader(2), 'The first line has 2 columns separated by tabs. A Flat File V2 settlement report has 24 named columns on its first line. Check that the column names are on the first line, then download the report from Seller Central and add it without opening it in a spreadsheet.');
  assert.equal(R.oldFormatV1(), 'This looks like the old flat-file settlement report (it has separate price and fee columns). Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.');
  assert.equal(R.duplicateColumn('settlement-id'), 'The header repeats the column "settlement-id", so it is not clear which one holds the data. The file is not read.');
  assert.equal(R.blankHeader({ column: 2, where: 'between two named columns' }), 'The header has an empty column label in column 2, between two named columns, so it is not clear what that column holds. The file is not read. Use the settlement report as downloaded, with all 24 columns named.');
  assert.equal(R.blankHeader({ column: 1, where: 'at the start of the header row' }), 'The header has an empty column label in column 1, at the start of the header row, so it is not clear what that column holds. The file is not read. Use the settlement report as downloaded, with all 24 columns named.');
  assert.equal(R.blankHeader({ column: 4, atEnd: true }), 'The header has an empty column label in column 4, at the end of the header row, and that column holds a value on some lines, so it is not clear what those values are. The file is not read. Use the settlement report as downloaded, with all 24 columns named.');
  assert.equal(R.missingColumns(['amount-description', 'amount']), 'Missing required columns: amount-description, amount. This does not look like a Flat File V2 settlement report.');
  assert.equal(R.missingContextColumns(['transaction-type', 'order-id']), 'The settlement file has no transaction-type and no order-id column. Without transaction-type, refunds cannot be told apart from orders, so the amounts cannot be checked reliably. The file was not read. Use the settlement report as downloaded, with all 24 columns.');
});

const CASES = [
  ['NOT_TSV', 'a\tb\n1\t2\n', R.notTsvHeader(2)],
  ['NOT_TSV', 'a,b,c\n1,2,3\n', R.notTsvSeparator('commas')],
  ['OLD_FORMAT_V1', 'price-amount\tprice-type\tsku\n1\t2\t3\n', R.oldFormatV1()],
  ['DUPLICATE_COLUMN', 'settlement-id\tsettlement-id\tsku\n1\t2\t3\n', R.duplicateColumn('settlement-id')],
  ['BLANK_HEADER', 'settlement-id\t\tsku\n1\t2\t3\n', R.blankHeader({ column: 2, where: 'between two named columns' })],
  ['BLANK_HEADER', '\tsettlement-id\tsku\n1\t2\t3\n', R.blankHeader({ column: 1, where: 'at the start of the header row' })],
  ['BLANK_HEADER', 'amount-type\tamount-description\tamount\t\n1\t2\t3\t99\n', R.blankHeader({ column: 4, atEnd: true })],
  ['MISSING_COLUMNS', 'amount-type\tfoo\tbar\n1\t2\t3\n', R.missingColumns(['amount-description', 'amount'])],
  ['MISSING_CONTEXT_COLUMNS', 'amount-type\tamount-description\tamount\n1\t2\t3\n', R.missingContextColumns(['transaction-type', 'order-id'])],
];

test('both readers print the builder sentence, not a copy of their own', async () => {
  for (const [code, text, sentence] of CASES) {
    const whole = got(parseSettlement(text));
    assert.equal(whole.error, code, text);
    assert.equal(whole.message, sentence, `whole-file reader, ${code}: ${text}`);
    const streamed = got(await parseSettlementStream(text));
    assert.equal(streamed.error, code, text);
    assert.equal(streamed.message, sentence, `chunked reader, ${code}: ${text}`);
  }
});

test('the chunked reader carries no settlement refusal sentence of its own', () => {
  const src = readFileSync(new URL('../../src/ingest/stream-settlement.js', import.meta.url), 'utf8');
  for (const copy of [
    'Use the original tab-delimited Flat File V2 settlement report as downloaded',
    'A Flat File V2 settlement report has 24 named columns on its first line',
    'This looks like the old flat-file settlement report',
    'so it is not clear which one holds the data',
    'Use the settlement report as downloaded, with all 24 columns named',
    'This does not look like a Flat File V2 settlement report',
    'so the amounts cannot be checked reliably',
  ]) assert.ok(!src.includes(copy), `stream-settlement.js still holds a copy: ${copy}`);
});
