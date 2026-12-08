import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { instantOf, CurrencyError } from '../src/core/currency.js';
import { money } from '../src/core/money.js';
import { createFinding } from '../src/core/evidence.js';
import { canonicalise } from '../src/truth/canonical.js';
import { reconcile } from '../src/truth/reconcile.js';
import { computeTrustScore } from '../src/truth/trust.js';
import { buildEventLog, analyseProcess } from '../src/truth/process-bridge.js';
import { migrateTruth, saveRun, listFindings, recordVerification } from '../src/truth/store.js';
import { openDb, migrateAuth } from '../src/db.js';
import { createApp } from '../src/app.js';

test('Finding 1: credit note matching multiple invoices via shared reference is held, NEVER applied to every invoice', () => {
  const c = canonicalise({
    runId: 'f1-shared',
    sourceSystem: 'test',
    now: '2026-12-08T00:00:00Z',
    documents: {
      invoices: [
        { id: 'INV-A', number: 'INV-A', total: '100.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z', references: ['INV-A', 'ORD-SHARED'] },
        { id: 'INV-B', number: 'INV-B', total: '100.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z', references: ['INV-B', 'ORD-SHARED'] }
      ],
      creditNotes: [
        { id: 'CN-1', total: '40.00', currency: 'EUR', issuedAt: '2026-12-02T00:00:00Z', appliesTo: 'ORD-SHARED' }
      ],
      payments: []
    }
  });
  const r = reconcile(c);
  assert.equal(r.status, 'DIFFERENCES_FOUND');
  assert.ok(r.findings.some((f) => f.kind === 'credit_note_ambiguous_match'), 'Must hold ambiguous multi-invoice credit note');
  const invA = r.findings.find((f) => f.kind === 'unmatched_invoice' && f.objects.some((o) => o.id === 'INV-A'));
  const invB = r.findings.find((f) => f.kind === 'unmatched_invoice' && f.objects.some((o) => o.id === 'INV-B'));
  assert.equal(invA.amount.minor, '10000', 'INV-A must not have credit applied');
  assert.equal(invB.amount.minor, '10000', 'INV-B must not have credit applied');
});

test('Finding 2: negative credit notes and negative payments are quarantined, NEVER increasing balances or allocating', () => {
  const c = canonicalise({
    runId: 'f2-signs',
    sourceSystem: 'test',
    now: '2026-12-08T00:00:00Z',
    documents: {
      invoices: [
        { id: 'INV-1', number: 'INV-1', total: '100.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z', references: ['INV-1'] }
      ],
      creditNotes: [
        { id: 'CN-NEG', total: '-25.00', currency: 'EUR', issuedAt: '2026-12-02T00:00:00Z', appliesTo: 'INV-1' }
      ],
      payments: [
        { id: 'PAY-NEG', total: '-50.00', currency: 'EUR', issuedAt: '2026-12-03T00:00:00Z', references: ['INV-1'] }
      ]
    }
  });
  const r = reconcile(c);
  assert.equal(r.status, 'DIFFERENCES_FOUND');
  assert.equal(r.allocations.length, 0, 'Negative payment must NEVER produce an allocation');
  const signFindings = r.findings.filter((f) => f.kind === 'invalid_document_sign');
  assert.equal(signFindings.length, 2, 'Both negative credit note and negative payment must be quarantined');
  const inv1 = r.findings.find((f) => f.kind === 'unmatched_invoice');
  assert.equal(inv1.amount.minor, '10000', 'Negative credit note must NEVER increase invoice outstanding above 100.00');
});

test('Finding 3: credit-note-only dataset returns DIFFERENCES_FOUND with unapplied-credit finding, NOT EMPTY', () => {
  const c = canonicalise({
    runId: 'f3-cn-only',
    sourceSystem: 'test',
    now: '2026-12-08T00:00:00Z',
    documents: {
      invoices: [],
      payments: [],
      creditNotes: [
        { id: 'CN-SOLO', total: '35.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z' }
      ]
    }
  });
  const r = reconcile(c);
  assert.equal(r.status, 'DIFFERENCES_FOUND');
  assert.ok(r.findings.some((f) => f.kind === 'credit_note_unapplied'));
});

