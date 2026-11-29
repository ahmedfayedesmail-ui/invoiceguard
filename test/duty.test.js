import test from 'node:test'; import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { documentDuty, buyerStatus, resolveGoverningLaw, seriesFor, numberingFindings, orderFromShipment } from '../src/duty.js';
import { missingFields, contentDefects, PACKS } from '../src/rules.js';
import { buildInvoice, buildRectificativa } from '../src/invoice.js';
import { processReport } from '../src/pipeline.js';
import { renderPdf } from '../src/pdf.js';

const seller = { id: 'sel1', name: 'Tienda Demo S.L.', nif: 'B11111111', address: 'Calle Falsa 1, 28001 Madrid, ES', country: 'ES' };
const api = () => ({ uploadInvoice: async () => 'f1', feedStatus: async () => ({ status: 'DONE' }) });
const vies = async (v) => ({ status: 'valid', vat: v });

/** One shipment row shaped like the parsed VIDR. */
function ship(o = {}) {
  return {
    key: 'SHIPMENT:S1', orderId: 'O1', shippingId: 'S1', transactionId: 'S1', transactionType: 'SHIPMENT',
    marketplace: 'A1RKKUPIHCS9HS', orderDate: '2026-11-24T08:00:00Z', shipmentDate: '2026-11-24T08:00:00Z', currency: 'EUR',
    isBusiness: true, isAmazonInvoiced: false, invoiceStatus: '', sellerVat: 'ESB11111119', buyerVat: null, buyerCompany: 'Mediterránea Logística S.L.',
    poNumber: null, billing: { name: 'Mediterránea Logística S.L.', lines: ['Calle Mayor 12'], city: 'Valencia', postal: '46001', country: 'ES' },
    shipCountry: 'ES', shipFromCountry: 'ES', isCorrection: false, isCorrectionReversal: false, isCorrectedTx: false, unknownTxFormat: false,
    citation: null, items: [{ sku: 'SKU-A', name: 'Cable HDMI 2.1 2m', qty: 1, unitExcl: 100, vatRate: 0.21, exclTotal: 100, vatTotal: 21, extras: [] }],
    incl: 121, vat: 21, excl: 100, ...o,
  };
}
const es = (o = {}) => documentDuty({ buyerIsBusiness: false, amountIncl: 120, shipFromCountry: 'ES', shipToCountry: 'ES', sellerCountry: 'ES', ...o });

// ---------------------------------------------------------------- 2. buyer status

test('duty: buyer status comes from is-business-order and nothing else', () => {
  assert.equal(buyerStatus({ buyerIsBusiness: true }), 'business');
  assert.equal(buyerStatus({ buyerIsBusiness: false }), 'consumer');
  assert.equal(buyerStatus({}), 'unknown');
  assert.equal(orderFromShipment({ isBusiness: true }, seller).buyerIsBusiness, true);
  const b = es({ buyerIsBusiness: true });
  const c = es({ buyerIsBusiness: false });
  assert.equal(b.documentType, 'full'); assert.equal(b.buyerStatus, 'business');
  assert.equal(c.documentType, 'simplified'); assert.equal(c.buyerStatus, 'consumer');
  // An empty column is not a guess: it is a cannot-decide.
  const u = es({ buyerIsBusiness: undefined });
  assert.equal(u.decided, false); assert.match(u.cannotDecide.question, /business or a final consumer/);
});

// ---------------------------------------------------------------- 3. the VAT-included band

test('duty: the band is the VAT-included amount, never the net', () => {
  // 420 incl / 347.11 net: on the net this would look like the 400 EUR case, on the VAT-included total it is not.
  const s = ship({ isBusiness: false, buyerVat: null, incl: 420, vat: 72.89, excl: 347.11 });
  const d = documentDuty(orderFromShipment(s, seller));
  assert.equal(d.amountIncl, 420);
  assert.notEqual(d.caseId, 'ESD-01', 'the 400 EUR ceiling is on the VAT-included amount');
  assert.equal(d.caseId, 'ESD-05', 'above 400 the retail test has to be answered before the type is known');
  assert.equal(es({ amountIncl: 400 }).caseId, 'ESD-01');
  assert.equal(es({ amountIncl: 400.01, goodsMainlyForBusinessUse: false }).caseId, 'ESD-02');
  assert.equal(es({ amountIncl: 3000, goodsMainlyForBusinessUse: false }).caseId, 'ESD-02');
  assert.equal(es({ amountIncl: 3000.01 }).caseId, 'ESD-03');
});

