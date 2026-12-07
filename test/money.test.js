// Money defects at the root of 24d429a. Properties P1-P5 of the product task.
// P1 one stored scale for VAT; P2 printed rate equals the true rate; P3 qty x printed unit rounds back
// to the printed base and the base never moves; P4 header totals equal the sum of the printed lines at
// the currency scale; P5 a three-decimal currency prints to the fils.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { openDb } from '../src/db.js';
import { parseVidr } from '../src/vidr.js';
import { parseOrderReport } from '../src/manual.js';
import { buildInvoice } from '../src/invoice.js';
import { printedRows } from '../src/pdf.js';
import { moneyText, rateText, unitText, roundMoney, exponentOf } from '../src/money-format.js';

const db = () => openDb(':memory:');
const seller = { id: 's', name: 'Tienda', nif: 'B11111111', address: 'Calle 1' };
const DATE = new Date('2026-01-01');
const vidr = () => parseVidr(readFileSync(new URL('../fixtures/vidr.tsv', import.meta.url), 'utf8'));
const manualRows = (over = {}) => [{ 'order-id': 'P1', 'item-price': '121.00', 'item-tax': '21.00', 'shipping-price': '4.84', 'shipping-tax': '0.84', 'quantity-purchased': '1', currency: 'EUR', 'buyer-company-name': 'ACME SL', 'buyer-tax-registration-id': 'ESB12345674', 'buyer-tax-registration-country': 'ES', 'bill-name': 'ACME SL', 'bill-address-1': 'Calle Mayor 1', 'bill-city': 'Madrid', 'bill-postal-code': '28001', 'bill-country': 'ES', 'product-name': 'Widget', sku: 'W1', 'sales-channel': 'amazon.es', ...over }];
// Read a printed amount back into a number: grouping dots out, decimal comma in, currency token off.
const parsePrinted = (s) => Number(String(s).trim().split(' ')[0].replace(/\./g, '').replace(',', '.'));

test('P1: the manual and the VIDR path store the same VAT rate for the same sale', () => {
  const man = parseOrderReport(manualRows()).shipments[0];
  const v = vidr().find(s => s.buyerVat === 'ESB12345674');
  assert.equal(man.items[0].vatRate, 0.21, 'manual path stores the fraction the record holds');
  assert.equal(v.items[0].vatRate, 0.21, 'VIDR path stores the same fraction');
  // Both store sites in the manual path: the item is `vatRate`, the shipping extra is `rate`, and
  // dividing only one of them prints one line at 21% and the other at 2100%.
  assert.equal(man.items[0].extras[0].rate, 0.21, 'the shipping extra stores the same fraction');
  const a = buildInvoice(db(), seller, man, { date: DATE }), b = buildInvoice(db(), seller, v, { date: DATE });
  assert.equal(a.lines[0].rate, b.lines[0].rate);
  assert.equal(rateText(a.lines[0].rate), '21%');
  assert.equal(rateText(b.lines[0].rate), '21%');
  const shipLine = a.lines.find(l => l.description === 'Gastos de envío');
  assert.ok(shipLine, 'the shipping extra becomes its own invoice line');
  assert.equal(rateText(shipLine.rate), '21%', 'the shipping line prints 21%, not 2100%');
});

test('P2: the printed rate equals the true rate at 0, 4, 10 and 21 percent', () => {
  for (const [r, want] of [[0, '0%'], [0.04, '4%'], [0.10, '10%'], [0.21, '21%']]) assert.equal(rateText(r), want);
  assert.equal(rateText(21), '21%', 'a record written by the old percent bug prints 21%, never 2100%');
  assert.equal(rateText(0.23), '23%');
  // The rule is written down, not inferred from whatever looks plausible: above 1 is a percent, at or
  // below 1 is a fraction, and a percent outside 0-30 is refused instead of drawn onto a document.
  assert.throws(() => rateText(0.5), /outside the 0-30% range/, 'a fraction of 0.5 is 50%, not a rate this product accepts');
  assert.throws(() => rateText(1), /outside the 0-30% range/, 'exactly 1.0 reads as a fraction, so 100%, and is refused');
  assert.throws(() => rateText(31), /outside the 0-30% range/);
  assert.throws(() => rateText('abc'), /not a number/);
  const inv = buildInvoice(db(), seller, parseOrderReport(manualRows()).shipments[0], { date: DATE });
  const rows = printedRows(inv);
  assert.equal(rows.lines[0].rate, '21%');
  assert.ok(!JSON.stringify(rows).includes('2100'), 'the rate is never printed as 2100%');
});

