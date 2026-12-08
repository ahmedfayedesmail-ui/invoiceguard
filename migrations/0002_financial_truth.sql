-- migrations/0002_financial_truth.sql
-- Additive migration. Existing columns are preserved; nothing is dropped here.
-- Backfill is performed by tools/backfill-money.mjs which quarantines inexact conversions.
-- A separate migration 0003 (not in this package) may drop the legacy REAL columns
-- after parity is verified by the backfill tool.
 
PRAGMA foreign_keys=OFF;
 
-- NOTE: Idempotent *_minor and currency column additions on shipments/invoices are handled by migrateTruth(db) in src/truth/store.js via PRAGMA table_info (SQLite does not support ADD COLUMN IF NOT EXISTS).
 
 
-- Quarantine for legacy values that cannot be converted exactly.
CREATE TABLE IF NOT EXISTS money_migration_exceptions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name   TEXT NOT NULL,
  row_id       TEXT NOT NULL,
  column_name  TEXT NOT NULL,
  raw_value    TEXT NOT NULL,
  currency     TEXT,
  reason       TEXT NOT NULL,
  detected_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_money_exc ON money_migration_exceptions(table_name, row_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_money_exc_unique ON money_migration_exceptions(table_name, row_id, column_name);
 
-- Truth engine tables (see src/truth/store.js for schema).
-- store.js calls migrateTruth(db) at boot, so these also exist via JS migration.
-- The SQL here is for tools that apply migrations directly (CI, Railway deploy).
CREATE TABLE IF NOT EXISTS truth_runs (
  id               TEXT PRIMARY KEY,
  seller_id        TEXT NOT NULL,
  run_at           TEXT NOT NULL,
  schema_version   TEXT NOT NULL,
  dataset_validated INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL,
  finding_count    INTEGER NOT NULL DEFAULT 0,
  trust_overall    REAL,
  summary_json     TEXT,
  FOREIGN KEY (seller_id) REFERENCES sellers(id)
);
CREATE INDEX IF NOT EXISTS idx_truth_runs_seller ON truth_runs(seller_id, run_at);
 
CREATE TABLE IF NOT EXISTS truth_findings (
  id               TEXT NOT NULL,
  run_id           TEXT NOT NULL,
  seller_id        TEXT NOT NULL,
  kind             TEXT NOT NULL,
  severity         TEXT NOT NULL,
  value_class      TEXT NOT NULL,
  financial_class  TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'open',
  finding_json     TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (id, run_id),
  FOREIGN KEY (run_id) REFERENCES truth_runs(id)
);
CREATE INDEX IF NOT EXISTS idx_truth_findings_seller ON truth_findings(seller_id, financial_class, severity);
 
CREATE TABLE IF NOT EXISTS truth_verifications (
  id                       TEXT PRIMARY KEY,
  finding_id               TEXT NOT NULL,
  run_id                   TEXT NOT NULL,
  seller_id                TEXT NOT NULL,
  measured_amount_minor    INTEGER NOT NULL,
  measured_amount_currency TEXT NOT NULL,
  measured_at              TEXT NOT NULL,
  method                   TEXT NOT NULL,
  recorded_by              TEXT NOT NULL,
  notes                    TEXT,
  created_at               TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES truth_runs(id)
);
 
PRAGMA foreign_keys=ON;
