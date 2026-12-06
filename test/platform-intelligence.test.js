import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrateAuth, appendAudit } from '../src/db.js';
import { migratePlatformAccess, resolvePlatformContext, hasPlatformPermission, grantPlatformMembership } from '../src/platform/access.js';
import { analyzePlatformProcess, buildIssueProcessEventLog } from '../src/platform/process-intelligence.js';
import { parseBankStatement, suggestBankInvoiceLinks } from '../src/platform/bank-statement.js';
import { extractInvoiceTextCandidates } from '../src/platform/invoice-text-extraction.js';
import { exportSellerAuditEvidence } from '../src/platform/evidence-export.js';

const goodCsv = [
  'case_id,activity,timestamp,event_id',
  'I-1,Invoice received,2026-12-01T10:00:00Z,e-1',
  'I-1,Invoice validated,2026-12-01T10:05:00Z,e-2',
  'I-1,Payment received,2026-12-02T12:00:00Z,e-3',
  'I-2,Invoice received,2026-12-01T11:00:00Z,e-4',
  'I-2,Invoice held,2026-12-01T11:03:00Z,e-5'
].join('\n');

test('WITNESS process analysis runs CSV with explicit mappings and produces comparable evidence', () => {
  const result = analyzePlatformProcess({
    format: 'csv', content: goodCsv,
    mapping: { caseId: 'case_id', activity: 'activity', timestamp: 'timestamp', eventId: 'event_id' }
  });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.analysis.summary.totalCases, 2);
  assert.ok(result.model);
  assert.ok(result.insights);
  assert.ok(result.safeguards.some(x => x.includes('directly-follows')));
});

test('process analysis refuses to treat timezone-naive timestamps as comparable', () => {
  const csv = 'case,activity,time\nA,Received,2026-12-01 10:00:00\n';
  const result = analyzePlatformProcess({ format: 'csv', content: csv, mapping: { caseId: 'case', activity: 'activity', timestamp: 'time' } });
  assert.equal(result.status, 'INCOMPLETE');
  assert.equal(result.model, null);
});

test('Issue Loop adapter uses source timestamps and flags incomplete source imports', () => {
  const projection = {
    imports: [{ id: 'imp-1', importedAt: '2026-12-01T09:00:00Z', defects: [], scopeNotes: [] }],
    issues: [{ key: 'issue-1', family: 'BOOKS_GAP', history: [{ import: 'imp-1', status: 'PRESENT' }],
      events: [{ id: 'event-1', type: 'ACTION_STARTED', createdAt: '2026-12-01T10:00:00Z' }] }]
  };
  const eventLog = buildIssueProcessEventLog(projection);
  assert.equal(eventLog.events.length, 2);
  assert.equal(eventLog.extraction.status, 'extracted');
  const result = analyzePlatformProcess({ format: 'invoiceguard-issue-projection', projection });
  assert.equal(result.analysis.summary.totalCases, 1);
  projection.imports[0].defects.push('source truncated');
  assert.equal(buildIssueProcessEventLog(projection).extraction.status, 'incomplete');
});

test('bank parser requires a confirmed mapping and exact money/date declarations', () => {
  const text = 'Booking Date;Amount;Currency;Reference;Transaction ID;Direction\n06/12/2026;1.234,50;EUR;INV-100;tx-1;CREDIT\n';
  const profile = {
    confirmed: true, delimiter: 'semicolon', dateOrder: 'DMY', decimal: ',', thousands: '.', amountMode: 'absolute-with-direction',
    directionValues: { CREDIT: ['CREDIT'], DEBIT: ['DEBIT'] },
    columns: { date: 'Booking Date', amount: 'Amount', currency: 'Currency', reference: 'Reference', transactionId: 'Transaction ID', direction: 'Direction' }
  };
  const parsed = parseBankStatement(text, profile);
  assert.equal(parsed.acceptedCount, 1);
  assert.equal(parsed.rows[0].amountMinor, 123450);
  assert.equal(parsed.rows[0].currency, 'EUR');
  assert.throws(() => parseBankStatement(text, { ...profile, confirmed: false }), /confirmed/);
});

test('bank parsing handles three-decimal currencies and keeps unreadable rows visible', () => {
  const text = 'Date,Amount,Currency,Reference\n2026-12-01,12.345,KWD,INV-1\n2026-12-02,1.2345,KWD,INV-2\n';
  const parsed = parseBankStatement(text, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '', amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference' }
  });
  assert.equal(parsed.acceptedCount, 1);
  assert.equal(parsed.rejectedCount, 1);
  assert.equal(parsed.rows[0].amountMinor, 12345);
});

