// End to end: one synthetic dataset through every check, scored against the generator's own ledger, and
// every finding held to the contract and to the plain-language rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditFinances } from '../audit.js';
import { validateFinding, renderFinding, REAL_DATA_LIMIT } from '../findings.js';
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

test('a seller\'s own report is checked, labelled as unvalidated, and never claimable', () => {
  const dataset = generateDataset({ seed: 7 });
  const supplied = { ...dataset, meta: { ...dataset.meta, synthetic: false, label: 'SELLER SUPPLIED' } };
  const r = auditFinances(supplied);
  // The checks run on real data: the same faults are found, and the allocation and reconciliation exist.
  assert.equal(r.dataset.synthetic, false);
  assert.equal(r.dataset.label, 'SELLER SUPPLIED');
  assert.equal(r.dataset.validation.dataOrigin, 'supplied');
  assert.equal(r.dataset.validation.findingsCanBeClaimable, false);
  assert.ok(r.findings.length > 0, 'real data still produces findings');
  assert.ok(r.allocation.invoices.length > 0);
  assert.equal(r.reconciliation.status, 'differences');
  for (const f of r.findings) {
    assert.notEqual(f.status, 'claimable', 'a finding from unvalidated data can never be claimable: ' + f.kind);
    assert.ok(f.evidence.limits.includes(REAL_DATA_LIMIT), 'every finding carries the limit: ' + f.kind);
  }
  assert.equal(r.dataset.validation.limit, REAL_DATA_LIMIT);
});

test('the same dataset labelled synthetic keeps its claim and is not given the limit', () => {
  const dataset = generateDataset({ seed: 7 });
  const r = auditFinances(dataset);
  assert.equal(r.dataset.synthetic, true);
  assert.equal(r.dataset.validation.dataOrigin, 'generated');
  assert.equal(r.dataset.validation.findingsCanBeClaimable, true);
  assert.equal(r.dataset.validation.limit, null);
  for (const f of r.findings) assert.ok(!f.evidence.limits.includes(REAL_DATA_LIMIT));
  // The two runs find the same faults; only the claim and the label differ.
  const supplied = auditFinances({ ...dataset, meta: { ...dataset.meta, synthetic: false, label: 'SELLER SUPPLIED' } });
  assert.deepEqual(r.findings.map((f) => f.id).sort(), supplied.findings.map((f) => f.id).sort());
});

test('a reconciliation difference is a finding, and the summary only points at it', () => {
  const r = run(7).result;
  assert.ok(r.reconciliation.differences.length >= 3);
  const byId = new Map(r.findings.map((f) => [f.id, f]));
  for (const d of r.reconciliation.differences) {
    assert.ok(d.findingId, 'every difference names its finding: ' + d.code);
    assert.equal(d.finding, undefined, 'the summary is not a second copy of the finding: ' + d.code);
    const f = byId.get(d.findingId);
    assert.ok(f, 'the finding the summary points at is in the same result: ' + d.code);
    assert.ok(f.title && /[.!?]$/.test(f.title));
    assert.ok(f.action && /[.!?]$/.test(f.action));
    assert.ok(f.evidence.rows.length > 0);
    assert.ok(f.evidence.calculation.trim());
    assert.ok(['high', 'medium', 'low'].includes(f.evidence.confidence));
    assert.equal(f.money.currency, r.dataset.currency);
  }
  // One authoritative description: the same finding object, not a second copy with its own wording.
  assert.equal(new Set(r.findings.map((f) => f.id)).size, r.findings.length, 'no two findings share an id');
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