test('Finding 4: recordVerification rejects informational findings, non-positive amounts, and amounts exceeding finding', () => {
  const db = openDb();
  migrateAuth(db);
  migrateTruth(db);
  db.prepare('INSERT INTO sellers (id, name, created_at) VALUES (?, ?, ?)').run('seller-1', 'S1', '2026-12-01T00:00:00Z');

  const infoFinding = createFinding({
    id: 'info-1',
    kind: 'process_rework_detected',
    severity: 'medium',
    title: 'Process rework observed.',
    action: 'Review steps.',
    valueClass: 'calculated',
    financialClass: 'informational',
    direction: 'unknown',
    confidence: 0.8,
    confidenceMethod: 'rework-rate',
    amount: null,
    evidence: [{ sourceSystem: 'test', sourceRef: 'log', line: 1, excerpt: 'rework' }],
    calculation: '1/1',
    limits: ['Informational only.'],
    datasetId: 'run-f4'
  });
  const moneyFinding = createFinding({
    id: 'exp-1',
    kind: 'unmatched_invoice',
    severity: 'medium',
    title: 'Unmatched invoice.',
    action: 'Check payment.',
    valueClass: 'calculated',
    financialClass: 'detected_exposure',
    direction: 'owed_to_us',
    confidence: 0.8,
    confidenceMethod: 'no-match',
    amount: money(10000n, 'EUR'),
    evidence: [{ sourceSystem: 'test', sourceRef: 'inv', line: 1, excerpt: '100 EUR' }],
    calculation: '100 EUR',
    limits: ['External payment may exist.'],
    datasetId: 'run-f4'
  });

  saveRun(db, 'seller-1', {
    runId: 'run-f4',
    createdAt: '2026-12-08T00:00:00Z',
    schema: 'invoiceguard.financial-truth.v1',
    datasetValidated: false,
    reconciliation: { status: 'DIFFERENCES_FOUND' },
    findings: [infoFinding, moneyFinding],
    trust: { overall: 0.8 },
    findingSummary: {}
  });

  // Informational finding MUST be rejected
  assert.throws(
    () => recordVerification(db, { findingId: 'info-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(100n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' }),
    (e) => e.code === 'FINDING_NOT_ELIGIBLE_FOR_RECOVERY' && e.status === 400
  );
  // Zero / negative measured amount MUST be rejected
  assert.throws(
    () => recordVerification(db, { findingId: 'exp-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(0n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' }),
    (e) => e.code === 'RECOVERY_AMOUNT_NOT_POSITIVE' && e.status === 400
  );
  assert.throws(
    () => recordVerification(db, { findingId: 'exp-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(-500n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' }),
    (e) => e.code === 'RECOVERY_AMOUNT_NOT_POSITIVE' && e.status === 400
  );
  // Exceeding original finding amount MUST be rejected
  assert.throws(
    () => recordVerification(db, { findingId: 'exp-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(15000n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' }),
    (e) => e.code === 'RECOVERY_EXCEEDS_FINDING_AMOUNT' && e.status === 400
  );
  // Valid partial recovery succeeds, and second upgrade on already-verified finding is rejected
  const ok = recordVerification(db, { findingId: 'exp-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(8000n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' });
  assert.equal(ok.updatedTo, 'realized_recovery');
  assert.throws(
    () => recordVerification(db, { findingId: 'exp-1', runId: 'run-f4', sellerId: 'seller-1', measuredAmount: money(1000n, 'EUR'), measuredAt: '2026-12-08T00:00:00Z', method: 'bank', recordedBy: 'u1' }),
    (e) => e.code === 'FINDING_NOT_ELIGIBLE_FOR_RECOVERY'
  );
});

