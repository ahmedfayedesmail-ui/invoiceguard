// A repeated column, an empty label BETWEEN two named columns, and an empty label at the end are three different situations.
// DUPLICATE_COLUMN refuses the first. BLANK_HEADER refuses the second: an edited header may be hiding a column that holds the data someone is
// looking for, so the file is held rather than read around it. The third is the trailing tab a real export carries, so it is read normally.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, parseFeePreview, parseReimbursements, validateDeclared } from '../../src/ingest/index.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { reopen } from '../c1-reader-red-team/adapter-b1.mjs';
import { ERR_CODES } from '../../src/contracts/errors.js';

const bytes = (s) => new TextEncoder().encode(s);
const SET_MID = 'settlement-id\t\tamount-description\tamount\nS\ta\tb\t1\n';
const SET_TRAIL = 'settlement-id\tamount-type\tamount-description\tamount\t\nS\ta\tb\t1\t\n';
const SET_DUP = 'settlement-id\tamount-type\tamount-description\tamount\tamount\nS\ta\tb\t1\t2\n';

test('both codes are in the closed set', () => {
  assert.equal(ERR_CODES.includes('DUPLICATE_COLUMN'), true);
  assert.equal(ERR_CODES.includes('BLANK_HEADER'), true);
  assert.equal(new Set(ERR_CODES).size, ERR_CODES.length);
});

test('settlement: a blank label between named columns is BLANK_HEADER, in both readers', async () => {
  const r = parseSettlement(SET_MID);
  assert.equal(r.ok, false); assert.equal(r.error, 'BLANK_HEADER');
  assert.match(r.message, /column 2, between two named columns/);
  assert.deepEqual(r.missing, ['amount-type']);
  const s = await parseSettlementStream(reopen([bytes(SET_MID)]), {});
  assert.equal(s.ok, false); assert.equal(s.error, 'BLANK_HEADER');
  assert.match(s.message, /column 2, between two named columns/);
});

test('settlement: a trailing blank label is a trailing tab, not a blank header, and is not refused for it', async () => {
  const r = parseSettlement(SET_TRAIL);
  assert.notEqual(r.error, 'BLANK_HEADER', 'a trailing tab in a real export must not refuse the file');
  assert.equal(r.error, 'MISSING_CONTEXT_COLUMNS', 'this fixture is missing context columns for an unrelated reason');
  const s = await parseSettlementStream(reopen([bytes(SET_TRAIL)]), {});
  assert.notEqual(s.error, 'BLANK_HEADER');
});

test('settlement: a repeated column is DUPLICATE_COLUMN in both readers', async () => {
  const r = parseSettlement(SET_DUP);
  assert.equal(r.error, 'DUPLICATE_COLUMN'); assert.match(r.message, /repeats the column "amount"/);
  const s = await parseSettlementStream(reopen([bytes(SET_DUP)]), {});
  assert.equal(s.error, 'DUPLICATE_COLUMN'); assert.match(s.message, /repeats the column "amount"/);
});

test('fee preview: a blank label is caught with sku present, and a trailing blank still reads', () => {
  const mid = parseFeePreview('sku\t\tasin\nA\tB\tC\n');
  assert.equal(mid.ok, false); assert.equal(mid.error, 'BLANK_HEADER');
  assert.match(mid.message, /column 2, between two named columns/);
  const trail = parseFeePreview('sku\tasin\t\nA\tB\t\n');
  assert.equal(trail.ok, true, 'a trailing tab is a real export, not an edited header');
  const noSku = parseFeePreview('\tasin\nA\tB\n');
  assert.equal(noSku.error, 'BLANK_HEADER', 'a blank first label is between nothing and a name, so it is still a blank header');
  assert.equal(parseFeePreview('sku\tasin\tasin\nA\tB\tC\n').error, 'DUPLICATE_COLUMN');
});

test('reimbursements: a blank label between named columns is BLANK_HEADER, and a repeated column is DUPLICATE_COLUMN', () => {
  const blank = parseReimbursements('reimbursement-id\t\tsku\nR\t1\tA\n');
  assert.equal(blank.ok, false); assert.equal(blank.error, 'BLANK_HEADER');
  assert.match(blank.message, /column 2, between two named columns/);
  assert.equal(parseReimbursements('reimbursement-id\tamount-total\tsku\treimbursement-id\nR\t1\tA\tZ\n').error, 'DUPLICATE_COLUMN');
});

