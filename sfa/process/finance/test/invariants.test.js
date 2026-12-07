// The properties that must hold whatever the data says. The static scan is the one that would catch a
// float creeping back into money; the randomized runs are the ones that catch a rounding rule that only
// breaks on an amount nobody typed by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allocatePayments } from '../allocation.js';
import { auditFinances } from '../audit.js';
import { validateFinding } from '../findings.js';
import { generateDataset, rng } from '../synthetic.js';

const DIR = fileURLToPath(new URL('../', import.meta.url));
const SOURCES = readdirSync(DIR).filter((f) => f.endsWith('.js'));

test('no floating point touches money: no parseFloat, no rounding, no scaling by a hundred', () => {
  // synthetic.js formats numbers into a text file it generates; that text is data, not money arithmetic.
  const checked = SOURCES.filter((f) => f !== 'synthetic.js');
  assert.ok(checked.length >= 7, 'the scan must cover every module');
  for (const file of checked) {
    const text = readFileSync(DIR + file, 'utf8');
    for (const [pattern, why] of [[/parseFloat\s*\(/, 'parseFloat'], [/Math\.round\s*\(/, 'Math.round'], [/toFixed\s*\(/, 'toFixed'], [/\*\s*100\b/, 'multiplying by 100'], [/\/\s*100\b/, 'dividing by 100']]) {
      assert.ok(!pattern.test(text), file + ' uses ' + why + ' on money');
    }
  }
});

test('the modules never reach for a mining or reconciliation library', () => {
  for (const file of SOURCES) {
    const text = readFileSync(DIR + file, 'utf8');
    assert.ok(!/from ['"](pm4py|ocelescope|ocpa|propel)/i.test(text), file + ' imports a third-party miner');
  }
});

test('for two hundred random datasets, every payment is either applied or reported, and nothing is lost', () => {
  const rand = rng(2026);
  const pick = (n) => Math.floor(rand() * n);
  for (let run = 0; run < 200; run++) {
    const nInv = 1 + pick(4);
    const invoices = Array.from({ length: nInv }, (_, i) => ({
      id: 'INV-' + i, currency: 'EUR', totalMinor: 100 + pick(100000),
      issuedOn: '2026-11-0' + (1 + pick(5)), dueOn: '2026-11-1' + pick(9),
    }));
    const payments = Array.from({ length: pick(7) }, (_, i) => ({
      id: 'P-' + i, currency: 'EUR', amountMinor: pick(120000), receivedOn: '2026-11-0' + (1 + pick(9)),
    }));
    const r = allocatePayments({ invoices, payments });
    const applied = r.payments.reduce((a, p) => a + p.appliedMinor, 0);
    const unapplied = r.payments.reduce((a, p) => a + p.unappliedMinor, 0);
    const paid = r.invoices.reduce((a, i) => a + i.paidMinor, 0);
    const received = payments.reduce((a, p) => a + p.amountMinor, 0);
    assert.equal(applied + unapplied, received, 'run ' + run);
    assert.equal(applied, paid, 'run ' + run);
    for (const inv of r.invoices) {
      assert.ok(inv.paidMinor >= 0, 'run ' + run);
      assert.ok(inv.paidMinor <= inv.totalMinor, 'no payment may overpay an invoice it did not name: run ' + run);
      assert.equal(inv.paidMinor + inv.outstandingMinor, inv.totalMinor, 'run ' + run);
    }
    for (const inv of r.invoices) {
      for (const a of inv.allocations) assert.ok(Number.isSafeInteger(a.amountMinor));
    }
  }
});

test('for ten seeds, every finding the audit produces is a contract finding', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const dataset = generateDataset({ seed });
    const result = auditFinances(dataset);
    assert.ok(result.findings.length > 0, 'seed ' + seed);
    for (const f of result.findings) assert.equal(validateFinding(f), true, 'seed ' + seed + ' ' + f.kind);
    for (const c of Object.values(result.totals)) for (const v of Object.values(c)) assert.match(String(v), /^-?\d+(\.\d+)?$/);
  }
});

test('the audit refuses a dataset with no settlement rather than inventing a result', () => {
  const dataset = { ...generateDataset({ seed: 5 }), settlements: [], settlementLines: [] };
  const result = auditFinances(dataset);
  assert.equal(result.settlementAudit.ran, false);
  assert.ok(result.settlementAudit.notRun.some((n) => n.rule === 'FIN-REC-01'));
  assert.ok(result.findings.every((f) => f.kind !== 'invoice_not_in_settlement'));
});
