// The e-invoice page, clicked: a person signs in, adds a client, opens the e-invoices page, reads a Spanish FacturaE file, and sees the
// file's own figures and what this check recorded, kept apart, with the sentence about what none of it claims above the upload.
// Then a file whose own sums do not add up is refused, and the refusal and its code are in the tracking list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHROME, ROOT } from '../f-safety/helpers.js';

const facturae = (over = {}) => {
  const o = { desc: 'Synthetic service', version: '3.2.2', seller: 'B12345678', buyer: '12345678Z', currency: 'EUR', number: 'A-2026-0001', issued: '2026-11-30', qty: '2.00', unit: '50.00', cost: '100.00', gross: '100.00', totalGross: '100.00', beforeTaxes: '100.00', taxOutputs: '21.00', withheld: '0.00', total: '121.00', outstanding: '121.00', executable: '121.00', taxBase: '100.00', taxAmount: '21.00', ...over };
  return `<?xml version="1.0" encoding="UTF-8"?>
<fe:Facturae xmlns:fe="http://www.facturae.gob.es/formato/Versiones/Facturaev3_2_2.xml">
  <FileHeader><SchemaVersion>${o.version}</SchemaVersion><Modality>I</Modality><InvoiceIssuerType>EM</InvoiceIssuerType>
    <Batch><BatchIdentifier>${o.seller}</BatchIdentifier><InvoicesCount>1</InvoicesCount>
      <InvoiceTotals><TotalGrossAmount>${o.totalGross}</TotalGrossAmount><TotalGeneralDiscounts>0.00</TotalGeneralDiscounts><TotalGeneralSurcharges>0.00</TotalGeneralSurcharges><TotalGrossAmountBeforeTaxes>${o.beforeTaxes}</TotalGrossAmountBeforeTaxes><TotalTaxOutputs>${o.taxOutputs}</TotalTaxOutputs><TotalTaxesWithheld>${o.withheld}</TotalTaxesWithheld><InvoiceTotal>${o.total}</InvoiceTotal><TotalOutstandingAmount>${o.outstanding}</TotalOutstandingAmount><TotalExecutableAmount>${o.executable}</TotalExecutableAmount></InvoiceTotals>
    </Batch></FileHeader>
  <Parties>
    <SellerParty><TaxIdentification><PersonTypeCode>J</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>${o.seller}</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>Haddad Trading SL</CorporateName></LegalEntity></SellerParty>
    <BuyerParty><TaxIdentification><PersonTypeCode>J</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>${o.buyer}</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>Alpha SL</CorporateName></LegalEntity></BuyerParty>
  </Parties>
  <Invoices><Invoice>
    <InvoiceHeader><InvoiceNumber>${o.number}</InvoiceNumber><InvoiceSeriesCode>A</InvoiceSeriesCode><InvoiceDocumentType>FC</InvoiceDocumentType><InvoiceClass>OO</InvoiceClass></InvoiceHeader>
    <InvoiceIssueData><IssueDate>${o.issued}</IssueDate><InvoiceCurrencyCode>${o.currency}</InvoiceCurrencyCode><TaxCurrencyCode>EUR</TaxCurrencyCode><LanguageName>es</LanguageName></InvoiceIssueData>
    <TaxesOutputs><Tax><TaxTypeCode>01</TaxTypeCode><TaxRate>21.00</TaxRate><TaxableBase><TotalAmount>${o.taxBase}</TotalAmount></TaxableBase><TaxAmount><TotalAmount>${o.taxAmount}</TotalAmount></TaxAmount></Tax></TaxesOutputs>
    <InvoiceTotals><TotalGrossAmount>${o.totalGross}</TotalGrossAmount><TotalGeneralDiscounts>0.00</TotalGeneralDiscounts><TotalGeneralSurcharges>0.00</TotalGeneralSurcharges><TotalGrossAmountBeforeTaxes>${o.beforeTaxes}</TotalGrossAmountBeforeTaxes><TotalTaxOutputs>${o.taxOutputs}</TotalTaxOutputs><TotalTaxesWithheld>${o.withheld}</TotalTaxesWithheld><InvoiceTotal>${o.total}</InvoiceTotal><TotalOutstandingAmount>${o.outstanding}</TotalOutstandingAmount><TotalExecutableAmount>${o.executable}</TotalExecutableAmount></InvoiceTotals>
    <Items><InvoiceLine><ItemDescription>${o.desc}</ItemDescription><Quantity>${o.qty}</Quantity><UnitPriceWithoutTax>${o.unit}</UnitPriceWithoutTax><TotalCost>${o.cost}</TotalCost><GrossAmount>${o.gross}</GrossAmount></InvoiceLine></Items>
  </Invoice></Invoices>
</fe:Facturae>`;
};

