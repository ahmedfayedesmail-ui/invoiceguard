import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, parseReimbursements, parseInventoryLedger, parseCustomerReturns, reimbursementsFor, ledgerEventsFor, returnsFor, describeReportContribution, describeReport, detectReportType } from '../../src/ingest/index.js';

const RB = ['approval-date', 'reimbursement-id', 'case-id', 'amazon-order-id', 'reason', 'sku', 'fnsku', 'asin', 'product-name', 'condition', 'currency-unit', 'amount-per-unit', 'amount-total', 'quantity-reimbursed-cash', 'quantity-reimbursed-inventory', 'quantity-reimbursed-total'];
const IL = ['date', 'fnsku', 'asin', 'msku', 'title', 'event-type', 'reference-id', 'quantity', 'fulfillment-center', 'disposition', 'reason', 'country', 'reconciled-quantity', 'unreconciled-quantity'];
const CR = ['return-date', 'order-id', 'sku', 'asin', 'fnsku', 'product-name', 'quantity', 'fulfillment-center-id', 'detailed-disposition', 'reason', 'status', 'license-plate-number', 'customer-comments'];
const mk = (H) => (...rows) => [H.join('\t'), ...rows.map((o) => H.map((h) => o[h] ?? '').join('\t'))].join('\n') + '\n';
const rb = mk(RB), il = mk(IL), cr = mk(CR);
const R1 = { 'approval-date': '2026-03-20', 'reimbursement-id': 'R1', 'case-id': 'C1', 'amazon-order-id': '111-1111111-1111111', sku: 'A-1', fnsku: 'X1', currency: '', 'currency-unit': 'USD', 'amount-per-unit': '10.00', 'amount-total': '20.00', 'quantity-reimbursed-total': '2', 'quantity-reimbursed-cash': '2', 'quantity-reimbursed-inventory': '0', reason: 'Lost' };

