import test from 'node:test'; import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { documentDuty, resolveGoverningLaw, seriesFor, numberingFindings, numberRequired, orderFromShipment } from '../src/duty.js';
import { missingFields, contentDefects } from '../src/rules.js';
import { buildInvoice } from '../src/invoice.js';
import { processReport } from '../src/pipeline.js';

const deSeller = { id: 'sel-de', name: 'Muster Handel GmbH', nif: 'DE811128135', address: 'Hauptstr. 5, 10178 Berlin, DE', country: 'DE' };
const api = () => ({ uploadInvoice: async () => 'f1', feedStatus: async () => ({ status: 'DONE' }) });
const vies = async (v) => ({ status: 'valid', vat: v });
const de = (o = {}) => documentDuty({ buyerIsBusiness: true, amountIncl: 120, shipFromCountry: 'DE', shipToCountry: 'DE', sellerCountry: 'DE', ...o });
function ship(o = {}) {
  return {
    key: 'SHIPMENT:S1', orderId: 'O1', shippingId: 'S1', transactionId: 'S1', transactionType: 'SHIPMENT',
    marketplace: 'A1PA6795UKMFR9', orderDate: '2026-11-24T08:00:00Z', shipmentDate: '2026-11-24T08:00:00Z', currency: 'EUR',
    isBusiness: true, isAmazonInvoiced: false, invoiceStatus: '', sellerVat: 'DE811128135', buyerVat: 'DE123456789', buyerCompany: 'Beispiel GmbH',
    poNumber: null, billing: { name: 'Beispiel GmbH', lines: ['Ringstr. 2'], city: 'Berlin', postal: '10179', country: 'DE' },
    shipCountry: 'DE', shipFromCountry: 'DE', isCorrection: false, isCorrectionReversal: false, isCorrectedTx: false, unknownTxFormat: false,
    citation: null, items: [{ sku: 'SKU-A', name: 'Bürostuhl', qty: 1, unitExcl: 100, vatRate: 0.19, exclTotal: 100, vatTotal: 19, extras: [] }],
    incl: 119, vat: 19, excl: 100, ...o,
  };
}

// ---------------------------------------------------------------- the duty switches off

test('DE duty: the obligation hangs on the recipient, and a consumer sale carries none', () => {
  const biz = de();
  assert.equal(biz.required, true); assert.equal(biz.caseId, 'DED-01'); assert.match(biz.basis, /14\(2\) s\.2 no\.1/);
  const legal = de({ buyerIsBusiness: false, buyerIsLegalPerson: true });
  assert.equal(legal.required, true); assert.equal(legal.caseId, 'DED-02');
  const consumer = de({ buyerIsBusiness: false });
  assert.equal(consumer.required, false); assert.equal(consumer.caseId, 'DED-03');
  assert.match(consumer.reason, /no invoice duty/);
  // The Spanish model does not transfer: the same consumer order under Spanish law requires a document.
  const esConsumer = documentDuty({ buyerIsBusiness: false, amountIncl: 120, shipFromCountry: 'ES', shipToCountry: 'ES', sellerCountry: 'ES' });
  assert.equal(esConsumer.required, true); assert.equal(esConsumer.documentType, 'simplified');
});

// ---------------------------------------------------------------- the third document type

