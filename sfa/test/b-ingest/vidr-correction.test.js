// The correction path, end to end: a corrected invoice is recognised as a correction, not as an ordinary charge.
// If it were treated as an ordinary shipment, the seller would be told to invoice money Amazon already refunded.
// The sample is public and synthetic (test/b-ingest/corpus/vidr-corrections.tsv); the parser lives inside sfa/ so this
// runs in the quality runner, which copies only this tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseVidr, needsInvoice } from '../../src/ingest/vidr.js';

const text = readFileSync(new URL('./corpus/vidr-corrections.tsv', import.meta.url), 'utf8');
const byId = () => new Map(parseVidr(text).map((s) => [s.transactionId, s]));

test('the correction path runs: an ordinary B2B shipment still needs an invoice, so the control is live', () => {
  const s = byId().get('S-1001');
  assert.ok(s, 'the control shipment parsed');
  assert.equal(s.isCorrection, false);
  assert.equal(s.isCorrectedTx, false);
  assert.equal(needsInvoice(s), true, 'an ordinary pending B2B shipment is one the seller must invoice');
});

test('a corrected invoice is recognised as a correction and is not invoiced again', () => {
  const s = byId().get('Correction::1:TX-2002');
  assert.ok(s, 'the corrected shipment parsed');
  assert.equal(s.isCorrectedTx, true, 'the current Correction::<X>:<id> id format is a correction');
  assert.equal(s.unknownTxFormat, false, 'a known shape is not unknown');
  assert.equal(s.isCorrection, true, 'is-invoice-corrected TRUE reaches the shipment');
  assert.equal(s.originalInvoiceNumber, 'INV-2024-0001', 'the invoice it replaces is kept verbatim');
  assert.match(s.correctionDetails, /VAT number was wrong/);
  assert.equal(needsInvoice(s), false, 'a correction is not a new invoice to issue');
});

test('the flags that make the control need an invoice are identical on the corrected shipment, so the correction is what changed the answer', () => {
  const m = byId(); const ctl = m.get('S-1001'), cor = m.get('Correction::1:TX-2002');
  for (const k of ['isBusiness', 'isAmazonInvoiced', 'transactionType', 'invoiceStatus']) assert.equal(cor[k], ctl[k], `${k} differs, so this test would not prove the correction path`);
});

test('a correction reversal is a reversal and asks for a credit note, not an invoice', () => {
  const s = byId().get('CorrectionReversal:1:TX-2003');
  assert.ok(s, 'the reversal parsed');
  assert.equal(s.isCorrectionReversal, true);
  assert.equal(s.isCorrectedTx, false, 'a reversal is not a corrected shipment');
  assert.equal(s.transactionType, 'REFUND');
  assert.equal(needsInvoice(s), false);
});

test('a Correction-shaped id that is not a known shape is never treated as a correction', () => {
  const s = byId().get('Correction:bad');
  assert.ok(s, 'the unknown-id row parsed');
  assert.equal(s.unknownTxFormat, true, 'it is reported as unknown');
  assert.equal(s.isCorrectedTx, false, 'and never as a correction');
  assert.equal(needsInvoice(s), false, 'nothing is invoiced off an id we cannot read');
});