// ---------------------------------------------------------------- 4. the transaction gate

test('duty: the four barred categories force a full invoice whatever the amount', () => {
  const intra = es({ amountIncl: 100, shipFromCountry: 'ES', shipToCountry: 'DE' });
  assert.equal(intra.documentType, 'full'); assert.equal(intra.caseId, 'ESD-06'); assert.equal(intra.bars.find(b => b.id === 'intra-eu-goods').status, 'applies');
  const a68 = es({ amountIncl: 100, art68TresA: true });
  assert.equal(a68.documentType, 'full'); assert.equal(a68.caseId, 'ESD-07');
  const b2 = es({ amountIncl: 100, art2_3_b_b: true });
  assert.equal(b2.documentType, 'full'); assert.equal(b2.caseId, 'ESD-07');
  // art. 4.4.c needs a supplier NOT established in Spain, so it is decided only when the issuer is elsewhere.
  const rc = es({ amountIncl: 100, reverseCharge: true, sellerCountry: 'FR', governingLaw: 'ES', buyerIsBusiness: true });
  assert.equal(rc.bars.find(b => b.id === 'reverse-charge-by-buyer').status, 'applies');
  assert.deepEqual(rc.allowed, ['full'], 'a barred operation cannot use the simplified form even at 100 EUR');
  const rcEs = es({ amountIncl: 100, reverseCharge: true, buyerIsBusiness: true });
  assert.equal(rcEs.bars.find(b => b.id === 'reverse-charge-by-buyer').status, 'not_applicable', 'a Spanish-established issuer cannot be in art. 4.4.c');
  const rcConsumer = es({ amountIncl: 100, reverseCharge: true });
  assert.equal(rcConsumer.bars.find(b => b.id === 'reverse-charge-by-buyer').status, 'not_applicable', 'a final consumer is not the taxable person');
  // A business buyer is never barred from a full invoice, and above 400 the simplified route is closed anyway.
  const biz = es({ buyerIsBusiness: true, amountIncl: 100, shipFromCountry: 'ES', shipToCountry: 'DE' });
  assert.equal(biz.decided, true); assert.equal(biz.documentType, 'full'); assert.deepEqual(biz.allowed, ['full']);
});

// ---------------------------------------------------------------- 5. cannot decide

test('duty: where the law cannot be decided the engine says so and reports no defect', () => {
  const d = es({ amountIncl: 800 });
  assert.equal(d.decided, false);
  assert.match(d.cannotDecide.question, /mainly for business or professional use/);
  assert.match(d.reason, /^Cannot decide /);
  assert.deepEqual(d.allowed, []);
  // The engine still knows the duty exists and cites the case it could not finish.
  assert.equal(d.required, true); assert.equal(d.caseId, 'ESD-05');
  // And a compliant simplified invoice is never reported defective just because the order was undecidable.
  const doc = { type: 'invoice', documentType: 'simplified', number: 'S-2026-000001', issueDate: '2026-11-25', seller: { name: 'S', nif: 'B1' }, lines: [{ description: 'd', qty: 1, rate: 0.21, excl: 100, vat: 21 }], totals: { excl: 100, vat: 21, incl: 121 } };
  assert.deepEqual(missingFields(doc, 'ES'), []);
  // An unknown dispatch country leaves the intra-EU bar open, which is also a cannot-decide, not a defect.
  const u = es({ amountIncl: 100, shipFromCountry: undefined, shipToCountry: 'DE' });
  assert.equal(u.decided, false);
  assert.match(u.cannotDecide.question, /dispatched from/);
});

// ---------------------------------------------------------------- 7. per-type content