test('DE content: the Kleinbetragsrechnung is a type with its own field set, not a smaller full invoice', () => {
  const db = openDb();
  const duty = de({ documentType: 'kleinbetrag' });
  assert.equal(duty.documentType, 'kleinbetrag'); assert.equal(duty.caseId, 'DED-01');
  assert.equal(numberRequired('DE', 'kleinbetrag'), false, 'a Kleinbetragsrechnung needs no number');
  assert.equal(numberRequired('DE', 'full'), true);
  const doc = buildInvoice(db, deSeller, ship({ buyerVat: 'DE123456789' }), { date: new Date('2026-11-25T10:00:00Z'), duty });
  assert.equal(doc.documentType, 'kleinbetrag'); assert.equal(doc.numberShown, false); assert.equal(doc.governingLaw, 'DE');
  assert.match(doc.number, /^K-2026-/);
  const cd = contentDefects(doc, 'DE');
  assert.equal(cd.rule, 'DE-INV-CONTENT-KLEINBETRAG');
  assert.deepEqual(cd.defects, [], 'a compliant small invoice reports nothing');
  // It really is a different set. The document reduced to what para. 33 requires (no number, no buyer,
  // no seller tax id, no time of supply, one total) is compliant as a small invoice...
  const reduced = { ...doc, number: null, numberShown: false, operationDate: null, buyer: undefined, seller: { name: doc.seller.name, address: doc.seller.address }, totals: { incl: doc.totals.incl } };
  assert.deepEqual(contentDefects(reduced, 'DE').defects, []);
  // ...and is exactly what the full-invoice set must reject.
  const asFull = missingFields({ ...reduced, documentType: 'full' }, 'DE');
  for (const f of ['number', 'buyer.name', 'buyer.address', 'seller.nif', 'operationDate']) assert.ok(asFull.includes(f), `${f} missing from ${asFull.join()}`);
  // And the reduced set is not vacuous: the supplier's full name and address and the rate are required.
  assert.ok(missingFields({ ...doc, seller: { name: 'Muster Handel GmbH' } }, 'DE').includes('seller.address'));
  assert.ok(missingFields({ ...doc, lines: [{ description: 'Bürostuhl', qty: 1, excl: 100, vat: 19 }], vatNote: null }, 'DE').some(f => /rate or vatNote/.test(f)));
});

// ---------------------------------------------------------------- 250 EUR and the 3c/6a/13b gate

test('DE duty: 250 EUR on the invoice total, and the small form is unavailable under paras. 3c, 6a and 13b', () => {
  assert.equal(de({ amountIncl: 250 }).allowed.includes('kleinbetrag'), true);
  assert.equal(de({ amountIncl: 250.01 }).allowed.includes('kleinbetrag'), false);
  assert.equal(de({ amountIncl: 250.01 }).documentType, 'full', 'above the ceiling the full invoice is still the document');
  // A pan-EU shipment into Germany is a 3c supply: the small form is unavailable at any amount.
  const threeC = de({ amountIncl: 120, shipFromCountry: 'PL', shipToCountry: 'DE' });
  assert.equal(threeC.allowed.includes('kleinbetrag'), false);
  assert.match(threeC.reason, /3c/);
  // Dispatched and delivered in Germany it is not a 3c supply, so the form is available.
  assert.equal(de({ amountIncl: 120, shipFromCountry: 'DE', shipToCountry: 'DE' }).allowed.includes('kleinbetrag'), true);
  // An export to a third country is a 6a supply, and a reverse-charge supply is 13b.
  assert.equal(de({ amountIncl: 120, shipToCountry: 'US' }).allowed.includes('kleinbetrag'), false);
  assert.equal(de({ amountIncl: 120, reverseCharge: true }).allowed.includes('kleinbetrag'), false);
  // Asked for the small form where it is barred, the engine refuses to issue something else on its own.
  const wanted = de({ amountIncl: 120, shipFromCountry: 'PL', shipToCountry: 'DE', documentType: 'kleinbetrag' });
  assert.equal(wanted.decided, false); assert.equal(wanted.caseId, 'DED-06');
  assert.match(wanted.cannotDecide.why, /different document from the one asked for/);
  // And where the gate cannot be decided at all, the small form is held rather than guessed.
  const unknown = de({ amountIncl: 120, shipFromCountry: undefined, shipToCountry: 'DE', documentType: 'kleinbetrag' });
  assert.equal(unknown.decided, false);
});

// ---------------------------------------------------------------- numbering