test('Finding 5: analyze API reports persistence failure with HTTP 500 and NEVER silently returns 200', async () => {
  const db = openDb(':memory:');
  const { server } = createApp({ db });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const su = await fetch(base + '/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'persist-fail@example.com', password: 'StrongPassword!2026' })
    });
    const cookie = su.headers.get('set-cookie').split(';')[0];
    const user = db.prepare('SELECT id FROM users WHERE email=?').get('persist-fail@example.com');
    db.prepare('INSERT INTO sellers (id, name, created_at) VALUES (?, ?, ?)').run('seller-p5', 'P5', '2026-12-01T00:00:00Z');
    db.prepare('UPDATE users SET seller_id=? WHERE id=?').run('seller-p5', user.id);

    // Force persistence failure by dropping truth_runs table
    db.exec('DROP TABLE truth_verifications; DROP TABLE truth_findings; DROP TABLE truth_runs;');

    const resp = await fetch(base + '/api/platform/truth/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ documents: { invoices: [{ id: 'I1', total: '10.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z' }] } })
    });
    assert.equal(resp.status, 500, 'Persistence failure MUST return HTTP 500');
    const body = await resp.json();
    assert.equal(body.code, 'PERSISTENCE_FAILED');
    assert.equal(body.persisted, false);
  } finally {
    server.close();
  }
});

test('Finding 6: trust score clamps every component and overall to [0, 1] under multiple quality issues per document', () => {
  const trust = computeTrustScore(
    {
      documents: [{ id: 'D1', issuedAt: null }],
      issues: [
        { code: 'CURRENCY_MISSING', severity: 'blocking' },
        { code: 'AMOUNT_UNREADABLE', severity: 'blocking' },
        { code: 'CURRENCY_MISSING', severity: 'blocking' },
        { code: 'AMOUNT_UNREADABLE', severity: 'blocking' },
        { code: 'DATE_TIMEZONE_REQUIRED', severity: 'blocking' }
      ]
    },
    {
      findings: Array.from({ length: 6 }, () => ({ severity: 'high' }))
    },
    { status: 'NO_EVENTS', comparable: false }
  );
  assert.ok(trust.overall >= 0 && trust.overall <= 1, 'overall must be in [0, 1]');
  for (const [k, comp] of Object.entries(trust.components)) {
    assert.ok(comp.value >= 0 && comp.value <= 1, `${k} must be in [0, 1], got ${comp.value}`);
  }
});

test('Finding 7: timezone-naive timestamps are rejected unless explicit sourceTimezoneOffset is supplied', () => {
  assert.throws(() => instantOf('2026-11-01T10:00:00', 'issuedAt'), (e) => e instanceof CurrencyError && e.code === 'DATE_TIMEZONE_REQUIRED');
  assert.throws(() => instantOf('2026-11-01 10:00:00', 'issuedAt'), (e) => e instanceof CurrencyError && e.code === 'DATE_TIMEZONE_REQUIRED');
  assert.equal(instantOf('2026-11-01T10:00:00Z', 'issuedAt').toISOString(), '2026-11-01T10:00:00.000Z');
  assert.equal(instantOf('2026-11-01T10:00:00', 'issuedAt', { sourceTimezoneOffset: '+02:00' }).toISOString(), '2026-11-01T08:00:00.000Z');

  const c = canonicalise({
    runId: 'f7-tz',
    sourceSystem: 'test',
    now: '2026-12-08T00:00:00Z',
    documents: {
      invoices: [{ id: 'I-NAIVE', total: '10.00', currency: 'EUR', issuedAt: '2026-11-01T10:00:00' }]
    }
  });
  assert.ok(c.issues.some((i) => i.code === 'DATE_TIMEZONE_REQUIRED'));
  assert.equal(c.events.length, 0, 'Timezone-naive document must NOT produce a process event');
});

