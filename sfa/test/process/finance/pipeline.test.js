import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runFinancePipeline, RESULT_KEYS, SOURCE_KINDS } from '../../../src/process/index.js';
import * as processIndex from '../../../src/process/index.js';

const settlementText = () => readFileSync(new URL('../../../fixtures/settlement/settlement-synthetic-2026-01.txt', import.meta.url), 'utf8');
const vendorText = () => readFileSync(new URL('../../../fixtures/generic/vendor-invoices-2026-11.csv', import.meta.url), 'utf8');
const peerEntities = (name) => JSON.parse(readFileSync(new URL('../../../fixtures/third-party/peer-fixtures/' + name + '/entities.json', import.meta.url), 'utf8'));

test('P01 the money pipeline is reachable from the one entry point the app imports', () => {
  for (const name of ['runFinancePipeline', 'reconcile', 'allocate', 'financialProcess', 'datasetFromSettlement', 'datasetFromVendorCsv', 'datasetFromPeerEntities']) {
    assert.equal(typeof processIndex[name], 'function', name + ' is exported from src/process/index.js');
  }
  assert.deepEqual([...RESULT_KEYS].sort(), ['agreed', 'counts', 'currency', 'dataset', 'financial', 'findings', 'notEstablished', 'ok', 'process', 'reconcile', 'source', 'status']);
  assert.deepEqual([...SOURCE_KINDS], ['settlement', 'vendor-csv', 'peer-entities', 'dataset']);
});

test('P02 a real settlement file, end to end: read, reconciled, process read, and what it could not establish said out loud', () => {
  const r = runFinancePipeline({ kind: 'settlement', text: settlementText(), fileName: 'settlement-synthetic-2026-01.txt', origin: 'synthetic' });
  assert.deepEqual(Object.keys(r).sort(), [...RESULT_KEYS].sort(), 'the result carries exactly the documented keys');
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.status, 'ready');
  assert.deepEqual([r.source.kind, r.source.origin, r.source.label], ['settlement', 'synthetic', 'settlement-synthetic-2026-01.txt']);
  assert.equal(r.currency, 'EUR');
  assert.deepEqual(
    [r.counts.invoices, r.counts.payments, r.counts.settlements, r.counts.payouts, r.counts.bankTransactions, r.counts.events],
    [30, 0, 1, 0, 0, 90]
  );
  assert.equal(r.reconcile.totals.invoicedMinor, 120661);
  assert.equal(r.reconcile.totals.settledMinor, 79090);
  assert.equal(r.process.aggregates.orders, 30);
  assert.deepEqual(r.financial.activities, ['Fulfilment fee', 'Sale', 'Selling fee']);
  assert.equal(r.financial.lines.length, 5);
  assert.match(r.financial.lines[0], /^Read 90 lines from settlement-synthetic-2026-01\.txt: 30 invoices, 0 payments, 1 settlement, 0 payouts in EUR\.$/);
  assert.ok(!/\(s\)/.test(r.financial.lines.join(' ')), 'no line a person reads says "invoice(s)"');
  assert.ok(r.notEstablished.some((s) => /no payments are in this source/.test(s)));
  assert.ok(r.notEstablished.some((s) => /no bank transaction is in this source/.test(s)));
  assert.deepEqual(r.findings, []);
});

test('P03 the vendor export through the same call: four invoices read, three lines refused by name', () => {
  const r = runFinancePipeline({ kind: 'vendor-csv', text: vendorText(), fileName: 'vendor-invoices-2026-11.csv', decimal: 'comma', origin: 'synthetic' });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.deepEqual([r.counts.rows, r.counts.invoices, r.counts.amountsRefused], [7, 4, 3]);
  assert.equal(r.reconcile.totals.invoicedMinor, 1377431);
  assert.equal(r.process, null, 'an invoice export carries no process, and the result says null rather than an empty analysis');
  assert.ok(r.notEstablished.some((s) => /line 5 states an amount that cannot be read exactly/.test(s)));
  assert.match(r.financial.lines[0], /Read 7 lines .*: 4 invoices, 0 payments, 0 settlements, 0 payouts in EUR\./);
});

