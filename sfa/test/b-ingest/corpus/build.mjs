// Builds the fixed ingest corpus: node test/b-ingest/corpus/build.mjs. Deterministic. Writes *.tsv (raw bytes) and expected.json.
// SYNTHETIC. Shapes follow the research doc (docs/research/amazon-report-formats.md) and the observed value sets, not any real seller file.
// Expected values are computed HERE from the intended rows, independently of the parser under test.
import { writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const DIR = fileURLToPath(new URL('./', import.meta.url));
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const eu = (c) => { const neg = c < 0; const a = Math.abs(c); const i = Math.floor(a / 100), f = String(a % 100).padStart(2, '0'); return (neg ? '-' : '') + String(i).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + f; };
const uk = (c) => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + '.' + String(Math.abs(c) % 100).padStart(2, '0');
// a line: [amount-type, amount-description, cents, sku, qty, orderId, txType]
const L = (t, d, c, sku, q = '1', o = '1', tx = 'Order') => ({ t, d, c, sku, q, o, tx });
const LINES = (sku1, sku2) => [L('ItemPrice', 'Principal', 2999, sku1, '1', '171-1'), L('ItemPrice', 'Tax', 570, sku1, '1', '171-1'), L('ItemFees', 'Commission', -450, sku1, '1', '171-1'), L('ItemFees', 'FBAPerUnitFulfillmentFee', -312, sku1, '1', '171-1'),
  L('ItemPrice', 'Principal', 125000, sku2, '2', '171-2'), L('ItemFees', 'Commission', -18750, sku2, '2', '171-2'), L('ItemFees', 'FBAperOrderFulfillmentFee', -640, sku2, '2', '171-2')];
function build({ id, currency, mp, fmt, date, lines, summary = 'sum', eol = '\n', bom = false, enc = 'utf8', header = COLS, extra = [], trailingSummary = false, totalOverride = null }) {
  const sum = lines.reduce((p, l) => p + l.c, 0);
  const total = totalOverride ?? sum; const out = [];
  const row = (o) => header.map((h) => o[h] ?? '').join('\t');
  if (summary) out.push(row({ 'settlement-id': id, 'settlement-start-date': date.start, 'settlement-end-date': date.end, 'deposit-date': date.deposit, 'total-amount': fmt(total), currency }));
  for (const l of lines) out.push(row({ 'settlement-id': id, currency, 'transaction-type': l.tx, 'order-id': l.o, 'marketplace-name': mp, 'amount-type': l.t, 'amount-description': l.d, amount: fmt(l.c), 'posted-date': date.posted, 'posted-date-time': date.postedTime, sku: l.sku, 'quantity-purchased': l.q }));
  for (const e of extra) out.push(e);
  if (trailingSummary) out.push(row({ 'settlement-id': id, 'settlement-start-date': date.start, 'settlement-end-date': date.end, 'deposit-date': date.deposit, 'total-amount': fmt(total), currency }));
  const text = header.join('\t') + eol + out.join(eol) + eol;
  let buf = enc === 'latin1' ? Buffer.from(text, 'latin1') : Buffer.from(text, 'utf8'); if (bom) buf = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), buf]);
  return { buf, sum };
}
const DE = { start: '01.10.2024 00:00:00 UTC', end: '15.10.2024 00:00:00 UTC', deposit: '17.10.2024', posted: '09.10.2024', postedTime: '09.10.2024 14:28:39 UTC' };
const ES = { ...DE, posted: '10.10.2024', postedTime: '10.10.2024 08:01:02 UTC' };
const UKD = { start: '2024-10-01 00:00:00 UTC', end: '2024-10-15 00:00:00 UTC', deposit: '2024-10-17', posted: '2024-10-09', postedTime: '2024-10-09 14:28:39 UTC' };
const cases = []; const add = (name, o, expect = {}) => { const r = build(o); writeFileSync(DIR + name, r.buf); cases.push({ name, o, r, expect }); };
const ok = (lines, extra = {}) => ({ rows: lines.length, notRead: {}, ...extra });
const L1 = LINES('ES-ABC-001', 'ES-DEF-002'), L2 = LINES('DE-ABC-001', 'DE-DEF-002');
add('es-eur-comma-dotted.tsv', { id: '10000001', currency: 'EUR', mp: 'Amazon.es', fmt: eu, date: ES, lines: L1 }, { reconcile: 'ok' });
add('de-eur-comma-dotted.tsv', { id: '10000002', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2 }, { reconcile: 'ok' });
const AC = [L('ItemPrice', 'Principal', 1999, 'CAFÉ-ñandú'), L('ItemFees', 'Commission', -300, 'CAFÉ-ñandú'), L('ItemFees', 'FBAPerUnitFulfillmentFee', -250, 'ÀÉÎÕÜ-5')];
add('cp1252-accents.tsv', { id: '10000003', currency: 'EUR', mp: 'Amazon.fr', fmt: eu, date: DE, lines: AC, enc: 'latin1' }, { reconcile: 'ok', encoding: 'windows-1252', guessed: true, skus: ['CAFÉ-ñandú', 'ÀÉÎÕÜ-5'] });
add('utf8-bom.tsv', { id: '10000004', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2, bom: true }, { reconcile: 'ok', encoding: 'utf-8', guessed: false });
add('crlf.tsv', { id: '10000005', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2, eol: '\r\n' }, { reconcile: 'ok' });
const QS = [L('ItemPrice', 'Principal', 1500, '"TAB\tSKU"'), L('ItemFees', 'Commission', -225, '"NEW\nLINE-SKU"'), L('ItemPrice', 'Principal', 800, 'PLAIN-1')];
add('quoted-tab-newline.tsv', { id: '10000006', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: QS }, { reconcile: 'ok', skus: ['TAB\tSKU', 'NEW\nLINE-SKU', 'PLAIN-1'], quotedMultiline: 1, physicalLines: [3, 4, 6] });
add('trailing-totals.tsv', { id: '10000007', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2, trailingSummary: true }, { reconcile: 'ok', summaryRows: 2 });
// duplicate header column: the header is built by hand
const DUPH = [...COLS, 'amount'];
// Code changed on purpose: a repeated header column is now DUPLICATE_COLUMN, not MISSING_COLUMNS, so the refusal names the real defect and the user gets the remedy for it.
add('duplicate-headers.tsv', { id: '10000008', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2, header: DUPH }, { refused: 'DUPLICATE_COLUMN' });
const ZQ = [L('ItemPrice', 'Principal', 2500, 'ZERO-QTY-1', '0'), L('ItemFees', 'Commission', -375, 'ZERO-QTY-1', '0'), L('ItemPrice', 'Principal', 1000, 'ZERO-QTY-2', '1')];
add('zero-quantity.tsv', { id: '10000009', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: ZQ }, { reconcile: 'ok', qtyNull: 2 });
add('summary-mismatch.tsv', { id: '10000010', currency: 'EUR', mp: 'Amazon.de', fmt: eu, date: DE, lines: L2, totalOverride: 99999 }, { reconcile: 'mismatch' });
// UK, one settlement split across two files (same settlement-id): A has the summary and the first lines, B the rest and no summary
const UA = [L('ItemPrice', 'Principal', 4999, 'UK-AAA-1'), L('ItemFees', 'Commission', -750, 'UK-AAA-1'), L('ItemFees', 'FBAPerUnitFulfillmentFee', -289, 'UK-AAA-1')];
const UB = [L('ItemPrice', 'Principal', 3500, 'UK-BBB-2'), L('ItemFees', 'Commission', -525, 'UK-BBB-2'), L('ItemFees', 'NewUKSurchargeFee', -41, 'UK-BBB-2', '1', '171-9', 'other-transaction')];
const ukTotal = [...UA, ...UB].reduce((p, l) => p + l.c, 0);
add('uk-gbp-split-a.tsv', { id: '10000011', currency: 'GBP', mp: 'Amazon.co.uk', fmt: uk, date: UKD, lines: UA, totalOverride: ukTotal }, { reconcile: 'mismatch', splitGroup: 'uk' });
add('uk-gbp-split-b.tsv', { id: '10000011', currency: 'GBP', mp: 'Amazon.co.uk', fmt: uk, date: UKD, lines: UB, summary: '' }, { reconcile: 'no_summary', splitGroup: 'uk', unknownValueRows: 1 });
const exp = { _note: 'SYNTHETIC corpus. Expected values are computed by build.mjs from the intended rows, not from the parser. Sums are cents.', splitTotals: { uk: { settlementTotalCents: ukTotal, currency: 'GBP' } }, files: {} };
for (const c of cases) {
  const e = c.expect; const isRef = !!e.refused;
  exp.files[c.name] = { ...(isRef ? { refused: e.refused } : { rows: c.o.lines.length, lineSumCents: c.r.sum, currency: c.o.currency, reconcile: e.reconcile }), ...Object.fromEntries(Object.entries(e).filter(([k]) => !['refused', 'reconcile'].includes(k))), unknownValueRows: e.unknownValueRows ?? 0 };
  if (!isRef) exp.files[c.name].lineSumCents = c.r.sum;
  if (c.o.totalOverride != null) exp.files[c.name].summaryTotalCents = c.o.totalOverride;
}
writeFileSync(DIR + 'expected.json', JSON.stringify(exp, null, 1) + '\n');
console.log(cases.length, 'fixtures written');
