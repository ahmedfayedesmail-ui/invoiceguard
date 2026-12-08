// src/truth/store.js
// Tenant-scoped persistence of truth runs, findings and verifications.
// A finding's financial class can only be upgraded to realized_recovery when a verification
// record is explicitly inserted by an authorised user. No inference path exists.

import { isMoney, toPersist } from '../core/money.js';
import { assertUsableAt, instantOf, normaliseCurrency } from '../core/currency.js';

export function migrateTruth(db) {
  const addIfMissing = (table, column, type) => {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if (!exists) return;
    const cols = db.prepare('PRAGMA table_info(' + table + ')').all().map((c) => c.name);
    if (!cols.includes(column)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type);
  };
  for (const table of ['shipments', 'invoices']) {
    addIfMissing(table, 'total_minor', 'INTEGER');
    addIfMissing(table, 'vat_minor', 'INTEGER');
    addIfMissing(table, 'currency', 'TEXT');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS money_migration_exceptions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name  TEXT NOT NULL,
      row_id      TEXT NOT NULL,
      column_name TEXT NOT NULL,
      raw_value   TEXT NOT NULL,
      currency    TEXT,
      reason      TEXT NOT NULL,
      detected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_money_exc ON money_migration_exceptions(table_name, row_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_money_exc_unique ON money_migration_exceptions(table_name, row_id, column_name);

    CREATE TABLE IF NOT EXISTS truth_runs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      run_at TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      dataset_validated INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      finding_count INTEGER NOT NULL DEFAULT 0,
      trust_overall REAL,
      summary_json TEXT,
      FOREIGN KEY (seller_id) REFERENCES sellers(id)
    );
    CREATE INDEX IF NOT EXISTS idx_truth_runs_seller ON truth_runs(seller_id, run_at);

    CREATE TABLE IF NOT EXISTS truth_findings (
      id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      severity TEXT NOT NULL,
      value_class TEXT NOT NULL,
      financial_class TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      finding_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (id, run_id),
      FOREIGN KEY (run_id) REFERENCES truth_runs(id)
    );
    CREATE INDEX IF NOT EXISTS idx_truth_findings_seller ON truth_findings(seller_id, financial_class, severity);

    CREATE TABLE IF NOT EXISTS truth_verifications (
      id TEXT PRIMARY KEY,
      finding_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      measured_amount_minor INTEGER NOT NULL,
      measured_amount_currency TEXT NOT NULL,
      measured_at TEXT NOT NULL,
      method TEXT NOT NULL,
      recorded_by TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES truth_runs(id)
    );
  `);
}

export function saveRun(db, sellerId, result) {
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT OR REPLACE INTO truth_runs (id, seller_id, run_at, schema_version, dataset_validated, status, finding_count, trust_overall, summary_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(result.runId, sellerId, result.createdAt, result.schema, result.datasetValidated ? 1 : 0, result.reconciliation.status, result.findings.length, result.trust.overall, JSON.stringify(result.findingSummary));

    const insert = db.prepare(`
      INSERT OR REPLACE INTO truth_findings (id, run_id, seller_id, kind, severity, value_class, financial_class, status, finding_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const f of result.findings) {
      insert.run(f.id, result.runId, sellerId, f.kind, f.severity, f.valueClass, f.financialClass, f.status, JSON.stringify(f), result.createdAt, now);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
    throw err;
  }
  return result.runId;
}

export function listRuns(db, sellerId, { limit = 20, offset = 0 } = {}) {
  return db.prepare('SELECT id, run_at, status, finding_count, trust_overall, summary_json FROM truth_runs WHERE seller_id=? ORDER BY run_at DESC LIMIT ? OFFSET ?').all(sellerId, limit, offset);
}

export function listFindings(db, sellerId, { runId = null, financialClass = null, severity = null, status = null, limit = 100, offset = 0 } = {}) {
  const clauses = ['seller_id=?'];
  const params = [sellerId];
  if (runId) { clauses.push('run_id=?'); params.push(runId); }
  if (financialClass) { clauses.push('financial_class=?'); params.push(financialClass); }
  if (severity) { clauses.push('severity=?'); params.push(severity); }
  if (status) { clauses.push('status=?'); params.push(status); }
  params.push(limit, offset);
  return db.prepare('SELECT finding_json FROM truth_findings WHERE ' + clauses.join(' AND ') + ' ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(...params).map((row) => JSON.parse(row.finding_json));
}

export function getFinding(db, sellerId, findingId, runId = null) {
  const row = runId
    ? db.prepare('SELECT finding_json FROM truth_findings WHERE id=? AND run_id=? AND seller_id=?').get(findingId, runId, sellerId)
    : db.prepare('SELECT finding_json FROM truth_findings WHERE id=? AND seller_id=? ORDER BY created_at DESC LIMIT 1').get(findingId, sellerId);
  return row ? JSON.parse(row.finding_json) : null;
}

/** Record a measured verification for a finding. Only this path may change financial_class to realized_recovery. */
export function recordVerification(db, { findingId, runId, sellerId, measuredAmount, measuredAt, method, recordedBy, notes }) {
  const row = db.prepare('SELECT finding_json FROM truth_findings WHERE id=? AND run_id=? AND seller_id=?').get(findingId, runId, sellerId);
  if (!row) throw Object.assign(new Error('Finding not found.'), { status: 404 });

  if (!isMoney(measuredAmount)) {
    throw Object.assign(new Error('measuredAmount must be a Money value.'), { status: 400, code: 'NOT_MONEY' });
  }
  let measuredAtIso;
  try {
    measuredAtIso = instantOf(measuredAt, 'measuredAt').toISOString();
  } catch (err) {
    throw Object.assign(new Error(err.message), { status: 400, code: err.code ?? 'DATE_INVALID' });
  }
  let persisted;
  try {
    const cur = normaliseCurrency(measuredAmount.currency);
    assertUsableAt(cur, measuredAtIso);
    persisted = toPersist(measuredAmount);
  } catch (err) {
    throw Object.assign(new Error(err.message), { status: 400, code: err.code ?? 'VALIDATION_FAILED' });
  }
  if (typeof method !== 'string' || !method.trim()) {
    throw Object.assign(new Error('Verification method is required.'), { status: 400, code: 'METHOD_REQUIRED' });
  }

  if (measuredAmount.minor <= 0n) {
    throw Object.assign(new Error('Recovery measuredAmount must be strictly positive.'), { status: 400, code: 'RECOVERY_AMOUNT_NOT_POSITIVE' });
  }

  const finding = JSON.parse(row.finding_json);
  const ELIGIBLE_SOURCE_CLASSES = new Set(['detected_exposure', 'confirmed_discrepancy', 'estimated_saving']);
  if (!ELIGIBLE_SOURCE_CLASSES.has(finding.financialClass)) {
    throw Object.assign(
      new Error('Finding with financialClass "' + finding.financialClass + '" is not eligible to transition to realized_recovery.'),
      { status: 400, code: 'FINDING_NOT_ELIGIBLE_FOR_RECOVERY' }
    );
  }
  if (!finding.amount || !finding.amount.currency || finding.amount.minor === undefined || finding.amount.minor === null) {
    throw Object.assign(
      new Error('Finding has no monetary amount and cannot be upgraded to realized_recovery.'),
      { status: 400, code: 'FINDING_HAS_NO_MONETARY_AMOUNT' }
    );
  }
  if (finding.amount.currency !== persisted.currency) {
    throw Object.assign(
      new Error('Recovery currency ' + persisted.currency + ' does not match finding currency ' + finding.amount.currency + '.'),
      { status: 400, code: 'CURRENCY_MISMATCH' }
    );
  }
  const findingMinor = BigInt(finding.amount.minor);
  if (findingMinor > 0n && measuredAmount.minor > findingMinor) {
    throw Object.assign(
      new Error('Recovery amount ' + measuredAmount.minor.toString() + ' exceeds original finding amount ' + findingMinor.toString() + '.'),
      { status: 400, code: 'RECOVERY_EXCEEDS_FINDING_AMOUNT' }
    );
  }

  const id = 'ver-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO truth_verifications (id, finding_id, run_id, seller_id, measured_amount_minor, measured_amount_currency, measured_at, method, recorded_by, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, findingId, runId, sellerId, persisted.minor, persisted.currency, measuredAtIso, method.trim(), recordedBy, notes ?? null, now);

  finding.financialClass = 'realized_recovery';
  finding.valueClass = 'user_confirmed';
  finding.verification = {
    measuredAmount: { minor: measuredAmount.minor.toString(), currency: persisted.currency },
    measuredAt: measuredAtIso,
    method: method.trim(),
    recordedBy: recordedBy ?? null
  };
  finding.status = 'verified';
  finding.updatedAt = now;

  db.prepare('UPDATE truth_findings SET financial_class=?, value_class=?, status=?, finding_json=?, updated_at=? WHERE id=? AND run_id=? AND seller_id=?')
    .run('realized_recovery', 'user_confirmed', 'verified', JSON.stringify(finding), now, findingId, runId, sellerId);

  return { verificationId: id, findingId, updatedTo: 'realized_recovery' };
}

/** Cross-tenant isolation guard: every query that could touch findings must go through here. */
export function assertTenantOwns(db, sellerId, findingId, runId) {
  const row = db.prepare('SELECT 1 FROM truth_findings WHERE id=? AND run_id=? AND seller_id=?').get(findingId, runId, sellerId);
  if (!row) throw Object.assign(new Error('Finding not found or not accessible.'), { status: 404 });
}
