// The generator is the only source of data these checks are allowed to run on. It has to be
// deterministic, labelled, and independent of the detectors it is used to test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDataset, generateSettlementFile, rng } from '../synthetic.js';
import { parseSettlement } from '../../../src/ingest/settlement.js';

test('the same seed produces the same data, and a different seed produces different data', () => {
  const a = generateDataset({ seed: 7 });
  const b = generateDataset({ seed: 7 });
  const c = generateDataset({ seed: 8 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.payments, c.payments);
});

test('the dataset says it is synthetic in its own data, not only in a test name', () => {
  const d = generateDataset({ seed: 3 });
  assert.equal(d.meta.synthetic, true);
  assert.match(d.meta.label, /SYNTHETIC/);
  assert.equal(d.meta.generator, 'sfa/process/finance/synthetic.js');
});

test('the ledger names every fault the generator injected, before any detector runs', () => {
  const d = generateDataset({ seed: 7 });
  const codes = d.ledger.map((l) => l.code).sort();
  assert.deepEqual(codes, [
    'DANGLING_BANK_REFERENCE', 'DUPLICATE_NEW_ID', 'DUPLICATE_SHARED_EVENT_ID', 'FEE_NOT_RECONCILED',
    'LINE_WITHOUT_INVOICE', 'OVERPAYMENT', 'PAYMENT_ACROSS_TWO_INVOICES', 'SPLIT_PAYMENT_REVERSE_ORDER', 'UNDERPAYMENT',
  ]);
  for (const l of d.ledger) assert.ok(Number.isSafeInteger(l.amountMinor) && l.amountMinor > 0, l.code);
});

test('the generator writes the ugly cases it claims: reverse-order payments, a shared id, a missing bank line', () => {
  const d = generateDataset({ seed: 7 });
  const inv = d.invoices.find((i) => i.id === 'INV-1001');
  const pays = d.payments.filter((p) => (p.targets ?? []).includes(inv.id));
  assert.equal(pays.length, 3);
  assert.deepEqual(pays.map((p) => p.amountMinor), [4000, 5000, 3000]);
  assert.equal(pays.reduce((a, p) => a + p.amountMinor, 0), inv.totalMinor);
  const ids = d.events.map((e) => e.id);
  assert.ok(ids.length > new Set(ids).size, 'one event id must appear twice');
  assert.ok(d.payments.some((p) => !d.bankTransactions.some((b) => b.id === p.bankTransactionId)), 'one payment must point at a bank line that is not there');
});

test('the settlement file the generator writes is read by the real parser and adds up', () => {
  const text = generateSettlementFile({ seed: 7, withFaults: true });
  const p = parseSettlement(text, { fileName: 'synthetic-settlement.tsv' });
  assert.equal(p.ok, true);
  assert.ok(p.rows.length >= 10);
  assert.deepEqual(p.reconcile.map((r) => r.status), ['ok']);
  for (const row of p.rows) assert.equal(row.fileName, 'synthetic-settlement.tsv');
});

test('the generator is not the detector: it never calls one, and it carries no verdict', () => {
  const d = generateDataset({ seed: 7 });
  const text = JSON.stringify(d);
  assert.ok(!/duplicate_event_id|invoice_underpaid|dangling_reference|fee_differs/.test(text), 'the generated data must not carry detector verdicts');
  assert.ok(!('findings' in d));
});

test('the little random number generator is deterministic and stays in range', () => {
  const a = rng(1), b = rng(1);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});
