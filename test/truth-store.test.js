import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrateAuth } from '../src/db.js';
import { migrateTruth, saveRun, listRuns, listFindings, getFinding, recordVerification, assertTenantOwns } from '../src/truth/store.js';
import { runFinancialTruth } from '../src/truth/engine.js';
import { money } from '../src/core/money.js';
 
function setup() {
  const db = openDb();
  migrateAuth(db);
  migrateTruth(db);
  db.prepare('INSERT INTO sellers (id,name,created_at) VALUES (?,?,?)').run('seller-A', 'Seller A', '2026-01-01T00:00:00Z');
  db.prepare('INSERT INTO sellers (id,name,created_at) VALUES (?,?,?)').run('seller-B', 'Seller B', '2026-01-01T00:00:00Z');
  db.prepare('INSERT INTO users (id,email,salt,hash,seller_id,created_at) VALUES (?,?,?,?,?,?)').run('user-A', 'a@test', 's', 'h', 'seller-A', '2026-01-01T00:00:00Z');
  return db;
}
 
const DOCS = { invoices: [{ id: 'I1', total: '100.00', currency: 'EUR', issuedAt: '2026-11-01T00:00:00Z' }], payments: [] };
 
test('saveRun stores a run and its findings', async () => {
  const db = setup();
  const result = await runFinancialTruth({ sourceSystem: 'test', documents: DOCS });
  const runId = saveRun(db, 'seller-A', result);
  assert.ok(runId);
  const runs = listRuns(db, 'seller-A');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, runId);
});
 
test('listFindings is tenant-scoped — seller-B cannot see seller-A findings', async () => {
  const db = setup();
  const result = await runFinancialTruth({ sourceSystem: 'test', documents: DOCS });
  saveRun(db, 'seller-A', result);
  const findings = listFindings(db, 'seller-B');
  assert.equal(findings.length, 0);
});
 
test('getFinding is tenant-scoped', async () => {
  const db = setup();
  const result = await runFinancialTruth({ sourceSystem: 'test', documents: DOCS });
  const runId = saveRun(db, 'seller-A', result);
  const fA = listFindings(db, 'seller-A');
  if (fA.length) {
    const found = getFinding(db, 'seller-A', fA[0].id);
    assert.ok(found);
    const notFound = getFinding(db, 'seller-B', fA[0].id);
    assert.equal(notFound, null);
  }
});
 
test('recordVerification upgrades financial_class to realized_recovery', async () => {
  const db = setup();
  const result = await runFinancialTruth({ sourceSystem: 'test', documents: DOCS });
  const runId = saveRun(db, 'seller-A', result);
  const findings = listFindings(db, 'seller-A');
  assert.ok(findings.length, 'fixture must yield a finding');
  const f = findings[0];
  const v = recordVerification(db, { findingId: f.id, runId, sellerId: 'seller-A', measuredAmount: money(5000n, 'EUR'), measuredAt: '2026-12-01T00:00:00Z', method: 'manual-check', recordedBy: 'user-A', notes: 'confirmed' });
  assert.equal(v.updatedTo, 'realized_recovery');
  const updated = getFinding(db, 'seller-A', f.id);
  assert.equal(updated.financialClass, 'realized_recovery');
  assert.equal(updated.valueClass, 'user_confirmed');
});
 
test('recordVerification is blocked cross-tenant', async () => {
  const db = setup();
  const result = await runFinancialTruth({ sourceSystem: 'test', documents: DOCS });
  const runId = saveRun(db, 'seller-A', result);
  const findings = listFindings(db, 'seller-A');
  assert.ok(findings.length, 'fixture must yield a finding');
  assert.throws(
    () => recordVerification(db, { findingId: findings[0].id, runId, sellerId: 'seller-B', measuredAmount: money(1n, 'EUR'), measuredAt: '2026-12-01T00:00:00Z', method: 'x', recordedBy: 'user-B' }),
    (e) => e.status === 404
  );
  assert.throws(() => assertTenantOwns(db, 'seller-B', findings[0].id, runId), (e) => e.status === 404);
});