test('Finding 8: backfill fails closed on unknown currency, inserts exceptions idempotently, and rollback clears currency + exceptions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-f8-'));
  const dbPath = path.join(dir, 'copy.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE sellers (id TEXT PRIMARY KEY, name TEXT, created_at TEXT);
    CREATE TABLE shipments (seller_id TEXT NOT NULL, key TEXT NOT NULL, total REAL, vat REAL, currency TEXT, PRIMARY KEY (seller_id, key));
    CREATE TABLE invoices (seller_id TEXT NOT NULL, number TEXT NOT NULL, total REAL, vat REAL, currency TEXT, PRIMARY KEY (seller_id, number));
    INSERT INTO sellers VALUES ('s1', 'S1', '2026-12-01T00:00:00Z');
    INSERT INTO shipments VALUES ('s1', 'SHP-OK', 50.25, 10.00, 'EUR');
    INSERT INTO shipments VALUES ('s1', 'SHP-ZZZ', 50.25, 10.00, 'ZZZ');
  `);
  db.close();

  const shaBefore = crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');
  const dry = spawnSync(process.execPath, ['tools/backfill-money.mjs', '--dry-run'], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
  assert.equal(dry.status, 1);
  assert.match(dry.stderr, /currency rejected \(fail-closed\)/);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex'), shaBefore, 'Dry run must be strictly read-only');

  // Apply twice — exception count must remain idempotent (2 columns for SHP-ZZZ, NOT 4!)
  const a1 = spawnSync(process.execPath, ['tools/backfill-money.mjs', '--apply'], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
  assert.equal(a1.status, 1);
  const a2 = spawnSync(process.execPath, ['tools/backfill-money.mjs', '--apply'], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
  assert.equal(a2.status, 1);

  const checkDb = new DatabaseSync(dbPath);
  const excCount = checkDb.prepare('SELECT COUNT(*) AS c FROM money_migration_exceptions').get().c;
  assert.equal(excCount, 2, 'Repeated --apply must keep exception rows idempotent (2, not 4)');
  checkDb.close();

  // Rollback must clear *_minor, currency, AND money_migration_exceptions while preserving REAL columns
  const rb = spawnSync(process.execPath, ['tools/backfill-money.mjs', '--rollback'], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
  assert.equal(rb.status, 0);
  const afterRb = new DatabaseSync(dbPath);
  const row = afterRb.prepare("SELECT total, vat, total_minor, vat_minor, currency FROM shipments WHERE key='SHP-OK'").get();
  assert.equal(row.total, 50.25);
  assert.equal(row.total_minor, null);
  assert.equal(row.vat_minor, null);
  assert.equal(row.currency, null);
  assert.equal(afterRb.prepare('SELECT COUNT(*) AS c FROM money_migration_exceptions').get().c, 0);
  afterRb.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Finding 9: process bridge marks truncated event logs as INCOMPLETE and comparable=false', () => {
  const events = Array.from({ length: 12 }, (_, i) => ({
    eventId: 'evt-' + i,
    caseId: 'CASE-' + (i % 3),
    activity: i % 2 === 0 ? 'Invoice issued' : 'Payment recorded',
    timestamp: new Date(Date.UTC(2026, 11, 1, 0, i, 0)).toISOString(),
    amountSerialized: { decimal: '10.00', currency: 'EUR' }
  }));
  const canonical = { runId: 'f9-trunc', sourceSystem: 'test', createdAt: '2026-12-08T00:00:00Z', issues: [], events };
  const log = buildEventLog(canonical, { maxEvents: 5 });
  assert.equal(log.extraction.status, 'incomplete');
  assert.equal(log.extraction.truncated, true);
  assert.equal(log.extraction.droppedEventCount, 7);

  const proc = analyseProcess(canonical, { maxEvents: 5 });
  assert.equal(proc.status, 'INCOMPLETE');
  assert.equal(proc.comparable, false);
  assert.equal(proc.truncated, true);
  assert.equal(proc.totalEventCount, 12);
  assert.equal(proc.droppedEventCount, 7);
});
