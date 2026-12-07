import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSettlement } from '../../../src/ingest/index.js';
import { parseExactAmount, datasetFromSettlement, datasetFromVendorCsv, reconcile } from '../../../src/process/finance/index.js';

const settlement = (file) => {
  const text = readFileSync(new URL('../../../fixtures/settlement/' + file, import.meta.url), 'utf8');
  return parseSettlement(text, { fileName: file });
};
const csv = readFileSync(new URL('../../../fixtures/generic/vendor-invoices-2026-11.csv', import.meta.url), 'utf8');

test('F18 the January settlement fixture: every order becomes an invoice and the settlement closes against them', () => {
  const built = datasetFromSettlement(settlement('settlement-synthetic-2026-01.txt'));
  assert.equal(built.counts.rows, 90);
  assert.equal(built.counts.orders, 30);
  assert.equal(built.counts.settlements, 1);
  assert.equal(built.counts.amountsRefused, 0, 'every amount in the file is exact in EUR');
  const s = built.settlements[0];
  assert.equal(s.totalMinor, 79090, 'the total the report states about itself');
  assert.equal(s.totalSource, 'summary row');
  assert.equal(s.chargesMinor, -41571);
  const r = reconcile(built.dataset);
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.totals.invoicedMinor, 120661);
  assert.equal(r.settlements[0].relation, 'closes: 30 invoices + charges');
  assert.equal(r.totals.invoicedMinor + s.chargesMinor, s.totalMinor, 'invoiced plus the charges the settlement took is what it paid');
});

test('F19 the February fixture states no total, so its total comes from its lines and is labelled as such', () => {
  const built = datasetFromSettlement(settlement('settlement-days-2026-02.txt'));
  assert.equal(built.counts.rows, 9);
  assert.equal(built.settlements[0].totalSource, 'sum of lines');
  assert.ok(built.notes.some((n) => /is not an independent check/.test(n)), 'a derived total is never presented as a check');
  const r = reconcile(built.dataset);
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.totals.invoicedMinor + built.settlements[0].chargesMinor, built.settlements[0].totalMinor);
});

test('F20 the March fixture is in AFN and is read in AFN, not assumed to be EUR', () => {
  const built = datasetFromSettlement(settlement('settlement-distinct-instants-2026-03.txt'));
  assert.equal(built.settlements[0].currency, 'AFN');
  assert.equal(built.settlements[0].totalMinor, 25203);
  assert.equal(built.counts.orders, 6);
  const r = reconcile(built.dataset);
  assert.equal(r.totals.currency, 'AFN');
  assert.equal(r.totals.invoicedMinor, 31350);
  assert.equal(r.ok, true, JSON.stringify(r.findings));
});

test('F21 one minor unit taken off the stated settlement total is caught, with the exact difference', () => {
  const parsed = settlement('settlement-synthetic-2026-01.txt');
  const tampered = { ...parsed, summaries: parsed.summaries.map((s) => ({ ...s, totalRaw: '790.89' })) };
  const built = datasetFromSettlement(tampered);
  const r = reconcile(built.dataset);
  const codes = r.findings.map((f) => f.code).sort();
  assert.deepEqual(codes, ['SETTLEMENT_INVOICES_PLUS_CHARGES_NOT_TOTAL', 'SETTLEMENT_LINES_NOT_TOTAL']);
  const relation = r.findings.find((f) => f.code === 'SETTLEMENT_INVOICES_PLUS_CHARGES_NOT_TOTAL');
  assert.equal(relation.differenceMinor, 1);
  assert.equal(r.settlements[0].relation, 'does not close');
});

test('F22 the vendor export: four invoices read exactly, and the three pathological rows are refused by name, not rounded', () => {
  const built = datasetFromVendorCsv(csv, { decimal: 'comma' });
  assert.equal(built.counts.rows, 7);
  assert.equal(built.counts.read, 4);
  assert.equal(built.counts.amountsRefused, 3);
  assert.deepEqual(built.invoices.map((i) => [i.id, i.grossMinor]), [
    ['INV-2026-0042', 123456],
    ['INV-2026-0043', 8900],
    ['INV-2026-0044', 1200000],
    ['INV-2026-0048', 45075]
  ]);
  const notes = built.notes.join(' | ');
  assert.match(notes, /line 5 .*AMOUNT_NOT_EXACT/, '0,005 is a half cent and is refused');
  assert.match(notes, /line 6 .*AMOUNT_EXPONENT_NOTATION/, '1.2e3 is exponent notation and is refused');
  assert.match(notes, /line 7 .*AMOUNT_MISSING/, 'the empty amount is refused');
  const r = reconcile(built.dataset);
  assert.equal(r.totals.invoicedMinor, 1377431);
  assert.equal(r.ok, true, JSON.stringify(r.findings));
});