test('content: the reduced set is applied to a simplified invoice and the full set to a full one', () => {
  const base = { type: 'invoice', issueDate: '2026-11-25', seller: { name: 'Tienda S.L.', nif: 'B1' }, lines: [{ description: 'd', qty: 1, rate: 0.21, excl: 100, vat: 21 }], totals: { excl: 100, vat: 21, incl: 121 } };
  const simplified = { ...base, documentType: 'simplified', number: 'S-2026-000001' };
  const full = { ...base, documentType: 'full', number: 'A-2026-000001', seller: { name: 'Tienda S.L.', nif: 'B1', address: 'Calle 1' }, buyer: { name: 'Buyer SA', address: ['Calle 2'] }, lines: [{ description: 'd', qty: 1, unitExcl: 100, rate: 0.21, excl: 100, vat: 21 }] };

  // A compliant simplified invoice: no buyer name, no buyer tax id, no addresses, no unit price per line.
  assert.deepEqual(contentDefects(simplified, 'ES').defects, []);
  assert.equal(contentDefects(simplified, 'ES').rule, 'ES-INV-CONTENT-SIMPLIFIED');
  // The same document measured against the full-invoice set is exactly the false defect this split removes.
  assert.ok(missingFields({ ...simplified, documentType: 'full' }, 'ES').some(f => /buyer\./.test(f)));
  // The reduced set is not vacuous: the issuer's tax id and the rate are still required.
  assert.deepEqual(missingFields({ ...simplified, seller: { name: 'Tienda S.L.' } }, 'ES'), ['seller.nif']);
  assert.ok(missingFields({ ...simplified, lines: [{ description: 'd', qty: 1, excl: 100, vat: 21 }] }, 'ES').some(f => /lines\[0\]\.rate/.test(f)));
  // The full set still catches what a full invoice must show.
  assert.deepEqual(missingFields(full, 'ES'), []);
  assert.ok(missingFields({ ...full, buyer: { name: 'Buyer SA' } }, 'ES').includes('buyer.address'));
  // A pack with no rule for the type reports no defect and says it could not check.
  const nc = contentDefects({ ...simplified }, 'FR');
  assert.deepEqual(nc.defects, []); assert.match(nc.cannotDecide[0], /no simplified invoice-content rule/);
});

test('content: a compliant simplified invoice and a compliant full invoice each produce zero defects', () => {
  const db = openDb();
  const simplified = buildInvoice(db, seller, ship({ isBusiness: false, buyerVat: null, incl: 121, vat: 21, excl: 100 }), { date: new Date('2026-11-25T10:00:00Z'), number: 'S-2026-000001', duty: es({ amountIncl: 121 }) });
  assert.equal(simplified.documentType, 'simplified'); assert.equal(simplified.series, 'S');
  assert.deepEqual(missingFields(simplified, 'ES'), []);
  const full = buildInvoice(db, seller, ship({ buyerVat: 'ESB12345674' }), { date: new Date('2026-11-25T10:00:00Z'), number: 'A-2026-000001', duty: es({ buyerIsBusiness: true, amountIncl: 121 }) });
  assert.equal(full.documentType, 'full'); assert.equal(full.series, 'A');
  assert.deepEqual(missingFields(full, 'ES'), []);
  // The types really do render differently, and both render.
  return Promise.all([renderPdf(simplified), renderPdf(full)]).then(([a, b]) => { assert.equal(a.subarray(0, 4).toString(), '%PDF'); assert.equal(b.subarray(0, 4).toString(), '%PDF'); });
});

// ---------------------------------------------------------------- 6. series by type