test('DE numbering: one or more series, no separate-series duty, and no number on a small invoice', () => {
  const a = { number: 'A-2026-000001', documentType: 'full', series: 'A', issueDate: '2026-01-05' };
  const b = { number: 'B-2026-000001', documentType: 'full', series: 'B', issueDate: '2026-02-05' };
  const k = { number: 'K-2026-000001', documentType: 'kleinbetrag', series: 'K', issueDate: '2026-03-05' };
  assert.deepEqual(numberingFindings([a, b], { law: 'DE' }).findings, [], 'several series are expressly permitted');
  assert.deepEqual(numberingFindings([a, k], { law: 'DE' }).findings, [], 'a small invoice is left out of every numbering test');
  assert.deepEqual(numberingFindings([a, { ...k, number: null }], { law: 'DE' }).findings, [], 'and it needs no number at all');
  assert.ok(numberingFindings([a, { ...a, number: 'A-2026-000001' }], { law: 'DE' }).findings.some(f => f.id === 'number_duplicate'));
  // No German counterpart to the Spanish separate-series rule: sharing a series across types is not a defect.
  assert.deepEqual(numberingFindings([a, { ...k, series: 'A', number: 'A-2026-000002' }], { law: 'DE' }).findings, []);
  assert.equal(seriesFor('DE', 'kleinbetrag'), 'K');
  assert.equal(seriesFor('DE', 'full'), 'A');
});

// ---------------------------------------------------------------- governing law

test('governing law: a per-document fact, never the marketplace', () => {
  const onGermanStore = orderFromShipment(ship({ marketplace: 'A1PA6795UKMFR9' }), { country: 'ES' });
  assert.equal(resolveGoverningLaw(onGermanStore).law, 'ES', 'an order placed on a German store does not make German rules apply');
  assert.equal(documentDuty(onGermanStore).law, 'ES');
  assert.equal(documentDuty(onGermanStore).rule, 'ES-INV-DOC-TYPE');
  // An explicit field on the document wins, and says so.
  const explicit = resolveGoverningLaw({ sellerCountry: 'ES', governingLaw: 'DE' });
  assert.equal(explicit.law, 'DE'); assert.equal(explicit.source, 'document');
  // para. 14(7) s.1 and s.3 keep a reverse-charge or OSS supply on the seller's own Member State.
  const rc = resolveGoverningLaw({ sellerCountry: 'PL', governingLaw: null, reverseCharge: true });
  assert.equal(rc.law, 'PL'); assert.match(rc.basis, /14\(7\)/);
  // No establishment country at all is a cannot-decide, not a default.
  const none = documentDuty({ buyerIsBusiness: true, amountIncl: 100 });
  assert.equal(none.law, null); assert.equal(none.mapped, false);
});

// ---------------------------------------------------------------- the German pipeline

test('DE pipeline: issues a full invoice under German law, and records no-duty for a consumer sale', async () => {
  const db = openDb();
  const out = await processReport(db, deSeller, '', { api: api(), validate: vies, shipments: [ship({ buyerVat: 'DE123456789' })], now: new Date('2026-11-25T10:00:00Z') });
  assert.equal(out.uploaded, 1, JSON.stringify(out.held));
  const row = db.prepare('SELECT number, document_type, governing_law FROM invoices').get();
  assert.equal(row.document_type, 'full'); assert.equal(row.governing_law, 'DE'); assert.match(row.number, /^A-2026-/);
  const consumer = ship({ key: 'SHIPMENT:C1', shippingId: 'C1', orderId: 'OC1', isBusiness: false, buyerVat: null, billing: { name: 'Anna Schmidt', lines: ['Ringstr. 2'], city: 'Berlin', postal: '10179', country: 'DE' }, incl: 119, vat: 19, excl: 100 });
  await processReport(db, deSeller, '', { api: api(), validate: vies, shipments: [consumer], now: new Date('2026-11-25T10:00:00Z') });
  const st = db.prepare("SELECT * FROM duty_states WHERE key='SHIPMENT:C1'").get();
  assert.equal(st.state, 'no_duty'); assert.equal(st.law, 'DE'); assert.equal(st.case_id, 'DED-03');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM invoices WHERE shipment_key='SHIPMENT:C1'").get().n, 0, 'no document is issued where none is due');
});