test('F23 the decimal convention is stated by the caller, and a figure that does not match it is refused', () => {
  assert.deepEqual(parseExactAmount('1.234,56', 'EUR', { decimal: 'comma' }), { ok: true, minor: 123456 });
  assert.deepEqual(parseExactAmount('1,234.56', 'EUR', { decimal: 'dot' }), { ok: true, minor: 123456 });
  assert.deepEqual(parseExactAmount('73.50', 'EUR'), { ok: true, minor: 7350 }, 'the default is the dot convention the settlement reports use');
  assert.equal(parseExactAmount('1.234', 'EUR', { decimal: 'dot' }).code, 'AMOUNT_NOT_EXACT', 'a thousandth of a euro is not an amount, it is a rounding error waiting to happen');
  assert.deepEqual(parseExactAmount('1.234', 'EUR', { decimal: 'comma' }), { ok: true, minor: 123400 }, 'under the comma convention the dot is a thousands separator, so this is 1,234.00');
  assert.equal(parseExactAmount('1,2,3', 'EUR', { decimal: 'dot' }).code, 'AMOUNT_AMBIGUOUS');
  assert.equal(parseExactAmount('1.234.567', 'EUR', { decimal: 'dot' }).code, 'AMOUNT_AMBIGUOUS');
  assert.equal(parseExactAmount('100.5', 'JPY').code, 'AMOUNT_NOT_EXACT', 'a currency with no minor unit is held to its own exponent');
  assert.deepEqual(parseExactAmount('100', 'JPY'), { ok: true, minor: 100 });
  assert.equal(parseExactAmount('10', 'ZZZ').code, 'CURRENCY_UNKNOWN');
  assert.equal(parseExactAmount('', 'EUR').code, 'AMOUNT_MISSING');
  assert.equal(parseExactAmount('1,5', 'EUR', { decimal: 'comma' }).ok, true);
});

test('F24 the adapter is deterministic: the same file read twice gives the same model, byte for byte', () => {
  const a = JSON.stringify(datasetFromSettlement(settlement('settlement-synthetic-2026-01.txt')));
  const b = JSON.stringify(datasetFromSettlement(settlement('settlement-synthetic-2026-01.txt')));
  assert.equal(a, b);
  assert.equal(JSON.stringify(datasetFromVendorCsv(csv, { decimal: 'comma' })), JSON.stringify(datasetFromVendorCsv(csv, { decimal: 'comma' })));
});

test('F25 a file the settlement reader refuses is passed through, not turned into an empty dataset', () => {
  const built = datasetFromSettlement({ ok: false, error: 'EMPTY', message: 'The file is empty.' });
  assert.equal(built.dataset, null);
  assert.match(built.notes[0], /refused this file: EMPTY/);
});

test('A-DECIMAL an unknown decimal convention is refused once, by name, not turned into an empty model', () => {
  const r = datasetFromVendorCsv(csv, { decimal: 'x' });
  assert.equal(r.dataset, null);
  assert.equal(r.counts, null);
  assert.equal(r.reason, 'DECIMAL_CONVENTION_UNKNOWN');
  assert.deepEqual(r.notes, ['the decimal convention must be dot or comma, and this call states "x"']);
  const known = datasetFromVendorCsv(csv, { decimal: 'comma' });
  assert.equal(known.dataset.currency, 'EUR');
  assert.equal(known.dataset.invoices.length, 4);
  // ',' and '.' say the same thing as 'comma' and 'dot', and are read as that, not refused
  assert.deepEqual(datasetFromVendorCsv(csv, { decimal: ',' }).dataset, known.dataset);
  assert.equal(datasetFromVendorCsv('invoice date;invoice no;vendor;amount;currency;description\n2026-11-01;I-1;V;1234.56;EUR;x', { decimal: '.' }).dataset.invoices[0].grossMinor, 123456);
});