test('P3: qty x printed unit rounds back to the printed base, and the base never moves', () => {
  for (const [base, qty] of [[40, 1], [40, 2], [40, 3], [40, 7], [40, 100], [100, 3], [121, 7], [0.03, 3], [1234.567, 3]]) {
    const unit = unitText(base, qty, 'EUR'), back = roundMoney(parsePrinted(unit) * qty, 'EUR'), want = roundMoney(base, 'EUR');
    assert.equal(back, want, `${base} / ${qty} prints ${unit} and rounds back to ${back}, not ${want}`);
    assert.equal(moneyText(base, 'EUR'), moneyText(want, 'EUR'), 'the printed base is the same before and after');
  }
});

test('P4: header totals equal the sum of the printed lines at the currency scale', () => {
  const inv = buildInvoice(db(), seller, vidr().find(x => x.buyerVat === 'ESB12345674'), { date: DATE });
  const rows = printedRows(inv);
  const sum = (k) => rows.lines.reduce((a, l) => a + parsePrinted(l[k]), 0);
  assert.equal(rows.totals.excl, moneyText(sum('base'), inv.currency), 'Base imponible is the sum of the printed lines');
  assert.equal(rows.totals.vat, moneyText(sum('vat'), inv.currency), 'IVA is the sum of the printed lines');
  assert.equal(rows.totals.incl, moneyText(sum('base') + sum('vat'), inv.currency), 'TOTAL is base plus IVA as printed');
  assert.equal(moneyText(inv.totals.excl, inv.currency), rows.totals.excl, 'the stored total and the printed total are one number');
  const kwd = { ...inv, currency: 'KWD', items: undefined, lines: [{ description: 'A', qty: 3, unitExcl: 1234.567 / 3, rate: 0, excl: 1234.567, vat: 0 }], totals: undefined };
  const k = buildInvoice(db(), seller, { ...vidr().find(x => x.buyerVat === 'ESB12345674'), currency: 'KWD', items: [{ sku: 'K', name: 'A', qty: 3, unitExcl: 1234.567 / 3, vatRate: 0, exclTotal: 1234.567, vatTotal: 0, extras: [] }] }, { date: DATE });
  const kr = printedRows(k);
  assert.equal(kr.lines[0].base, '1234,567 KWD', 'the KWD base keeps its fils');
  assert.equal(kr.totals.incl, '1234,567 KWD', 'the KWD total keeps its fils');
});

test('P5: a three-decimal currency prints three decimals to the fils', () => {
  // es-ES does not group four-digit numbers, the same as today's EUR output; the point here is the three decimals.
  for (const [n, want] of [[1234.567, '1234,567 KWD'], [2000.005, '2000,005 KWD'], [3000.001, '3000,001 KWD'], [12345.678, '12.345,678 KWD']]) assert.equal(moneyText(n, 'KWD'), want);
  assert.equal(exponentOf('KWD'), 3); assert.equal(exponentOf('EUR'), 2);
  assert.equal(moneyText(1234.567, 'EUR'), '1234,57 €', 'a two-decimal currency is unchanged');
});