test('P04 a third-party scenario through the same call, with its findings and its gaps', () => {
  const r = runFinancePipeline({ kind: 'peer-entities', label: 's25_balanced_but_wrong', entities: peerEntities('s25_balanced_but_wrong') });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'findings');
  assert.equal(r.source.origin, 'third-party');
  assert.deepEqual([...new Set(r.findings.map((f) => f.code))].sort(), ['ORDER_BILLED_MORE_THAN_ORDERED', 'SETTLEMENT_LINE_SKU_NOT_IN_ORDER']);
  assert.ok(r.findings.every((f) => f.source === 'reconcile' && f.severity === 'error'));
  assert.ok(r.notEstablished.some((s) => /states no total of its own/.test(s)));
});

test('P05 the pipeline refuses what it cannot read, and says why, without inventing a result', () => {
  const noOrigin = runFinancePipeline({ kind: 'settlement', text: settlementText(), fileName: 'x.txt' });
  assert.equal(noOrigin.status, 'refused');
  assert.deepEqual(noOrigin.findings.map((f) => f.code), ['SOURCE_REFUSED']);
  assert.match(noOrigin.findings[0].message, /has to say whether it is an upload or a synthetic fixture/);
  assert.equal(noOrigin.reconcile, null);

  const badKind = runFinancePipeline({ kind: 'spreadsheet' });
  assert.equal(badKind.findings[0].subject.reason, 'UNKNOWN_SOURCE_KIND');

  const emptyText = runFinancePipeline({ kind: 'settlement', text: '', fileName: 'empty.txt', origin: 'uploaded' });
  assert.equal(emptyText.status, 'refused');
  assert.equal(emptyText.findings[0].subject.reason, 'EMPTY');
  assert.deepEqual(emptyText.financial.lines.length, 1);

  const mixedCurrency = runFinancePipeline({ kind: 'peer-entities', label: 's16', entities: peerEntities('s16_fx_conversion') });
  assert.equal(mixedCurrency.status, 'refused');
  assert.equal(mixedCurrency.findings[0].subject.reason, 'NOT_EXPRESSIBLE');
});

test('P06 an empty dataset through the pipeline is a ready result with nothing in it, not a refusal', () => {
  const r = runFinancePipeline({ kind: 'dataset', label: 'empty', dataset: { currency: 'EUR', invoices: [], payments: [], settlements: [], payouts: [], bankTransactions: [] } });
  assert.equal(r.status, 'ready');
  assert.equal(r.ok, true);
  assert.deepEqual([r.counts.invoices, r.counts.payments, r.counts.events], [0, 0, 0]);
  assert.equal(r.reconcile.totals.invoicedMinor, 0);
  assert.deepEqual(r.findings, []);
});

test('P07 twenty thousand invoices through the pipeline stay fast and correct', () => {
  const invoices = [];
  const payments = [];
  for (let i = 0; i < 20000; i++) {
    invoices.push({ id: 'INV-' + i, netMinor: 10000, vatMinor: 1900, grossMinor: 11900 });
    payments.push({ id: 'PAY-' + i, amountMinor: 11900, allocations: [{ invoiceId: 'INV-' + i, amountMinor: 11900 }] });
  }
  const started = process.hrtime.bigint();
  const r = runFinancePipeline({ kind: 'dataset', label: 'volume', dataset: { currency: 'EUR', invoices, payments, settlements: [], payouts: [], bankTransactions: [] } });
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(r.ok, true);
  assert.equal(r.reconcile.totals.openMinor, 0);
  assert.equal(r.counts.invoices, 20000);
  assert.ok(elapsedMs < 5000, 'the pipeline took ' + elapsedMs.toFixed(0) + ' ms');
});

