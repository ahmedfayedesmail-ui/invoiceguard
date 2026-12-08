#!/usr/bin/env node
// tools/backfill-money.mjs
// Converts legacy REAL money columns in shipments and invoices to exact integer minor units.
// Unknown currencies FAIL CLOSED using the canonical src/core/currency.js registry (never defaulting to 2).
// Values that cannot be converted exactly are written idempotently to money_migration_exceptions.
// Supports --dry-run (strictly read-only), --apply, and --rollback (restores all migration-added metadata).

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { migrateTruth } from '../src/truth/store.js';
import { exponentOf, normaliseCurrency } from '../src/core/currency.js';

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run') || (!args.has('--apply') && !args.has('--rollback'));
const APPLY = args.has('--apply');
const ROLLBACK = args.has('--rollback');

if (!DRY_RUN && !APPLY && !ROLLBACK) { console.error('Pass --dry-run, --apply, or --rollback.'); process.exit(1); }
if (APPLY && ROLLBACK) { console.error('--apply and --rollback are mutually exclusive.'); process.exit(1); }

const DB_FILE = process.env.DATABASE_URL ?? process.env.DB_PATH ?? './data/invoiceguard.db';
if (!existsSync(DB_FILE)) { console.error('Database not found at', DB_FILE, '. Set DATABASE_URL or DB_PATH.'); process.exit(1); }

const db = new DatabaseSync(DB_FILE, { readOnly: DRY_RUN });
if (!DRY_RUN) {
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA journal_mode=WAL;');
  migrateTruth(db);
}

function convertReal(value, rawCurrency) {
  let currency, exp;
  try {
    currency = normaliseCurrency(rawCurrency);
    exp = exponentOf(currency);
  } catch (err) {
    return { ok: false, currency: String(rawCurrency ?? ''), reason: 'currency rejected (fail-closed): ' + err.message };
  }
  if (value === null || value === undefined) return { ok: false, currency, reason: 'null value' };
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, currency, reason: 'not a finite number: ' + String(value) };
  const text = String(value);
  if (!(/^-?\d+(\.\d+)?$/.test(text))) return { ok: false, currency, reason: 'float text not plain decimal: ' + text };
  const parts = text.split('.');
  const frac = parts[1] ?? '';
  if (frac.length > exp) return { ok: false, currency, reason: 'has ' + frac.length + ' decimals but ' + currency + ' allows ' + exp + ': ' + text };
  const major = BigInt(parts[0].replace('-', ''));
  const minor = major * BigInt(10 ** exp) + BigInt(frac.padEnd(exp, '0') || '0');
  const signed = text.startsWith('-') ? -minor : minor;
  if (signed > 9007199254740991n || signed < -9007199254740991n) return { ok: false, currency, reason: 'exceeds safe integer bound: ' + signed.toString() };
  return { ok: true, currency, minor: Number(signed) };
}

const TARGETS = [
  { table: 'shipments', idCol: 'key',    defaultCurrency: 'EUR', columns: ['total', 'vat'] },
  { table: 'invoices',  idCol: 'number', defaultCurrency: 'EUR', columns: ['total', 'vat'] }
];

let converted = 0, exceptions = 0, skipped = 0;

for (const { table, idCol, defaultCurrency, columns } of TARGETS) {
  const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (!tableExists) continue;
  const colsPresent = new Set(db.prepare('PRAGMA table_info(' + table + ')').all().map((c) => c.name));
  const rows = db.prepare('SELECT * FROM ' + table).all();

  if (ROLLBACK) {
    const sets = [];
    for (const col of columns) {
      if (colsPresent.has(col + '_minor')) sets.push(col + '_minor = NULL');
    }
    if (colsPresent.has('currency')) sets.push('currency = NULL');
    if (sets.length) {
      for (const row of rows) {
        db.prepare('UPDATE ' + table + ' SET ' + sets.join(', ') + ' WHERE seller_id = ? AND ' + idCol + ' = ?')
          .run(row.seller_id, row[idCol]);
      }
    }
    db.prepare('DELETE FROM money_migration_exceptions WHERE table_name = ?').run(table);
    continue;
  }

  for (const row of rows) {
    const sellerId = row.seller_id;
    const compositeRowId = String(sellerId) + '/' + String(row[idCol]);
    const rawCur = (row.currency !== null && row.currency !== undefined && String(row.currency).trim() !== '') ? row.currency : defaultCurrency;
    for (const col of columns) {
      const minorCol = col + '_minor';
      if (colsPresent.has(minorCol) && row[minorCol] !== null && row[minorCol] !== undefined) { skipped++; continue; }
      const result = convertReal(row[col], rawCur);
      if (result.ok) {
        if (!DRY_RUN) {
          db.prepare('UPDATE ' + table + ' SET ' + minorCol + ' = ?, currency = ? WHERE seller_id = ? AND ' + idCol + ' = ?')
            .run(result.minor, result.currency, sellerId, row[idCol]);
        }
        converted++;
        if (DRY_RUN) console.log('WOULD CONVERT', table, compositeRowId, col, row[col], '->', result.minor, result.currency);
      } else {
        if (!DRY_RUN) {
          db.prepare('INSERT OR IGNORE INTO money_migration_exceptions (table_name, row_id, column_name, raw_value, currency, reason) VALUES (?,?,?,?,?,?)')
            .run(table, compositeRowId, col, String(row[col]), result.currency, result.reason);
        }
        exceptions++;
        console.warn('EXCEPTION', table, compositeRowId, col, ':', result.reason);
      }
    }
  }
}

if (ROLLBACK) { console.log('Rollback complete: minor-unit columns, currency metadata, and migration exceptions cleared. REAL columns unchanged.'); process.exit(0); }

console.log('\nSummary:', APPLY ? 'APPLIED' : 'DRY RUN');
console.log('  Converted:', converted);
console.log('  Exceptions (not converted):', exceptions);
console.log('  Already filled (skipped):', skipped);
if (exceptions) { console.warn('\nRows in money_migration_exceptions must be reviewed before migration 0003 may drop the REAL columns.'); process.exit(1); }
process.exit(0);
