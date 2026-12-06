// Spain, read honestly: a FacturaE file is imported, checked for its structure and for its own arithmetic, and tracked. Nothing here
// signs, certifies or sends an invoice anywhere, and every surface that shows this says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importInvoice, NOT_COMPLIANCE } from '../../src/einvoice/index.js';
import { marketFor, EXTENSION_POINT } from '../../src/einvoice/registry.js';
import { append, stateOf, historyOf } from '../../src/einvoice/ledger.js';

const BY = { accountId: 'uk-owner', displayName: 'owner' };
const AT = '2026-12-05T10:00:00.000Z';

/** A synthetic Spanish invoice: one line, two units at 50.00, 21% VAT, 121.00 in all. Every number below is checked against the others. */
const facturae = (over = {}) => {
  const o = {
    version: '3.2.2', seller: 'B12345678', buyer: '12345678Z', currency: 'EUR', number: 'A-2026-0001', issued: '2026-11-30',
    qty: '2.00', unit: '50.00', cost: '100.00', gross: '100.00',
    totalGross: '100.00', beforeTaxes: '100.00', taxOutputs: '21.00', withheld: '0.00', total: '121.00', outstanding: '121.00', executable: '121.00',
    taxBase: '100.00', taxAmount: '21.00', ...over,
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<fe:Facturae xmlns:fe="http://www.facturae.gob.es/formato/Versiones/Facturaev3_2_2.xml">
  <FileHeader>
    <SchemaVersion>${o.version}</SchemaVersion>
    <Modality>I</Modality>
    <InvoiceIssuerType>EM</InvoiceIssuerType>
    <Batch>
      <BatchIdentifier>${o.seller}</BatchIdentifier>
      <InvoicesCount>1</InvoicesCount>
      <InvoiceTotals>
        <TotalGrossAmount>${o.totalGross}</TotalGrossAmount>
        <TotalGeneralDiscounts>0.00</TotalGeneralDiscounts>
        <TotalGeneralSurcharges>0.00</TotalGeneralSurcharges>
        <TotalGrossAmountBeforeTaxes>${o.beforeTaxes}</TotalGrossAmountBeforeTaxes>
        <TotalTaxOutputs>${o.taxOutputs}</TotalTaxOutputs>
        <TotalTaxesWithheld>${o.withheld}</TotalTaxesWithheld>
        <InvoiceTotal>${o.total}</InvoiceTotal>
        <TotalOutstandingAmount>${o.outstanding}</TotalOutstandingAmount>
        <TotalExecutableAmount>${o.executable}</TotalExecutableAmount>
      </InvoiceTotals>
    </Batch>
  </FileHeader>
  <Parties>
    <SellerParty><TaxIdentification><PersonTypeCode>J</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>${o.seller}</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>Haddad Trading SL</CorporateName></LegalEntity></SellerParty>
    <BuyerParty><TaxIdentification><PersonTypeCode>J</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>${o.buyer}</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>Alpha SL</CorporateName></LegalEntity></BuyerParty>
  </Parties>
  <Invoices>
    <Invoice>
      <InvoiceHeader><InvoiceNumber>${o.number}</InvoiceNumber><InvoiceSeriesCode>A</InvoiceSeriesCode><InvoiceDocumentType>FC</InvoiceDocumentType><InvoiceClass>OO</InvoiceClass></InvoiceHeader>
      <InvoiceIssueData><IssueDate>${o.issued}</IssueDate><InvoiceCurrencyCode>${o.currency}</InvoiceCurrencyCode><TaxCurrencyCode>EUR</TaxCurrencyCode><LanguageName>es</LanguageName></InvoiceIssueData>
      <TaxesOutputs><Tax><TaxTypeCode>01</TaxTypeCode><TaxRate>21.00</TaxRate><TaxableBase><TotalAmount>${o.taxBase}</TotalAmount></TaxableBase><TaxAmount><TotalAmount>${o.taxAmount}</TotalAmount></TaxAmount></Tax></TaxesOutputs>
      <InvoiceTotals>
        <TotalGrossAmount>${o.totalGross}</TotalGrossAmount>
        <TotalGeneralDiscounts>0.00</TotalGeneralDiscounts>
        <TotalGeneralSurcharges>0.00</TotalGeneralSurcharges>
        <TotalGrossAmountBeforeTaxes>${o.beforeTaxes}</TotalGrossAmountBeforeTaxes>
        <TotalTaxOutputs>${o.taxOutputs}</TotalTaxOutputs>
        <TotalTaxesWithheld>${o.withheld}</TotalTaxesWithheld>
        <InvoiceTotal>${o.total}</InvoiceTotal>
        <TotalOutstandingAmount>${o.outstanding}</TotalOutstandingAmount>
        <TotalExecutableAmount>${o.executable}</TotalExecutableAmount>
      </InvoiceTotals>
      <Items><InvoiceLine><ItemDescription>Synthetic service</ItemDescription><Quantity>${o.qty}</Quantity><UnitPriceWithoutTax>${o.unit}</UnitPriceWithoutTax><TotalCost>${o.cost}</TotalCost><GrossAmount>${o.gross}</GrossAmount></InvoiceLine></Items>
    </Invoice>
  </Invoices>
</fe:Facturae>`;
};

test('ES-1 a Spanish invoice is read into the model, and every sum it states is checked against its own parts', () => {
  const r = importInvoice({ bytesOrText: facturae(), market: 'ES' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.invoice.market, 'ES');
  assert.equal(r.invoice.format, 'FacturaE');
  assert.equal(r.invoice.version, '3.2.2');
  assert.equal(r.invoice.number, 'A-2026-0001');
  assert.equal(r.invoice.issued, '2026-11-30');
  assert.equal(r.invoice.currency, 'EUR');
  assert.equal(r.invoice.sellerTaxId, 'B12345678');
  assert.equal(r.invoice.buyerTaxId, '12345678Z');
  assert.deepEqual(r.invoice.totals, { gross: 10000, beforeTaxes: 10000, taxes: 2100, withheld: 0, total: 12100 });
  assert.equal(r.invoice.lines.length, 1);
  assert.deepEqual(r.invoice.taxes.map((t) => [t.type, t.rate, t.base, t.amount]), [['01', '21.00', 10000, 2100]]);
  assert.equal(r.invoice.checks.every((c) => c.ok), true, 'a check that passed is not reported as passing');
  assert.match(NOT_COMPLIANCE, /not a compliance claim/, 'the sentence this feature says about itself does not say it is not a compliance claim');
  assert.match(NOT_COMPLIANCE, /sent to any tax authority/, 'the sentence does not say nothing is sent to a tax authority');
});

test('ES-2 structure: the wrong root, a missing tax id, an unread version and a non-euro invoice are each refused, with a code', () => {
  const notFacturae = importInvoice({ bytesOrText: '<SettlementReport><x>1</x></SettlementReport>', market: 'ES' });
  assert.equal(notFacturae.ok, false); assert.equal(notFacturae.code, 'NOT_FACTURAE');
  const noSeller = importInvoice({ bytesOrText: facturae({ seller: '' }), market: 'ES' });
  assert.equal(noSeller.ok, false); assert.equal(noSeller.code, 'MISSING_TAX_ID');
  const noBuyer = importInvoice({ bytesOrText: facturae({ buyer: '' }), market: 'ES' });
  assert.equal(noBuyer.ok, false); assert.equal(noBuyer.code, 'MISSING_TAX_ID');
  assert.match(noBuyer.message, /addressed to/, 'the refusal for a missing buyer id does not say who the invoice is addressed to');
  const notSpanish = importInvoice({ bytesOrText: facturae({ seller: 'DE123456789' }), market: 'ES' });
  assert.equal(notSpanish.ok, false); assert.equal(notSpanish.code, 'TAX_ID_NOT_SPANISH');
  const oldVersion = importInvoice({ bytesOrText: facturae({ version: '3.1' }), market: 'ES' });
  assert.equal(oldVersion.ok, false); assert.equal(oldVersion.code, 'VERSION_UNSUPPORTED');
  assert.match(oldVersion.message, /3\.2\.2/, 'the refusal does not name the versions this tool reads');
  const dollars = importInvoice({ bytesOrText: facturae({ currency: 'USD' }), market: 'ES' });
  assert.equal(dollars.ok, false); assert.equal(dollars.code, 'CURRENCY_NOT_EUR');
});

test('ES-3 arithmetic: a stated total that its own parts do not add up to is refused, and the refusal names both numbers', () => {
  const r = importInvoice({ bytesOrText: facturae({ total: '120.00', outstanding: '120.00', executable: '120.00' }), market: 'ES' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ARITHMETIC_MISMATCH');
  assert.equal(r.detail.check, 'invoice_total');
  assert.equal(r.detail.recorded, '120.00');
  assert.equal(r.detail.expected, '121.00');
  assert.match(r.message, /120\.00/); assert.match(r.message, /121\.00/);
  const lineOff = importInvoice({ bytesOrText: facturae({ qty: '3.00' }), market: 'ES' });
  assert.equal(lineOff.ok, false);
  assert.equal(lineOff.code, 'LINE_ARITHMETIC');
  assert.equal(lineOff.detail.line, 1);
});

test('ES-4 a file that declares a document type or an entity is refused before it is read, so it cannot pull anything in', () => {
  const xxe = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Facturae><FileHeader><SchemaVersion>3.2.2</SchemaVersion></FileHeader><x>&xxe;</x></Facturae>';
  const r = importInvoice({ bytesOrText: xxe, market: 'ES' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'XML_DTD_REFUSED');
  assert.match(r.message, /not read/, 'the refusal does not say the file was not read');
  const broken = importInvoice({ bytesOrText: '<Facturae><FileHeader></Facturae>', market: 'ES' });
  assert.equal(broken.ok, false);
  assert.equal(broken.code, 'XML_NOT_WELL_FORMED');
});

test('ES-5 the registry reads Spain and refuses every other market, naming the extension point rather than guessing a format', () => {
  const es = marketFor('es');
  assert.equal(es.ok, true);
  assert.equal(es.market.id, 'ES');
  assert.deepEqual(es.market.versions, ['3.2', '3.2.1', '3.2.2']);
  for (const id of ['FR', 'IT', 'DE', '']) {
    const r = marketFor(id);
    assert.equal(r.ok, false, `the registry claims to read ${id}`);
    assert.equal(r.code, id ? 'MARKET_UNSUPPORTED' : 'MARKET_MISSING');
    if (id) assert.equal(r.detail.extensionPoint, EXTENSION_POINT);
  }
  const fr = importInvoice({ bytesOrText: facturae(), market: 'FR' });
  assert.equal(fr.ok, false);
  assert.equal(fr.code, 'MARKET_UNSUPPORTED');
  assert.match(fr.message, /Spain/, 'the refusal does not say which market this tool does read');
});

test('ES-6 the tracking ledger: received, validated, tracked; nothing else, and every entry carries who and when', () => {
  let list = [];
  const received = append(list, { invoiceId: 'inv-1', to: 'received', by: BY, at: AT });
  assert.equal(received.ok, true, JSON.stringify(received)); list = received.entries;
  assert.equal(stateOf(list, 'inv-1'), 'received');
  const early = append(list, { invoiceId: 'inv-1', to: 'tracked', by: BY, at: AT });
  assert.equal(early.ok, false); assert.equal(early.code, 'TRANSITION_REFUSED');
  assert.equal(early.detail.from, 'received');
  const validated = append(list, { invoiceId: 'inv-1', to: 'validated', by: BY, at: AT }); list = validated.entries;
  const tracked = append(list, { invoiceId: 'inv-1', to: 'tracked', by: BY, at: AT }); list = tracked.entries;
  assert.equal(stateOf(list, 'inv-1'), 'tracked');
  assert.equal(historyOf(list, 'inv-1').length, 3, 'the ledger lost an entry');
  assert.deepEqual(historyOf(list, 'inv-1').map((e) => e.from), [null, 'received', 'validated']);
  const after = append(list, { invoiceId: 'inv-1', to: 'validated', by: BY, at: AT });
  assert.equal(after.ok, false, 'a tracked invoice can move again');
  // Identity and time are required, and a typed name is not an identity.
  const anon = append(list, { invoiceId: 'inv-2', to: 'received', by: 'owner', at: AT });
  assert.equal(anon.ok, false); assert.equal(anon.code, 'NO_IDENTITY');
  const noTime = append(list, { invoiceId: 'inv-2', to: 'received', by: BY });
  assert.equal(noTime.ok, false); assert.equal(noTime.code, 'NO_TIME');
  const noReason = append([], { invoiceId: 'inv-3', to: 'received', by: BY, at: AT }).entries;
  const refusedNoReason = append(noReason, { invoiceId: 'inv-3', to: 'refused', by: BY, at: AT });
  assert.equal(refusedNoReason.ok, false); assert.equal(refusedNoReason.code, 'NO_REASON');
  const refused = append(noReason, { invoiceId: 'inv-3', to: 'refused', by: BY, at: AT, reason: 'MISSING_TAX_ID', code: 'MISSING_TAX_ID' });
  assert.equal(refused.ok, true);
  assert.equal(stateOf(refused.entries, 'inv-3'), 'refused');
  assert.equal(historyOf(refused.entries, 'inv-3')[1].code, 'MISSING_TAX_ID');
});