test('P08 every refusal path returns the full documented result, with status refused, and never throws', () => {
  const unknownCurrency = { currency: 'XYZ', invoices: [], payments: [], settlements: [], payouts: [], bankTransactions: [] };
  const paths = [
    ['no input', () => runFinancePipeline(null)],
    ['unknown kind', () => runFinancePipeline({ kind: 'spreadsheet' })],
    ['settlement with no origin', () => runFinancePipeline({ kind: 'settlement', text: settlementText(), fileName: 'x.txt' })],
    ['vendor export with no origin', () => runFinancePipeline({ kind: 'vendor-csv', text: vendorText(), fileName: 'v.csv', decimal: 'comma' })],
    ['unknown decimal convention', () => runFinancePipeline({ kind: 'vendor-csv', text: vendorText(), fileName: 'v.csv', decimal: 'x', origin: 'synthetic' })],
    ['unreadable export', () => runFinancePipeline({ kind: 'vendor-csv', text: 'a;b', fileName: 'v.csv', origin: 'synthetic' })],
    ['nothing to hold', () => runFinancePipeline({ kind: 'peer-entities', entities: null })],
    ['no dataset', () => runFinancePipeline({ kind: 'dataset' })],
    ['dataset that cannot be reconciled', () => runFinancePipeline({ kind: 'dataset', dataset: unknownCurrency })]
  ];
  for (const [label, call] of paths) {
    let r;
    assert.doesNotThrow(() => { r = call(); }, label + ' threw');
    assert.deepEqual(Object.keys(r), [...RESULT_KEYS], label + ' did not return the documented shape');
    assert.equal(r.status, 'refused', label);
    assert.equal(r.ok, false, label);
    assert.ok(r.findings.length >= 1, label + ' refused without saying why');
    assert.ok(r.financial.lines.length >= 1, label + ' refused without a line a screen can show');
  }
  const reasons = paths.map(([, call]) => call().findings.map((f) => f.code).join(','));
  assert.deepEqual(reasons, [
    'SOURCE_REFUSED', 'SOURCE_REFUSED', 'SOURCE_REFUSED', 'SOURCE_REFUSED', 'SOURCE_REFUSED',
    'SOURCE_REFUSED', 'SOURCE_REFUSED', 'SOURCE_REFUSED', 'CURRENCY_UNKNOWN'
  ]);
  const notReconcilable = paths[8][1]();
  assert.equal(notReconcilable.reconcile.ok, false, 'the refusal carries the reconciliation that refused it');
  assert.equal(notReconcilable.dataset.currency, 'XYZ', 'and the dataset it could not reconcile');
  assert.equal(notReconcilable.currency, 'XYZ');
  assert.equal(notReconcilable.findings[0].source, 'reconcile');
  assert.equal(notReconcilable.counts, null, 'nothing was counted, so no count is stated');
});

test('P09 a field this source kind does not read is named, not ignored', () => {
  const r = runFinancePipeline({ kind: 'settlement', text: settlementText(), fileName: 'x.txt', origin: 'synthetic', decimal: 'comma', quantity: 3 });
  assert.ok(r.notEstablished.some((s) => s.includes('"decimal"')), 'decimal is not read for a settlement');
  assert.ok(r.notEstablished.some((s) => s.includes('"quantity"')), 'a field the pipeline has never heard of is named too');
  assert.ok(!r.notEstablished.some((s) => s.includes('"text"')), 'a field it did read is not named');
  assert.equal(r.status, 'ready');
  const exportRead = runFinancePipeline({ kind: 'vendor-csv', text: vendorText(), fileName: 'v.csv', origin: 'synthetic', decimal: 'comma' });
  assert.ok(!exportRead.notEstablished.some((s) => s.includes('"decimal"')), 'decimal is read for an export');
});

test('P10 a source that stops in the middle is reported with its findings, not smoothed over and not refused', () => {
  const text = settlementText();
  const r = runFinancePipeline({ kind: 'settlement', text: text.slice(0, Math.floor(text.length / 2)), fileName: 'settlement-cut-in-half.txt', origin: 'synthetic' });
  assert.deepEqual(Object.keys(r), [...RESULT_KEYS]);
  assert.equal(r.status, 'findings');
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((f) => f.code === 'SETTLEMENT_LINES_NOT_TOTAL'), JSON.stringify(r.findings.map((f) => f.code)));
  assert.ok(r.counts.invoices > 0, 'the rows it did read are still read');
});
