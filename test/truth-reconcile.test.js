import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalise } from '../src/truth/canonical.js';
import { reconcile } from '../src/truth/reconcile.js';
 
function makeCanonical(invoices = [], payments = [], creditNotes = []) {
  return canonicalise({ runId: 'test-run', sourceSystem: 'test', documents: { invoices, payments, creditNotes }, now: '2026-12-08T00:00:00Z' });
}
 
function inv(id, total, currency = 'EUR', refs = []) {
  return { id, number: id, total, currency, issuedAt: '2026-12-01T00:00:00Z', references: [id, ...refs] };
}
 
function pay(id, total, currency = 'EUR', refs = []) {
  return { id, total, currency, issuedAt: '2026-12-02T00:00:00Z', references: refs.length ? refs : [id] };
}
 
test('exact match: single payment covers single invoice', () => {
  const c = makeCanonical([inv('INV-1', '100.00')], [pay('PAY-1', '100.00', 'EUR', ['INV-1'])]);
  const r = reconcile(c);
  assert.equal(r.status, 'RECONCILED');
  assert.equal(r.allocations[0].allocatedMinor, '10000');
  assert.equal(r.findings.length, 0);
});
 
test('overpayment: payment exceeds invoice', () => {
  const c = makeCanonical([inv('INV-1', '100.00')], [pay('PAY-1', '120.00', 'EUR', ['INV-1'])]);
  const r = reconcile(c);
  assert.equal(r.status, 'DIFFERENCES_FOUND');
  assert.ok(r.findings.some((f) => f.kind === 'overpayment_detected'));
});
 
test('underpayment: invoice not fully paid', () => {
  const c = makeCanonical([inv('INV-1', '100.00')], [pay('PAY-1', '60.00', 'EUR', ['INV-1'])]);
  const r = reconcile(c);
  assert.equal(r.status, 'DIFFERENCES_FOUND');
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_invoice'));
});
 
test('no payment: unmatched invoice finding', () => {
  const c = makeCanonical([inv('INV-1', '100.00')], []);
  const r = reconcile(c);
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_invoice'));
});
 
test('unmatched payment: no invoice reference', () => {
  const c = makeCanonical([], [pay('PAY-X', '50.00', 'EUR', ['UNKNOWN-REF'])]);
  const r = reconcile(c);
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_payment'));
});
 
test('duplicate payment fingerprint produces a finding', () => {
  const p1 = pay('PAY-1', '100.00', 'EUR', ['INV-1']);
  const p2 = { ...pay('PAY-2', '100.00', 'EUR', ['INV-1']), id: 'PAY-2' };
  const c = makeCanonical([inv('INV-1', '100.00')], [p1, p2]);
  const r = reconcile(c);
  assert.ok(r.findings.some((f) => f.kind === 'duplicate_payment'));
});
 
test('credit note applied reduces invoice outstanding', () => {
  const c = makeCanonical(
    [inv('INV-1', '100.00')],
    [pay('PAY-1', '70.00', 'EUR', ['INV-1'])],
    [{ id: 'CN-1', total: '30.00', currency: 'EUR', issuedAt: '2026-12-01T00:00:00Z', appliesTo: 'INV-1' }]
  );
  const r = reconcile(c);
  assert.equal(r.status, 'RECONCILED');
  assert.equal(r.findings.filter((f) => f.kind === 'unmatched_invoice').length, 0);
});
 
test('all findings carry evidence rows, calculation and limits', () => {
  const c = makeCanonical([inv('INV-1', '100.00')], [pay('PAY-1', '120.00', 'EUR', ['INV-1'])]);
  const r = reconcile(c);
  for (const f of r.findings) {
    assert.ok(f.evidence.length > 0, f.kind + ' has no evidence');
    assert.ok(f.calculation.trim(), f.kind + ' has no calculation');
    assert.ok(f.limits.length > 0, f.kind + ' has no limits');
  }
});
 
test('currency mismatch does not cross-allocate', () => {
  const c = makeCanonical([inv('INV-1', '100.00', 'EUR')], [pay('PAY-1', '100.00', 'USD', ['INV-1'])]);
  const r = reconcile(c);
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_invoice'));
  assert.ok(r.findings.some((f) => f.kind === 'unmatched_payment'));
});