test('INV-PAGE-1 read a Spanish invoice on the page: the file\'s own figures and what the check recorded, kept apart, then a refusal with its code', { timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-inv-'));
  const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'no one-time password: ' + b.stdout);
  const proc = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no URL: ' + out)), 30000);
    proc.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('serve exited ' + code + ': ' + out)); });
  });
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const text = () => page.evaluate(() => document.body.innerText);
  const submit = async (sel) => { await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click(sel)]); };
  try {
    await page.goto(url + '/login', { waitUntil: 'networkidle0' });
    await page.type('#displayId', 'owner'); await page.type('#password', password);
    await submit('button[type=submit]');
    await page.goto(url + '/admin/clients', { waitUntil: 'networkidle0' });
    await page.type('#client-id', 'c1'); await page.type('#client-name', 'Alpha');
    await submit('form[action="/admin/clients"] button[type=submit]');

    await page.goto(url + '/admin/clients/c1/invoices', { waitUntil: 'networkidle0' });
    const fresh = await text();
    assert.match(fresh, /not a compliance claim/, 'the sentence about what this is not is not above the upload');
    assert.match(fresh, /sent to any tax authority/, 'the page does not say nothing is sent to a tax authority');
    assert.match(fresh, /No invoice has been read for this client yet/, 'an empty tracking list does not say it is empty');

    const good = join(dir, 'invoice-good.xml'); writeFileSync(good, facturae());
    await (await page.$('#invoice-file')).uploadFile(good);
    await submit('form[action="/admin/clients/c1/invoices"] button[type=submit]');
    const read = await text();
    assert.match(read, /The invoice states about itself/, 'the page does not show what the invoice states about itself');
    assert.match(read, /121\.00 EUR/, 'the invoice total the file states is not on the page');
    assert.match(read, /What this check recorded/, 'the page does not show what the check recorded');
    assert.match(read, /The invoice total is the base plus tax minus withheld/, 'the check the reader ran is not named in words');
    assert.match(read, /says nothing about a settlement/, 'the page does not say what the second block does not cover');
    assert.match(read, /A-2026-0001/, 'the tracking list does not name the invoice');
    assert.match(read, /tracked/, 'the tracking list does not show the invoice as tracked');

    // The record survives a reload: the ledger is in the office store, not in the page.
    await page.goto(url + '/admin/clients/c1/invoices', { waitUntil: 'networkidle0' });
    assert.match(await text(), /A-2026-0001/, 'the tracking list lost the invoice on a reload');

    const bad = join(dir, 'invoice-bad.xml'); writeFileSync(bad, facturae({ total: '120.00', outstanding: '120.00', executable: '120.00' }));
    await (await page.$('#invoice-file')).uploadFile(bad);
    await submit('form[action="/admin/clients/c1/invoices"] button[type=submit]');
    const refused = await text();
    assert.match(refused, /ARITHMETIC_MISMATCH/, 'the refusal does not show its code');
    assert.match(refused, /120\.00/, 'the refusal does not show the recorded figure');
    assert.match(refused, /121\.00/, 'the refusal does not show the figure its own parts come to');
    assert.match(refused, /refused/, 'the tracking list does not show the refused state');

    const trackingOnly = refused.slice(refused.indexOf('The tracking list'), refused.indexOf('Every step recorded'));
    assert.equal((trackingOnly.match(/\nA-2026-0001\t/g) ?? []).length, 1, 'the tracking list still repeats one invoice once per step');
    assert.match(trackingOnly, /Steps/, 'the tracking list does not say how many steps an invoice has');

    // A second client, so the recovery path starts where it really starts: the first file sent for this number is the bad one.
    await page.goto(url + '/admin/clients', { waitUntil: 'networkidle0' });
    await page.type('#client-id', 'c2'); await page.type('#client-name', 'Beta'); await submit('form[action="/admin/clients"] button[type=submit]');
    await page.goto(url + '/admin/clients/c2/invoices', { waitUntil: 'networkidle0' });
    const send = async (file, name) => { const p = join(dir, name); writeFileSync(p, file); await (await page.$('#invoice-file')).uploadFile(p); await submit('form[action="/admin/clients/c2/invoices"] button[type=submit]'); return text(); };

    // The bad file first: refused, and its number is not consumed by the refusal.
    const badFirst = await send(facturae({ total: '120.00', outstanding: '120.00', executable: '120.00' }), 'c2-bad.xml');
    const badFirstTracking = badFirst.slice(badFirst.indexOf('The tracking list'), badFirst.indexOf('Every step recorded'));
    assert.equal((badFirstTracking.match(/\nA-2026-0001\t/g) ?? []).length, 1, 'a refused file that states a number did not get one row for that number');
    assert.match(badFirstTracking, /refused/, 'the refused file is not shown as refused on its invoice row');

    // The corrected file with the same number reaches tracked, the list keeps one row, and the steps hold the refusal and the success.
    const afterFix = await send(facturae({ desc: 'Corrected service' }), 'c2-fixed.xml');
    const fixedTracking = afterFix.slice(afterFix.indexOf('The tracking list'), afterFix.indexOf('Every step recorded'));
    assert.equal((fixedTracking.match(/\nA-2026-0001\t/g) ?? []).length, 1, 'the corrected file made a second invoice row for one number');
    assert.match(fixedTracking, /tracked/, 'the corrected file did not reach tracked after a refusal');
    assert.doesNotMatch(fixedTracking, /received twice/, 'one accepted file for one number was flagged as a duplicate');
    const fixedSteps = afterFix.slice(afterFix.indexOf('Every step recorded'));
    assert.match(fixedSteps, /refused/, 'the refusal left the steps when the corrected file was tracked');
    assert.match(fixedSteps, /validated → tracked/, 'the corrected file is not in the steps');

    // The same number in a second file whose bytes differ: recorded, and flagged on the page. Nothing is blocked and nothing merged.
    const afterSecond = await send(facturae({ desc: 'Second copy of the same invoice' }), 'c2-second.xml');
    assert.match(afterSecond, /was received twice with different contents/, 'a second file claiming one number is not flagged on the page');
    assert.match(afterSecond, /nothing was merged/, 'the page does not say the two files were kept apart');
    // One row means one line that starts with the number and a tab; the note under the table names the number it is about.
    const secondTracking = afterSecond.slice(afterSecond.indexOf('The tracking list'), afterSecond.indexOf('Every step recorded'));
    assert.equal((secondTracking.match(/\nA-2026-0001\t/g) ?? []).length, 1, 'a second file for one number made a second row');

    // The same bytes are the same file: sending it again says so and adds nothing.
    const again = await send(facturae({ desc: 'Corrected service' }), 'c2-fixed.xml');
    assert.match(again, /already in the record/, 'sending the same file twice did not say it was already recorded');

    // A file too malformed to state a number has no invoice identity: it is listed by its bytes, the page says what a hash row means,
    // and the block that would hold its own figures says in words that there are none rather than disappearing.
    const noNumber = await send(facturae({ number: '' }), 'c2-nonumber.xml');
    assert.match(noNumber, /could not be read far enough to state any figure/, 'a file with no readable figures does not say so in words');
    assert.match(noNumber, /NO_INVOICE_NUMBER/, 'the refusal for a file with no number does not show its code');
    assert.match(noNumber, /named by a file hash is a file that stated no readable invoice number/, 'a row named by a file hash is not explained to the reader');
    assert.deepEqual(errors, [], 'the page threw');
  } finally { await browser.close(); proc.kill('SIGTERM'); }
});
