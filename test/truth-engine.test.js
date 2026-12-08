import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFinancialTruth } from '../src/truth/engine.js';
 
const SAMPLE_INPUT = {
  sourceSystem: 'test',
  documents: {
    invoices: [
      { id: 'INV-1', number: 'INV-1', total: '500.00', tax: '100.00', currency: 'EUR', issuedAt: '2026-11-01T10:00:00Z', counterpartyId: 'vendor-a', references: ['INV-1', 'ORD-99'] },
      { id: 'INV-2', number: 'INV-2', total: '200.00', tax: '40.00', currency: 'EUR', issuedAt: '2026-11-15T10:00:00Z', counterpartyId: 'vendor-b', references: ['INV-2'] }
    ],
    payments: [
      { id: 'PAY-1', total: '500.00', currency: 'EUR', issuedAt: '2026-11-10T10:00:00Z', references: ['INV-1'] }
    ],
    orders: [
      { id: 'ORD-99', total: '400.00', currency: 'EUR', issuedAt: '2026-10-28T10:00:00Z', references: ['ORD-99'] }
    ]
  }
};
 
test('engine produces the financial-truth schema', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  assert.equal(r.schema, 'invoiceguard.financial-truth.v1');
  assert.ok(r.runId);
  assert.ok(r.createdAt);
});
 
test('engine reconciles INV-1 as matched and INV-2 as unmatched', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  assert.ok(r.reconciliation.allocations.some((a) => a.invoiceKey === 'invoice:INV-1' && a.status === 'MATCHED'));
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_invoice'));
});
 
test('entity graph discovers ORD-99 reference from INV-1', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT, { includeDetail: true });
  const graph = r._detail.entityGraph;
  assert.ok(graph.edges.some((e) => e.type === 'REFERENCE_MATCH' && (e.from.id === 'INV-1' || e.to.id === 'INV-1')));
});
 
test('process analysis produces events from the canonical records', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  assert.ok(r.process.eventCount >= 3, 'expected at least 3 canonical events');
});
 
test('trust score is between 0 and 1 and carries component derivations', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  assert.ok(r.trust.overall >= 0 && r.trust.overall <= 1);
  assert.ok(Object.keys(r.trust.components).length > 0);
  assert.ok(r.trust.statement.includes('score'));
});
 
test('currency gate is FAIL_CLOSED in the result', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  assert.equal(r.currencyTrust.official, 'FAIL_CLOSED');
  assert.equal(r.currencyTrust.internal, 'PASS');
});
 
test('all findings carry value class and financial class', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  for (const f of r.findings) {
    assert.ok(f.valueClass, f.id + ' missing valueClass');
    assert.ok(f.financialClass, f.id + ' missing financialClass');
    assert.ok(f.limits?.length, f.id + ' has no limits');
  }
});
 
test('float amount in document is refused, not coerced', async () => {
  const input = { ...SAMPLE_INPUT, documents: { invoices: [{ id: 'BAD', total: 100.5, currency: 'EUR', issuedAt: '2026-11-01T10:00:00Z' }], payments: [] } };
  const r = await runFinancialTruth(input);
  assert.ok(r.canonical.issues.some((i) => i.code === 'AMOUNT_GIVEN_AS_NUMBER'));
  assert.equal(r.canonical.stats.documentCount, 0);
});
 
test('realizedRecovery requires a verification, not a re-classification by the engine', async () => {
  const r = await runFinancialTruth(SAMPLE_INPUT);
  const recovery = r.findings.find((f) => f.financialClass === 'realized_recovery');
  assert.equal(recovery, undefined, 'Engine must not produce realized_recovery without an explicit verification record');
});