test('reimbursements: row read with provenance, amounts, quantities', () => {
  const r = parseReimbursements(rb(R1, { ...R1, 'reimbursement-id': 'R2', sku: 'B-2', 'amount-total': '5.00' }), { fileName: 'rb.txt', file: 3 });
  assert.equal(r.ok, true); const a = r.rows[0];
  assert.deepEqual([a.source, a.file, a.fileName, a.line], ['reimbursements', 3, 'rb.txt', 2]);
  assert.equal(a.amountTotal, 20); assert.equal(a.qtyTotal, 2); assert.equal(a.approvalDay, '2026-03-20'); assert.equal(a.reason, 'Lost'); assert.equal(r.rows[1].line, 3);
  const c = Object.fromEntries(describeReportContribution(r).map((x) => [x.code, x])); assert.match(c.RB_PAID.text, /USD 25\.00/); assert.equal(c.RB_NOT_PROVEN.count, 1); assert.match(c.RB_NOT_PROVEN.text, /does not show that a claim is owed/);
  assert.equal(c.RB_WITH_CASE.count, 2);
});
test('reimbursements: unreadable amounts and quantities are counted by column, not guessed', () => {
  const r = parseReimbursements(rb({ ...R1, 'amount-total': 'abc' }, { ...R1, 'quantity-reimbursed-total': '1.5' }, { ...R1, 'quantity-reimbursed-total': '-1' }));
  assert.equal(r.rows[0].amountTotal, null); assert.equal(r.stats.unreadable['amount-total'], 1); assert.equal(r.stats.unreadable['quantity-reimbursed-total'], 2); assert.equal(r.stats.unreadableTotal, 3);
  assert.equal(describeReport(r).some((x) => x.code === 'VALUES_UNREADABLE_AMOUNT_TOTAL' && x.count === 1), true);
});
test('reimbursements: bad and ambiguous dates are counted separately and left empty', () => {
  const r = parseReimbursements(rb({ ...R1, 'approval-date': '03/04/2026' }, { ...R1, 'approval-date': 'junk' }, { ...R1, 'approval-date': '13/04/2026' }));
  assert.equal(r.rows[0].approvalDay, null); assert.equal(r.rows[1].approvalDay, null); assert.equal(r.rows[2].approvalDay, '2026-04-13');
  assert.equal(r.stats.ambiguousDate['approval-date'], 1); assert.equal(r.stats.badDate['approval-date'], 1);
  const d = describeReport(r).map((x) => x.code); assert.ok(d.includes('DATE_AMBIGUOUS_APPROVAL_DATE')); assert.ok(d.includes('DATE_UNREADABLE_APPROVAL_DATE'));
});
test('reimbursements: shifted line (more cells than header) is not read and counted', () => {
  const r = parseReimbursements(rb(R1) + [...RB.map(() => 'x'), 'extra'].join('\t') + '\n');
  assert.equal(r.rows.length, 1); assert.equal(r.stats.longLine, 1); assert.equal(r.stats.rowsNotRead, 1); assert.deepEqual(r.stats.shiftedLines, [3]);
  assert.equal(describeReport(r).some((x) => x.code === 'LINES_NOT_READ_SHIFTED'), true);
});
test('reports: named refusals', () => {
  assert.equal(parseReimbursements('').error, 'EMPTY'); assert.equal(parseReimbursements('   \n').error, 'EMPTY');
  assert.equal(parseReimbursements(rb(R1), { maxBytes: 10 }).error, 'TOO_LARGE');
  assert.equal(parseReimbursements('a\u0000b\tc\u0000\td\n').error, 'ENCODING');
  assert.equal(parseReimbursements(rb(R1, R1, R1), { maxRows: 2 }).error, 'TOO_MANY_ROWS'); assert.equal(parseReimbursements(rb(R1, R1), { maxRows: 2 }).ok, true);
  assert.equal(parseReimbursements('reimbursement-id,amount-total,sku\nR,1,A\n').error, 'NOT_TSV');
  assert.equal(parseReimbursements('foo\tnote\tother\nA\thello\tx\n').error, 'UNKNOWN_SCHEMA');
  assert.equal(parseReimbursements('reimbursement-id\tsku\tfnsku\nR\tA\tF\n').error, 'MISSING_COLUMNS');
  assert.equal(parseReimbursements('settlement-id\tsku\tamount-type\tamount-description\tamount\nS\tA\ta\tb\t1\n').error, 'WRONG_REPORT');
  assert.equal(parseInventoryLedger(rb(R1)).error, 'WRONG_REPORT'); assert.equal(parseCustomerReturns(il({ msku: 'A', 'event-type': 'Receipts', quantity: '1' })).error, 'WRONG_REPORT');
  assert.equal(parseReport('nope', 'x').error, 'UNKNOWN_KIND');
  const dup = parseReimbursements('reimbursement-id\tamount-total\tsku\treimbursement-id\nR\t1\tA\tZ\n'); assert.equal(dup.error, 'DUPLICATE_COLUMN'); // split from MISSING_COLUMNS: a repeated column is its own defect with its own remedy, not a missing one
  assert.match(describeReport(parseReimbursements(''), 'rb.txt')[0].text, /^rb\.txt was not read/);
});
test('reimbursements: a file with characters a text report cannot hold says what was seen, not which encoding it guessed', () => {
  const r = parseReimbursements('reimbursement-id\tamount-total\tsku\nR\u00001\u0000A\n');
  assert.equal(r.ok, false); assert.equal(r.error, 'ENCODING');
  assert.match(r.message, /contains characters a plain text report does not/);
  assert.match(r.message, /a PDF, a spreadsheet, or text saved in a different encoding/);
  assert.doesNotMatch(r.message, /looks like it was saved in a different text encoding/, 'the old sentence named one cause for three');
});
test('reimbursements: a BOM before the header is ignored', () => {
  const r = parseReimbursements('\uFEFF' + rb(R1)); assert.equal(r.ok, true); assert.equal(r.rows[0].reimbursementId, 'R1');
});
test('reimbursements: unknown extra column is listed, product-name is dropped silently as known', () => {
  const H = [...RB, 'weird']; const r = parseReimbursements(H.join('\t') + '\n' + H.map((h) => (R1[h] ?? '')).join('\t') + '\n');
  assert.equal(r.ok, true); assert.deepEqual(r.unknownColumns, ['weird']); assert.ok(typeof r.rows[0] === 'object' && r.rows[0] !== null, 'shape: r.rows[0] is a real object, so a missing key is a missing key'); assert.equal(r.rows[0].productName, undefined); assert.equal(describeReport(r).some((x) => x.code === 'COLUMNS_IGNORED'), true);
});
const L1 = { date: '2026-03-01', fnsku: 'X1', asin: 'B0', msku: 'A-1', 'event-type': 'Adjustments', 'reference-id': 'REF1', quantity: '-2', 'fulfillment-center': 'ABE2', disposition: 'SELLABLE', reason: 'M', country: 'US', 'reconciled-quantity': '0', 'unreconciled-quantity': '-2' };
test('inventory ledger: signed quantities, raw event types, unreconciled counted, no loss decision', () => {
  const r = parseInventoryLedger(il(L1, { ...L1, msku: 'B-2', 'event-type': 'Receipts', quantity: '5', 'unreconciled-quantity': '0' }, { ...L1, quantity: 'x' }));
  assert.equal(r.ok, true); assert.equal(r.rows[0].quantity, -2); assert.equal(r.rows[0].eventType, 'Adjustments'); assert.equal(r.rows[2].quantity, null); assert.equal(r.stats.unreadable.quantity, 1);
  const c = Object.fromEntries(describeReportContribution(r).map((x) => [x.code, x])); assert.match(c.IL_EVENTS.text, /3 inventory events from 2026-03-01 to 2026-03-01/); assert.match(c.IL_EVENT_TYPES.text, /Adjustments \(2\)/); assert.match(c.IL_EVENT_TYPES.text, /does not decide that/); assert.equal(c.IL_UNRECONCILED.count, 2); assert.match(c.IL_NOT_PROVEN.text, /does not show/);
  assert.equal(r.rows[0].title, undefined);
});
test('inventory ledger: ambiguous MM/DD date is counted, not guessed', () => {
  const r = parseInventoryLedger(il({ ...L1, date: '03/04/2026' }, { ...L1, date: '03/25/2026' }));
  assert.equal(r.rows[0].eventDay, null); assert.equal(r.stats.ambiguousDate.date, 1);
});
const C1 = { 'return-date': '2026-03-10', 'order-id': '111-1111111-1111111', sku: 'A-1', fnsku: 'X1', quantity: '1', 'detailed-disposition': 'SELLABLE', reason: 'DEFECTIVE', status: 'Unit returned to inventory', 'customer-comments': 'my name is Jane Doe, 5 Elm St' };
test('customer returns: customer-comments is never kept and the drop is counted', () => {
  const r = parseCustomerReturns(cr(C1, { ...C1, sku: 'B-2' }));
  assert.equal(r.ok, true); assert.deepEqual(r.stats.piiColumnsDropped, ['customer-comments']);
  for (const row of r.rows) { assert.equal(JSON.stringify(row).includes('Jane'), false); assert.equal('customerComments' in row, false); }
  assert.equal(JSON.stringify(r).includes('Elm St'), false);
  assert.equal(describeReport(r).some((x) => x.code === 'PII_COLUMN_DROPPED'), true); assert.deepEqual(r.unknownColumns, []);
  const c = Object.fromEntries(describeReportContribution(r).map((x) => [x.code, x])); assert.match(c.CR_PII_DROPPED.text, /customer-comments/); assert.match(c.CR_RETURNS.text, /2 customer return/); assert.match(c.CR_DISPOSITIONS.text, /SELLABLE \(2\)/); assert.match(c.CR_NOT_PROVEN.text, /does not show that a refund was wrong/);
});
test('customer returns: no comments column means no drop is claimed', () => {
  const H = CR.filter((h) => h !== 'customer-comments'); const r = parseCustomerReturns(H.join('\t') + '\n' + H.map((h) => C1[h] ?? '').join('\t') + '\n');
  assert.equal(r.ok, true); assert.deepEqual(r.stats.piiColumnsDropped, []); assert.equal(describeReportContribution(r).some((x) => x.code === 'CR_PII_DROPPED'), false);
});
test('lookups are byte-exact, return every match, never guess, empty key matches nothing', () => {
  const r = parseReimbursements(rb(R1, { ...R1, 'reimbursement-id': 'R2', 'amazon-order-id': '' }, { ...R1, 'reimbursement-id': 'R3', sku: 'a-1', fnsku: '', 'amazon-order-id': '', 'case-id': 'C3' }));
  assert.equal(reimbursementsFor(r, { sku: 'A-1' }).length, 2); assert.equal(reimbursementsFor(r, { sku: 'a-1' }).length, 1); assert.equal(reimbursementsFor(r, { sku: 'A-1 ' }).length, 0);
  assert.equal(reimbursementsFor(r, {}).length, 0); assert.equal(reimbursementsFor(r, { orderId: '', sku: '', fnsku: '', caseId: '' }).length, 0);
  assert.equal(reimbursementsFor(r, { caseId: 'C3' }).length, 1); assert.equal(reimbursementsFor(r, { orderId: '111-1111111-1111111' }).length, 1); assert.equal(reimbursementsFor(r, { fnsku: 'X1' }).length, 2);
  assert.deepEqual(reimbursementsFor({ ok: false }, { sku: 'A-1' }), []); assert.deepEqual(reimbursementsFor(null, { sku: 'A-1' }), []);
  const l = parseInventoryLedger(il(L1, { ...L1, msku: 'a-1', 'reference-id': 'REF2', fnsku: 'X2' }));
  assert.equal(ledgerEventsFor(l, { msku: 'A-1' }).length, 1); assert.equal(ledgerEventsFor(l, { fnsku: 'X1' }).length, 1); assert.equal(ledgerEventsFor(parseInventoryLedger(il(L1, L1)), { msku: 'A-1' }).length, 2); assert.equal(ledgerEventsFor(l, { referenceId: 'REF2' }).length, 1); assert.equal(ledgerEventsFor(l, { fnsku: 'X1' }).length, 1); assert.equal(ledgerEventsFor(l, {}).length, 0); assert.equal(ledgerEventsFor({ ok: false }, { msku: 'A-1' }).length, 0);
  const c = parseCustomerReturns(cr(C1, { ...C1, sku: 'B-2' }, { ...C1, 'order-id': 'O2', sku: 'A-1', fnsku: 'X9' }));
  assert.equal(returnsFor(c, { orderId: C1['order-id'] }).length, 2); assert.equal(returnsFor(c, { orderId: C1['order-id'], sku: 'A-1' }).length, 1); assert.equal(returnsFor(c, { sku: 'A-1' }).length, 2); assert.equal(returnsFor(c, { fnsku: 'X9' }).length, 1); assert.equal(returnsFor(c, { orderId: 'nope', sku: 'A-1' }).length, 0); assert.equal(returnsFor(c, {}).length, 0); assert.equal(returnsFor(null, { sku: 'A-1' }).length, 0);
});
test('detect: the three reports are recognised by header signature', () => {
  assert.equal(detectReportType(rb(R1)).type, 'reimbursements'); assert.equal(detectReportType(il(L1)).type, 'inventory_ledger'); assert.equal(detectReportType(cr(C1)).type, 'customer_returns');
});
