// End to end: one synthetic dataset through every check, scored against the generator's own ledger, and
// every finding held to the contract and to the plain-language rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditFinances } from '../audit.js';
import { validateFinding, renderFinding } from '../findings.js';
import { generateDataset } from '../synthetic.js';
import { parseSettlement } from '../../../src/ingest/settlement.js';

const run = (seed = 7) => {
  const dataset = generateDataset({ seed });
  const parsed = dataset.settlementFiles.map((f) => parseSettlement(f.text, { fileName: f.name }));
  return { dataset, result: auditFinances(dataset, { parsedSettlements: parsed }) };
};

test('the envelope is the contract shape, with the dataset fingerprint and label', () => {
  const { result } = run();
  assert.equal(result.schema, 'invoiceguard.analysis-result.v1');
  assert.equal(result.dataset.synthetic, true);
  assert.match(result.dataset.label, /SYNTHETIC/);
  assert.match(result.dataset.sha256, /^[0-9a-f]{64}$/);
  assert.ok(result.dataset.rowCount > 10);
  assert.equal(result.dataset.currency, 'EUR');
  assert.equal(result.settlementAudit.ran, true);
  assert.equal(result.process.ran, false);
  assert.equal(result.process.comparable, false);
  assert.equal(result.netRevenue.ran, true);
  assert.equal(result.netRevenue.reconciles, true);
  assert.ok(Array.isArray(result.findings));
});

test('every fault the generator injected is found, with the right amount', () => {
  const { result } = run();
  const byKind = (kind) => result.findings.filter((f) => f.kind === kind);
  const has = (kind, amount) => byKind(kind).some((f) => f.money.amount === amount);
  assert.ok(has('invoice_underpaid', '35.00'), 'underpayment');
  assert.ok(has('payment_not_fully_applied', '20.00'), 'overpayment');
  assert.ok(has('duplicate_event_id', '45.00'), 'duplicate sharing an id');
  assert.ok(has('duplicate_movement', '45.00'), 'duplicate under a new id');
  assert.ok(byKind('dangling_reference').length >= 1, 'dangling bank reference');
  assert.ok(has('fee_differs', '2.50'), 'fee that does not reconcile');
  assert.ok(has('settlement_line_without_invoice', '77.00'), 'line with no invoice');
  const inv1001 = result.allocation.invoices.find((i) => i.id === 'INV-1001');
  assert.equal(inv1001.status, 'paid', 'three payments in reverse order settle the invoice');
  const p2004 = result.allocation.payments.find((p) => p.id === 'PAY-2004');
  assert.equal(p2004.appliedMinor, 34000, 'one payment across two invoices');
  assert.equal(p2004.allocations.length, 2);
});

test('the duplicate copy is out of the paid total but still named in the data and the finding', () => {
  const { result } = run();
  const copy = result.allocation.payments.find((p) => p.id === 'PAY-2008');
  assert.equal(copy.skipped, 'DUPLICATE_COPY');
  assert.equal(copy.appliedMinor, 0);
  assert.ok(result.findings.some((f) => f.kind === 'duplicate_movement' && f.events.some((e) => e.eventId === 'PAY-2008')));
  assert.ok(result.integrity.some((i) => i.code === 'DUPLICATE_EVENT_ID'));
});

test('the totals never count the same money twice, and say how much was counted twice', () => {
  const { result } = run();
  const t = result.totals.EUR;
  assert.equal(t.countedTwice, '90.00');
  assert.equal(t.paid, '610.00');
  assert.equal(t.outstanding, '35.00');
  assert.equal(t.unapplied, '20.00');
});

test('every finding in the envelope passes the contract check on its own', () => {
  const { result } = run();
  assert.ok(result.findings.length >= 8);
  for (const f of result.findings) assert.equal(validateFinding(f), true, f.kind);
});

test('every finding is readable in the order a seller needs: what, how much, where, what to do', () => {
  const { result } = run();
  for (const f of result.findings) {
    const text = renderFinding(f);
    const lines = text.split('\n');
    assert.match(lines[0], /^What happened: /);
    assert.match(lines[1], /^Amount: \d+(\.\d+)? [A-Z]{3}$/);
    assert.ok(lines.slice(2, -1).every((l) => l.startsWith('Document: ')), f.kind);
    assert.match(lines[lines.length - 1], /^What to do: /);
  }
});

test('a dataset that is not labelled synthetic is refused outright', () => {
  const dataset = generateDataset({ seed: 7 });
  const unlabelled = { ...dataset, meta: { ...dataset.meta, synthetic: false, label: 'SELLER SUPPLIED' } };
  assert.throws(() => auditFinances(unlabelled), (e) => e.code === 'NOT_SYNTHETIC');
  const allowed = auditFinances(unlabelled, { allowUnlabelled: true });
  assert.equal(allowed.dataset.synthetic, true); // it is still reported as what the caller said it was: a test run
});

test('the result is the same twice for the same dataset', () => {
  const a = run(11).result;
  const b = run(11).result;
  assert.deepEqual(a, b);
});

test('a different seed changes the data and keeps every check working', () => {
  const { result } = run(99);
  assert.equal(result.netRevenue.reconciles, true);
  assert.ok(result.findings.length >= 8);
  for (const f of result.findings) assert.equal(validateFinding(f), true, f.kind);
});