test('duplicate bank transaction identifiers withhold every repeated row', () => {
  const text = 'Date,Amount,Currency,Reference,Transaction ID\\n2026-12-01,10.00,EUR,INV-1,tx-dup\\n2026-12-01,10.00,EUR,INV-1,tx-dup\\n';
  const parsed = parseBankStatement(text, {
    confirmed: true, delimiter: 'comma', dateOrder: 'ISO', decimal: '.', thousands: '', amountMode: 'signed', positiveDirection: 'CREDIT',
    columns: { date: 'Date', amount: 'Amount', currency: 'Currency', reference: 'Reference', transactionId: 'Transaction ID' }
  });
  assert.equal(parsed.acceptedCount, 0);
  assert.equal(parsed.rejectedCount, 2);
});

test('bank-to-invoice linking returns advisory candidates and never mutates invoice state', () => {
  const db = openDb();
  db.prepare('INSERT INTO invoices (seller_id,number,shipment_key,kind,rectifies,issued_at,total,vat,json,feed_id,upload_status,uploaded_at,error) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('seller-1','INV-100','SHIPMENT:ship-1','invoice',null,'2026-12-01',1234.5,234.5,
      JSON.stringify({ number:'INV-100', currency:'EUR', orderId:'ORDER-1', shippingId:'ship-1' }),null,'uploaded',null,null);
  const transaction = { row: 2, direction: 'CREDIT', references: ['INV-100'], currency: 'EUR', currencyMinorUnits: 2, amountMinor: 123450 };
  const suggestion = suggestBankInvoiceLinks(db, 'seller-1', [transaction])[0];
  assert.equal(suggestion.status, 'CANDIDATE_MATCH_REQUIRES_CONFIRMATION');
  assert.equal(suggestion.changesInvoiceState, false);
  assert.equal(db.prepare('SELECT upload_status FROM invoices WHERE number=?').get('INV-100').upload_status, 'uploaded');
  const bad = suggestBankInvoiceLinks(db, 'seller-1', [{ ...transaction, amountMinor: 100 }])[0];
  assert.equal(bad.status, 'AMOUNT_CONFLICT');
});

test('invoice text extractor returns auditable candidates, not invoice facts', () => {
  const extracted = extractInvoiceTextCandidates('Factura número: ES-2026-44\nFecha de emisión: 06/12/2026\nImporte total: 1.234,50 EUR\nIVA importe: 234,50 EUR');
  assert.equal(extracted.status, 'CANDIDATES_ONLY');
  assert.equal(extracted.fields.invoiceNumber[0].value, 'ES-2026-44');
  assert.equal(extracted.fields.issueDate[0].value, '06/12/2026');
  assert.ok(extracted.warnings.some(x => x.includes('not PDF parsing or OCR')));
});

test('platform roles are tenant-scoped and deny unknown permissions', () => {
  assert.equal(hasPlatformPermission('analyst', 'process:analyze'), true);
  assert.equal(hasPlatformPermission('analyst', 'bank:preview'), false);
  assert.equal(hasPlatformPermission('viewer', 'evidence:export'), false);
  assert.equal(hasPlatformPermission('not-a-role', 'data:read'), false);
  const db = openDb(); migrateAuth(db);
  db.prepare('INSERT INTO sellers (id,name,created_at) VALUES (?,?,?)').run('seller-1','Seller One','2026-12-01T00:00:00Z');
  db.prepare('INSERT INTO users (id,email,salt,hash,seller_id,created_at) VALUES (?,?,?,?,?,?)').run('owner-1','owner@example.test','s','h','seller-1','2026-12-01T00:00:00Z');
  db.prepare('INSERT INTO users (id,email,salt,hash,seller_id,created_at) VALUES (?,?,?,?,?,?)').run('analyst-1','analyst@example.test','s','h',null,'2026-12-01T00:00:00Z');
  migratePlatformAccess(db);
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get('owner-1');
  assert.equal(resolvePlatformContext(db, owner).role, 'owner');
  grantPlatformMembership(db,{sellerId:'seller-1',targetUserId:'analyst-1',role:'analyst',grantedBy:'owner-1'});
  const analyst = db.prepare('SELECT * FROM users WHERE id=?').get('analyst-1');
  assert.equal(resolvePlatformContext(db, analyst).role, 'analyst');
  assert.equal(resolvePlatformContext(db, analyst, 'other-seller'), null);
});

test('WITNESS evidence export binds InvoiceGuard audit rows and reports unsigned status honestly', async () => {
  const db = openDb();
  db.prepare('INSERT INTO sellers (id,name,created_at) VALUES (?,?,?)').run('seller-1','Seller One','2026-12-01T00:00:00Z');
  appendAudit(db,'seller-1','invoice','INV-1',{number:'INV-1',total:12.34});
  const output = await exportSellerAuditEvidence(db,'seller-1',{env:{}});
  assert.equal(output.sourceAuditVerification.ok,true);
  assert.equal(output.verification.valid,true);
  assert.equal(output.verification.authenticated,false);
  assert.equal(output.manifest.meta.sellerFingerprint.length,64);
  assert.match(output.evidenceJsonl,/INVOICEGUARD_ISSUED_DOCUMENT_AUDIT/);
});
