import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { datasetFromPeerEntities, reconcile } from '../../../src/process/finance/index.js';

// Third-party data. Only entities.json is read: the package's own notes about what each scenario is meant to show are not
// opened, so every conclusion below comes from the objects alone.
const ROOT = new URL('../../../fixtures/third-party/peer-fixtures/', import.meta.url);
const scenarios = readdirSync(ROOT).filter((d) => statSync(new URL(d + '/', ROOT)).isDirectory()).sort();
const entitiesOf = (name) => JSON.parse(readFileSync(new URL(name + '/entities.json', ROOT), 'utf8'));
const run = (name) => {
  const built = datasetFromPeerEntities(entitiesOf(name));
  return { built: built, result: built.ok ? reconcile(built.dataset) : null };
};

test('F40 every scenario is either expressed in our model or refused by name, and the object counts add up', () => {
  assert.equal(scenarios.length, 28);
  const totals = { invoices: 0, payments: 0, settlements: 0, settlementLines: 0, payouts: 0, bankTransactions: 0, claims: 0, orders: 0, amountsRefused: 0 };
  const refused = [];
  for (const name of scenarios) {
    const built = datasetFromPeerEntities(entitiesOf(name));
    if (!built.ok) { refused.push([name, built.notes[0]]); continue; }
    for (const k of Object.keys(totals)) totals[k] += built.counts[k];
  }
  assert.deepEqual(refused.map(([n]) => n), ['s16_fx_conversion']);
  assert.match(refused[0][1], /more than one currency \(EUR, USD\)/);
  assert.deepEqual(totals, { invoices: 51, payments: 17, settlements: 23, settlementLines: 69, payouts: 16, bankTransactions: 29, claims: 6, orders: 50, amountsRefused: 0 });
});

test('F41 a payout whose bank pointer is null is matched on the bank transaction reference, and says it was matched that way', () => {
  const { built, result } = run('s04_fees_and_discounts');
  assert.equal(built.counts.amountsRefused, 0);
  assert.equal(result.ok, true, JSON.stringify(result.findings));
  assert.equal(result.payouts[0].bankTransaction, 'agrees by reference');
  assert.equal(result.findings.filter((f) => f.code === 'PAYOUT_WITHOUT_BANK_TRANSACTION').length, 0, 'null is no pointer, not the name "null"');
});

test('F42 two bank transactions carrying the same payout id are reported as ambiguous rather than picked from', () => {
  const { result } = run('s22_duplicate_payout');
  const f = result.findings.filter((x) => x.code === 'BANK_TRANSACTION_AMBIGUOUS_REFERENCE');
  assert.equal(f.length, 1);
  assert.equal(f[0].subject.payoutId, 'PO-0001');
  assert.equal(f[0].subject.candidates.length, 2);
  assert.equal(result.payouts[0].bankTransaction, 'ambiguous by reference');
});

test('F43 a payment naming an invoice that is not there is a finding, and a split the source never stated is named as that', () => {
  const { result } = run('s19_orphan_reference');
  const codes = result.findings.map((f) => f.code).sort();
  assert.deepEqual(codes, ['ALLOCATION_SPLIT_NOT_STATED', 'ALLOCATION_TARGET_UNKNOWN']);
  assert.deepEqual(result.findings.filter((f) => f.code === 'ALLOCATION_TARGET_UNKNOWN').map((f) => f.subject.invoiceId), ['INV-DE-2026-0099']);
  const split = result.findings.find((f) => f.code === 'ALLOCATION_SPLIT_NOT_STATED');
  assert.deepEqual(split.subject.namedInvoiceIds, ['INV-DE-2026-0001', 'INV-DE-2026-0099']);
});

test('F44 a reversal nets the payment it reverses, and a reversal that carries an allocation is refused', () => {
  const { built, result } = run('s15_reversal');
  assert.equal(result.ok, true, JSON.stringify(result.findings));
  assert.equal(result.totals.paidMinor, 0, '89.00 paid and 89.00 reversed');
  assert.equal(result.totals.unappliedMinor, -8900);
  const withAllocation = datasetFromPeerEntities(entitiesOf('s15_reversal')).dataset;
  withAllocation.payments[1].allocations = [{ invoiceId: 'INV-DE-2026-0001', amountMinor: 8900 }];
  const r2 = reconcile(withAllocation);
  assert.equal(r2.findings.filter((f) => f.code === 'ALLOCATION_EXCEEDS_PAYMENT').length, 1);
  assert.equal(r2.totals.checks.allocationsWithinPayments, false);
});

test('F45 money that arrived with nothing it says it paid is a finding carrying the amount', () => {
  const { result } = run('s20_missing_allocation');
  const f = result.findings.filter((x) => x.code === 'PAYMENT_WITHOUT_ALLOCATION');
  assert.equal(f.length, 1);
  assert.equal(f[0].differenceMinor, 240000);
  assert.equal(result.totals.unappliedMinor, 240000);
});

test('F46 the third-party package reconciles to the same answer twice, scenario by scenario', () => {
  for (const name of scenarios) {
    const a = JSON.stringify(run(name));
    const b = JSON.stringify(run(name));
    assert.equal(a, b, name);
  }
});
