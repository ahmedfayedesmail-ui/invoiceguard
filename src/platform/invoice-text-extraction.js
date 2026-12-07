// Candidate extraction from text already obtained from a machine-readable PDF or a permitted OCR tool.
// This module does not read PDF bytes or run OCR. Every value remains a candidate until a human confirms it.
export const INVOICE_TEXT_EXTRACTION_SCHEMA = 'invoiceguard.invoice-text-candidates.v1';
export const MAX_INVOICE_TEXT_BYTES = 2 * 1024 * 1024;

const LABELS = Object.freeze({
  invoiceNumber: /(?:invoice\s*(?:no\.?|number|#)|factura\s*(?:n[uú]mero|no\.?|#)|n[uú]mero\s+de\s+factura|rechnungsnummer|num[eé]ro\s+de\s+facture|fattura\s*(?:n\.?|numero))/i,
  issueDate: /(?:invoice\s*date|issue\s*date|fecha\s*(?:de\s*)?(?:emisi[oó]n|factura)|rechnungsdatum|date\s+de\s+facture|data\s+fattura)/i,
  total: /(?:total\s*(?:amount\s*due|due|incl\.?\s*(?:vat|tax))|amount\s*due|importe\s*total|total\s+factura|gesamtbetrag|montant\s+total|totale\s+fattura)/i,
  subtotal: /(?:subtotal|net\s*(?:amount|total)|base\s+imponible|netto(?:betrag)?|montant\s+ht)/i,
  tax: /(?:vat\s*(?:amount|total)|tax\s*amount|iva\s*(?:total|importe)|mwst|montant\s+tv?a)/i
});
const DATE = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/. -]\d{1,2}[/. -]\d{4})\b/;
const AMOUNT = /(?:\b[A-Z]{3}\b\s*)?([+-]?\d[\d.,' ]*(?:[.,]\d{1,3})?)(?:\s*(EUR|USD|GBP|CHF|PLN|SEK|NOK|DKK|CZK|HUF|RON|JPY|CAD|AUD|€|£))?/i;

function candidate(line, lineNumber, field, label, valueRegex) {
  if (!label.test(line)) return null;
  const match = valueRegex.exec(line);
  if (!match) return { field, value: null, line: lineNumber, sourceText: line, status: 'LABEL_WITHOUT_VALUE' };
  return { field, value: (match[1] ?? match[0]).trim(), line: lineNumber, sourceText: line, status: 'UNVERIFIED_CANDIDATE' };
}
export function extractInvoiceTextCandidates(text) {
  if (typeof text !== 'string') throw new TypeError('Invoice text must be a string.');
  if (Buffer.byteLength(text, 'utf8') > MAX_INVOICE_TEXT_BYTES) throw new RangeError('Invoice text exceeds the 2 MB preview limit.');
  if (text.includes('\u0000')) throw new TypeError('Invoice text contains a NUL byte.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 10_000);
  const fields = { invoiceNumber: [], issueDate: [], total: [], subtotal: [], tax: [] };
  lines.forEach((line, index) => {
    const s = line.trim(); if (!s) return;
    const id = candidate(s, index + 1, 'invoiceNumber', LABELS.invoiceNumber, /(?:invoice\s*(?:no\.?|number|#)|factura\s*(?:n[uú]mero|no\.?|#)|n[uú]mero\s+de\s+factura|rechnungsnummer|num[eé]ro\s+de\s+facture|fattura\s*(?:n\.?|numero))\s*[:#-]?\s*([A-Z0-9][A-Z0-9._/-]{1,80})/i);
    if (id) fields.invoiceNumber.push(id);
    const date = candidate(s, index + 1, 'issueDate', LABELS.issueDate, DATE);
    if (date) fields.issueDate.push(date);
    for (const key of ['total','subtotal','tax']) {
      const item = candidate(s, index + 1, key, LABELS[key], AMOUNT);
      if (item) fields[key].push(item);
    }
  });
  return {
    schema: INVOICE_TEXT_EXTRACTION_SCHEMA,
    status: 'CANDIDATES_ONLY',
    comparable: false,
    fields,
    counts: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.length])),
    warnings: [
      'This is label-based extraction from supplied text, not PDF parsing or OCR.',
      'Currency, decimal separators, date order, invoice identity and tax treatment are not inferred where ambiguous.',
      'Candidates must be reviewed against the original document before they become invoice facts or financial records.'
    ]
  };
}