test('declared: a blank label between named columns is BLANK_HEADER, a trailing one reads, and a repeated column is DUPLICATE_COLUMN', () => {
  const blank = validateDeclared('sku,longest,median,,shortest,dimUnit,weight,weightUnit\nA,3,2,1,4,cm,1,kg\n');
  assert.equal(blank.ok, false); assert.equal(blank.error, 'BLANK_HEADER');
  assert.match(blank.message, /column 4 of its header row, between two named columns/);
  const trail = validateDeclared('sku,longest,median,shortest,dimUnit,weight,weightUnit,\nA,3,2,1,cm,1,kg,\n');
  assert.equal(trail.ok, true, 'a trailing comma in a real export must not refuse the file');
  assert.equal(validateDeclared('sku,longest,median,shortest,dimUnit,weight,weightUnit,sku\nA,3,2,1,cm,1,kg,1\n').error, 'DUPLICATE_COLUMN');
});

test('C1 D1: a trailing blank label is only a trailing tab when nothing sits under it', async () => {
  // A value under an unnamed column is data with no meaning attached: the file is held instead of the value being dropped.
  const setTrailData = 'settlement-id\tamount-type\tamount-description\tamount\t\nS\ta\tb\t1\tX\n';
  const r = parseSettlement(setTrailData);
  assert.equal(r.ok, false); assert.equal(r.error, 'BLANK_HEADER');
  assert.match(r.message, /column 5, at the end of the header row, and that column holds a value on some lines/);
  // The stream reader refuses a missing context column from the header alone, before any row is read, so this fixture carries the context columns;
  // with both defects present the stream reports the context column first (named in the batch report as a known ordering difference).
  const streamData = 'settlement-id\tamount-type\tamount-description\tamount\ttransaction-type\torder-id\t\nS\ta\tb\t1\tOrder\t404-1\tX\n';
  const s = await parseSettlementStream(reopen([bytes(streamData)]), {});
  assert.equal(s.ok, false); assert.equal(s.error, 'BLANK_HEADER');
  assert.match(s.message, /holds a value on some lines/);
  const fp = parseFeePreview('sku\tasin\t\nA\tB\tC\n');
  assert.equal(fp.ok, false); assert.equal(fp.error, 'BLANK_HEADER');
  assert.match(fp.message, /holds a value on some lines/);
  const rb = parseReimbursements('reimbursement-id\tamount-total\tsku\t\nR\t1\tA\tX\n');
  assert.equal(rb.ok, false); assert.equal(rb.error, 'BLANK_HEADER');
  assert.match(rb.message, /holds a value on some lines/);
  const d = validateDeclared('sku,longest,median,shortest,dimUnit,weight,weightUnit,\nA,3,2,1,cm,1,kg,EXTRA\n');
  assert.equal(d.ok, false); assert.equal(d.error, 'BLANK_HEADER');
  assert.match(d.message, /holds a value on some lines/);
});

test('C1 D2: a blank in the first cell says it is at the start of the row, not between two named columns', () => {
  const set = parseSettlement('\tamount-type\tamount-description\tamount\nS\ta\tb\t1\n');
  assert.equal(set.error, 'BLANK_HEADER');
  assert.match(set.message, /column 1, at the start of the header row/);
  assert.doesNotMatch(set.message, /between two named columns/);
  const fp = parseFeePreview('\tasin\nA\tB\n');
  assert.match(fp.message, /column 1, at the start of the header row/);
  assert.doesNotMatch(fp.message, /between two named columns/);
  const d = validateDeclared(',sku,longest,median,shortest,dimUnit,weight,weightUnit\nX,A,3,2,1,cm,1,kg\n');
  assert.equal(d.error, 'BLANK_HEADER');
  assert.match(d.message, /column 1 of its header row, at the start of the header row/);
  assert.doesNotMatch(d.message, /between two named columns/);
});