test('series: separate series per document type, rectificativas in their own series, gapless inside each', () => {
  assert.equal(seriesFor('ES', 'full'), 'A');
  assert.equal(seriesFor('ES', 'simplified'), 'S');
  assert.equal(seriesFor('ES', 'simplified', 'rectificativa'), 'R');
  assert.equal(seriesFor('ES', 'full', 'rectificativa'), 'R');
  const db = openDb();
  const s1 = buildInvoice(db, seller, ship(), { date: new Date('2026-11-25T10:00:00Z'), duty: es({ buyerIsBusiness: true }) });
  const s2 = buildInvoice(db, seller, ship({ key: 'SHIPMENT:S2', shippingId: 'S2' }), { date: new Date('2026-11-25T10:00:00Z'), duty: es({ amountIncl: 121 }) });
  assert.equal(s1.number, 'A-2026-000001'); assert.equal(s2.number, 'S-2026-000001', 'the simplified series counts on its own');
  const docs = [s1, s2, { ...s1, number: 'A-2026-000002', kind: 'rectificativa', type: 'rectificativa', series: 'R', documentType: 'full' }];
  assert.deepEqual(numberingFindings(docs, { law: 'ES' }).findings, []);
  // A simplified document in the invoice series is a real defect: art. 7.1.a.
  const wrong = numberingFindings([s1, { ...s2, number: 'A-2026-000002', series: 'A' }], { law: 'ES' }).findings;
  assert.ok(wrong.some(f => f.id === 'series_for_type' && f.level === 'defect'));
  assert.ok(wrong.some(f => f.id === 'series_shared_by_type' && f.level === 'defect'));
  // A rectificativa of a simplified invoice (its JSON carries type, not kind) is in series R, not S.
  const rectOfSimplified = buildRectificativa(db, seller, s2, { mode: 'substitution', reason: 'Billing name corrected', date: new Date('2026-11-26T10:00:00Z') });
  assert.equal(rectOfSimplified.documentType, 'simplified'); assert.equal(rectOfSimplified.series, 'R');
  assert.deepEqual(numberingFindings([s1, s2, rectOfSimplified], { law: 'ES' }).findings, [], 'a rectificativa of a simplified invoice belongs in R, never in S');
  // A burned number is a review item, never a defect on a document.
  const gap = numberingFindings([s1, { ...s1, number: 'A-2026-000003' }], { law: 'ES' }).findings;
  assert.ok(gap.some(f => f.id === 'series_gap' && f.level === 'review'));
  assert.ok(!gap.some(f => f.level === 'defect'));
  // The same number twice is a defect: a number is assigned once.
  assert.ok(numberingFindings([s1, { ...s1 }], { law: 'ES' }).findings.some(f => f.id === 'number_duplicate'));
});

// ---------------------------------------------------------------- 1. carried through the pipeline

test('pipeline: the document type and the governing law are carried on the record', async () => {
  const db = openDb();
  const out = await processReport(db, seller, '', { api: api(), validate: vies, shipments: [ship({ buyerVat: 'ESB12345674' })], now: new Date('2026-11-25T10:00:00Z') });
  assert.equal(out.uploaded, 1, JSON.stringify(out.held));
  const row = db.prepare('SELECT number, document_type, governing_law, json FROM invoices').get();
  assert.equal(row.document_type, 'full'); assert.equal(row.governing_law, 'ES'); assert.match(row.number, /^A-2026-/);
  const doc = JSON.parse(row.json);
  assert.equal(doc.documentType, 'full'); assert.equal(doc.governingLaw, 'ES'); assert.equal(doc.series, 'A'); assert.equal(doc.numberShown, true);
  // The duty decision that produced it is recorded with its case and article.
  const st = db.prepare('SELECT state, document_type, law, case_id, basis FROM duty_states').get();
  assert.equal(st.state, 'invoice_required'); assert.equal(st.document_type, 'full'); assert.equal(st.law, 'ES');
  assert.equal(st.case_id, 'ESD-04'); assert.match(st.basis, /art\. 6/);
});

// ---------------------------------------------------------------- 8. the B2C state

test('B2C state: recorded from the order and the rule pack, never from the IDR', async () => {
  const db = openDb();
  const consumer = ship({ key: 'SHIPMENT:C1', shippingId: 'C1', orderId: 'OC1', isBusiness: false, buyerVat: null, buyerCompany: null, billing: { name: 'Ana Ruiz', lines: ['Calle 3'], city: 'Sevilla', postal: '41001', country: 'ES' }, incl: 121, vat: 21, excl: 100 });
  const out = await processReport(db, seller, '', { api: api(), validate: vies, shipments: [consumer], now: new Date('2026-11-25T10:00:00Z') });
  assert.equal(out.uploaded, 0); assert.equal(db.prepare('SELECT COUNT(*) n FROM invoices').get().n, 0, 'no B2C document is issued');
  const st = db.prepare("SELECT * FROM duty_states WHERE key='SHIPMENT:C1'").get();
  assert.equal(st.state, 'invoice_required'); assert.equal(st.document_type, 'simplified'); assert.equal(st.buyer_status, 'consumer');
  assert.equal(st.case_id, 'ESD-01');
  // Amazon's verdict on the same order (an IDR state) does not move the duty state.
  const verdict = { ...consumer, invoiceStatus: 'InvoiceUploaded' };
  await processReport(db, seller, '', { api: api(), validate: vies, shipments: [verdict], now: new Date('2026-11-26T10:00:00Z') });
  const after = db.prepare("SELECT * FROM duty_states WHERE key='SHIPMENT:C1'").get();
  assert.equal(after.state, st.state); assert.equal(after.document_type, st.document_type); assert.equal(after.case_id, st.case_id);
  // An undecidable band is recorded as cannot-decide, with the question kept for the seller.
  const db2 = openDb();
  await processReport(db2, seller, '', { api: api(), validate: vies, shipments: [{ ...consumer, key: 'SHIPMENT:C2', shippingId: 'C2', incl: 800, vat: 138.84, excl: 661.16 }], now: new Date('2026-11-25T10:00:00Z') });
  const c2 = db2.prepare("SELECT * FROM duty_states WHERE key='SHIPMENT:C2'").get();
  assert.equal(c2.state, 'cannot_decide'); assert.match(c2.question, /mainly for business or professional use/);
});