test('P1b: KSeF takes its own percent input, and a stored fraction converts at that boundary', async () => {
  const { buildFa3 } = await import('../src/ksef.js');
  const fa = { sellerNip: '5260250995', sellerName: 'S', sellerAddr1: 'a', sellerAddr2: 'b', buyerName: 'B', buyerCountry: 'DE', buyerVatId: 'DE123456789', number: 'FV/1', date: '2026-11-25', currency: 'EUR', vatRate: 23, lines: [{ desc: 'Item', qty: 2, unitNet: 50 }] };
  assert.match(buildFa3(fa), /<P_12>23<\/P_12>/, 'its own input is a percentage');
  assert.match(buildFa3({ ...fa, vatRate: 0.23 }), /<P_12>23<\/P_12>/, 'a stored fraction is converted once, at this boundary');
  assert.throws(() => buildFa3({ ...fa, vatRate: 0.21 }), /only 23\/8\/5 rates/, 'a Spanish 21% line is refused, never printed as 0.21% or 21%');
});

test('P1c: FA3 built from a parseOrderReport shipment, not a hand-written percent', async () => {
  const { buildFa3 } = await import('../src/ksef.js');
  const pl = parseOrderReport([{ 'order-id': 'PL1', 'item-price': '123.00', 'item-tax': '23.00', 'quantity-purchased': '1', currency: 'PLN', 'buyer-company-name': 'Firma PL', 'buyer-tax-registration-id': '5260250995', 'buyer-tax-registration-country': 'PL', 'bill-name': 'Firma PL', 'bill-address-1': 'ul. Testowa 1', 'bill-city': 'Warszawa', 'bill-postal-code': '00-001', 'bill-country': 'PL', 'product-name': 'Item', sku: 'P1', 'sales-channel': 'amazon.pl' }]).shipments[0];
  assert.equal(pl.items[0].vatRate, 0.23, 'the store holds the fraction');
  const xml = buildFa3({ sellerNip: '5260250995', sellerName: 'S', sellerAddr1: 'a', sellerAddr2: 'b', buyerName: 'Firma PL', buyerCountry: 'PL', buyerVatId: 'PL5260250995', number: 'FV/1', date: '2026-12-07', currency: 'PLN', lines: pl.items.map(i => ({ desc: i.name, qty: i.qty, unitNet: i.unitExcl, rate: i.vatRate })) });
  assert.match(xml, /<P_12>23<\/P_12>/, 'the FA(3) row carries the percentage');
  assert.match(xml, /<P_13_1>100.00<\/P_13_1>/);
  assert.match(xml, /<P_14_1>23.00<\/P_14_1>/, 'VAT is computed in percent space, 23.00 not 0.23');
});

// The export's vat_rate column is built from the stored line rate, so it moved with the store: an order
// path invoice used to write 21 there and now writes 0.21, the same as the VIDR path always did. This
// pins it from the order path so nobody moves that column silently in either direction.
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])), n = buf.readUInt16LE(end + 10); let p = buf.readUInt32LE(end + 16); const out = {};
  for (let i = 0; i < n; i++) { const csz = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42), name = buf.subarray(p + 46, p + 46 + nl).toString(); const lnl = buf.readUInt16LE(off + 26); out[name] = inflateRawSync(buf.subarray(off + 30 + lnl, off + 30 + lnl + csz)); p += 46 + nl; }
  return out;
}

test('P6: the export vat_rate column carries the stored fraction, pinned from the order path', async () => {
  const F = await import('../src/features.js');
  const d = db(), ship = parseOrderReport(manualRows()).shipments[0];
  const inv = buildInvoice(d, seller, ship, { date: DATE, number: 'A/9' });
  d.prepare('INSERT INTO invoices (seller_id,number,shipment_key,kind,issued_at,total,vat,json,upload_status) VALUES (?,?,?,?,?,?,?,?,?)').run(seller.id, 'A/9', 'K', 'invoice', '2026-12-07', inv.totals.incl, inv.totals.vat, JSON.stringify(inv), 'none');
  const x = await F.buildExport(d, seller, '2026-12-01', '2026-12-31');
  const tot = unzip(x.zip)['totals-by-country-and-rate.csv'].toString();
  assert.match(tot, /"ES","EUR","0.21"/, `vat_rate column reads the stored fraction: ${tot}`);
  assert.doesNotMatch(tot, /"ES","EUR","21"/);
});