// ---------------------------------------------------------------- rectificativas

test('rectificativa: inherits the document type, stays in the rectificativa series, and must reference the original', () => {
  const db = openDb();
  const original = buildInvoice(db, seller, ship({ isBusiness: false, buyerVat: null }), { date: new Date('2026-11-25T10:00:00Z'), duty: es({ amountIncl: 121 }) });
  assert.equal(original.documentType, 'simplified');
  const rect = buildRectificativa(db, seller, original, { mode: 'substitution', reason: 'Billing name corrected', date: new Date('2026-11-26T10:00:00Z') });
  assert.equal(rect.documentType, 'simplified'); assert.equal(rect.series, 'R'); assert.match(rect.number, /^R-2026-/);
  assert.equal(rect.governingLaw, 'ES');
  assert.deepEqual(missingFields(rect, 'ES'), []);
  const noRef = { ...rect, rectifies: { ...rect.rectifies } }; delete noRef.rectifies.number;
  assert.ok(missingFields(noRef, 'ES').some(f => /rectifies\.number/.test(f)));
});

// ---------------------------------------------------------------- provenance

test('every duty case carries the article it implements', () => {
  for (const law of ['ES', 'DE']) {
    const rule = PACKS[law].rules.find(r => r.topic === 'document-type');
    assert.ok(rule, law); assert.ok(rule.source.url.startsWith('https://'), law);
    for (const [id, c] of Object.entries(rule.machine.cases)) assert.match(c.basis, /art|para/, `${law} ${id}`);
  }
  const d = es({ amountIncl: 121 });
  assert.equal(d.rule, 'ES-INV-DOC-TYPE'); assert.match(d.basis, /art\. 4\.1\.a/);
  assert.equal(resolveGoverningLaw({ sellerCountry: 'ES', marketplace: 'DE' }).law, 'ES', 'the marketplace never selects the law');
});

// ---------------------------------------------------------------- readable over the API

test('the recorded duty is readable over the API, including the B2C state', async () => {
  const { createApp } = await import('../src/app.js');
  const { server, db } = createApp({ validate: vies, secret: 'test' });
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`; let sid = '';
  const call = async (path, body) => {
    const r = await fetch(base + '/api/' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie: sid }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) sid = c.split(';')[0];
    return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null };
  };
  await call('signup', { email: 'a@b.es', password: 'Long-Enough-Pw-42!' });
  await call('seller', { name: 'Tienda Demo S.L.', nif: 'b11111111', address: 'Calle Falsa 1', marketplaces: ['ES', 'DE'] });
  await call('amazon/connect', { demo: true });
  await call('sync', {});
  const r = await call('duty');
  assert.equal(r.status, 200);
  assert.ok(r.body.states.length >= 1, 'the demo report records a duty for every order');
  const consumer = r.body.states.find(x => x.buyer_status === 'consumer');
  assert.ok(consumer, 'the B2C order in the demo report has a state of its own');
  assert.equal(consumer.state, 'invoice_required'); assert.equal(consumer.document_type, 'simplified'); assert.equal(consumer.law, 'ES');
  assert.ok(r.body.states.some(x => x.document_type === 'full' && x.buyer_status === 'business'));
  assert.match(r.body.source, /never from the Amazon Invoice Defect Rate/);
  server.closeAllConnections(); server.close();
});
