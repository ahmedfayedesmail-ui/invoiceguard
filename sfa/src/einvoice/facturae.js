// FacturaE: read the file, check its shape, and check its own arithmetic. Nothing here certifies an invoice, signs one, or sends one
// anywhere. A file that passes is one whose structure and whose sums hold; a file that does not is refused with a code and a sentence.
import { readXml, child, children, text, own } from './xml.js';
import { formatMinor } from '../report/money.js';

/** Every sentence this module says about itself, in one place, so no surface can describe the feature more strongly than it is. */
export const NOT_COMPLIANCE = 'Import, structural validation and tracking only. This is not a compliance claim: nothing here is signed, certified or sent to any tax authority, and a file that passes these checks is not thereby a valid invoice in law.';

export const SUPPORTED_VERSIONS = ['3.2', '3.2.1', '3.2.2'];
const ES_TAX_ID = /^[A-Z][0-9]{7}[0-9A-Z]$|^[0-9]{8}[A-Z]$|^[XYZ][0-9]{7}[A-Z]$/;

const refuse = (code, message, detail = null) => ({ ok: false, code, message, detail });

/** An amount as an exact number of cents. Refuses more than two decimals rather than rounding: a file that carries a third decimal is
 *  one this tool will not pretend to have read exactly. */
function cents(value, field) {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: false, code: 'MISSING_AMOUNT', message: `The invoice has no ${field}, so its sums cannot be checked.` };
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return { ok: false, code: 'AMOUNT_NOT_A_NUMBER', message: `The invoice's ${field} is not a number ("${raw.slice(0, 20)}").` };
  const dot = raw.indexOf('.');
  if (dot !== -1 && raw.length - dot - 1 > 2) return { ok: false, code: 'AMOUNT_PRECISION', message: `The invoice's ${field} carries more than two decimals ("${raw.slice(0, 24)}"), so it cannot be counted exactly in cents.` };
  const neg = raw.startsWith('-');
  const [whole, frac = ''] = (neg ? raw.slice(1) : raw).split('.');
  const n = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return { ok: true, minor: neg ? -n : n };
}

const euros = (minor) => formatMinor(minor, 'EUR'); // the file is refused above unless it is in euro

/** Read a FacturaE file into a model, or refuse. `bytesOrText` is the file as it was handed over. */
export function readFacturae(bytesOrText) {
  const xml = readXml(bytesOrText);
  if (!xml.ok) return refuse(xml.code, xml.message);
  const root = xml.root;
  if (root.name !== 'Facturae') return refuse('NOT_FACTURAE', `This XML file's root element is <${root.name.slice(0, 40)}>, not <Facturae>, so it is not a FacturaE invoice.`);

  const header = child(root, 'FileHeader');
  if (!header) return refuse('NO_FILE_HEADER', 'The invoice has no <FileHeader>, so the file does not say which FacturaE version it is in.');
  const version = text(header, 'SchemaVersion');
  if (!version) return refuse('NO_SCHEMA_VERSION', 'The invoice does not say which FacturaE version it is in.');
  if (!SUPPORTED_VERSIONS.includes(version)) return refuse('VERSION_UNSUPPORTED', `FacturaE version ${String(version).slice(0, 12)} is not one this tool reads. It reads ${SUPPORTED_VERSIONS.join(', ')}.`);
  const issuerType = text(header, 'InvoiceIssuerType');
  if (!issuerType) return refuse('NO_ISSUER_TYPE', 'The invoice does not say who issued it (InvoiceIssuerType).');

  const parties = child(root, 'Parties');
  if (!parties) return refuse('NO_PARTIES', 'The invoice names no seller and no buyer.');
  // The tax id sits one level down, under <TaxIdentification>, for each party.
  const sellerTax = text(child(child(parties, 'SellerParty'), 'TaxIdentification'), 'TaxIdentificationNumber');
  const buyerTax = text(child(child(parties, 'BuyerParty'), 'TaxIdentification'), 'TaxIdentificationNumber');
  if (!sellerTax) return refuse('MISSING_TAX_ID', 'The invoice carries no seller tax identification number, so there is no way to say whose invoice it is.');
  if (!buyerTax) return refuse('MISSING_TAX_ID', 'The invoice carries no buyer tax identification number, so there is no way to say who it is addressed to.');
  for (const [who, id] of [['seller', sellerTax], ['buyer', buyerTax]]) {
    if (!ES_TAX_ID.test(id)) return refuse('TAX_ID_NOT_SPANISH', `The ${who} tax identification number ("${String(id).slice(0, 20)}") is not in a Spanish NIF/CIF shape. This tool reads Spanish invoices only.`);
  }

  const invoices = children(child(root, 'Invoices'), 'Invoice');
  if (invoices.length !== 1) return refuse('INVOICE_COUNT', invoices.length === 0 ? 'The file holds no invoice.' : `The file holds ${invoices.length} invoices. This tool reads one invoice per file.`);
  const inv = invoices[0];
  const invHeader = child(inv, 'InvoiceHeader');
  const issue = child(inv, 'InvoiceIssueData');
  if (!invHeader) return refuse('NO_INVOICE_HEADER', 'The invoice has no <InvoiceHeader>, so it has no number.');
  if (!issue) return refuse('NO_ISSUE_DATA', 'The invoice has no <InvoiceIssueData>, so it has no issue date or currency.');
  const number = text(invHeader, 'InvoiceNumber');
  if (!number) return refuse('NO_INVOICE_NUMBER', 'This file states no invoice number, so it cannot be recorded against one.');
  const issued = text(issue, 'IssueDate');
  if (!issued || !/^\d{4}-\d{2}-\d{2}$/.test(issued) || Number.isNaN(Date.parse(issued + 'T00:00:00Z'))) return refuse('BAD_ISSUE_DATE', `The invoice's issue date ("${String(issued).slice(0, 20)}") is not a date of the form YYYY-MM-DD.`);
  const currency = text(issue, 'InvoiceCurrencyCode');
  if (currency !== 'EUR') return refuse('CURRENCY_NOT_EUR', `The invoice is in ${String(currency ?? 'no stated currency').slice(0, 8)}. A Spanish FacturaE is in euro, and this tool does not convert.`);

  const totalsEl = child(inv, 'InvoiceTotals');
  if (!totalsEl) return refuse('NO_TOTALS', 'The invoice has no <InvoiceTotals>, so there is nothing to check its lines against.');
  const names = ['TotalGrossAmount', 'TotalGrossAmountBeforeTaxes', 'TotalTaxOutputs', 'TotalTaxesWithheld', 'InvoiceTotal', 'TotalOutstandingAmount', 'TotalExecutableAmount'];
  const totals = {};
  for (const n of names) {
    const c = cents(text(totalsEl, n), n);
    if (!c.ok) return refuse(c.code, c.message);
    totals[n] = c.minor;
  }
  const discounts = cents(text(totalsEl, 'TotalGeneralDiscounts') ?? '0', 'TotalGeneralDiscounts');
  const surcharges = cents(text(totalsEl, 'TotalGeneralSurcharges') ?? '0', 'TotalGeneralSurcharges');
  if (!discounts.ok) return refuse(discounts.code, discounts.message);
  if (!surcharges.ok) return refuse(surcharges.code, surcharges.message);
  // A refusal that happens after the totals were read still carries the figures the file states about itself, so a page can show them
  // beside the refusal: a person comparing two numbers is exactly who needs to see both. A file too malformed to state any figure
  // carries none, and the page says so in words rather than showing an empty block.
  const fail = (code, message, detail = null) => ({ ...refuse(code, message, detail), figures: { gross: totals.TotalGrossAmount, taxes: totals.TotalTaxOutputs, total: totals.InvoiceTotal }, currency, number });
  // The lines, each with its own arithmetic: quantity times unit price is the line's cost, and the line's gross amount is that cost.
  const lines = [];
  for (const [i, line] of children(child(inv, 'Items'), 'InvoiceLine').entries()) {
    const where = `line ${i + 1}`;
    const qty = text(line, 'Quantity'); const unit = text(line, 'UnitPriceWithoutTax'); const cost = text(line, 'TotalCost'); const gross = text(line, 'GrossAmount');
    if (!qty || !/^-?\d+(\.\d+)?$/.test(qty)) return fail('BAD_QUANTITY', `The invoice's ${where} has no readable quantity.`);
    const u = cents(unit, `unit price on ${where}`); if (!u.ok) return fail(u.code, u.message);
    const c = cents(cost, `total cost on ${where}`); if (!c.ok) return fail(c.code, c.message);
    const g = cents(gross, `gross amount on ${where}`); if (!g.ok) return fail(g.code, g.message);
    const expected = Math.round(Number(qty) * u.minor);
    if (c.minor !== expected) return fail('LINE_ARITHMETIC', `The invoice's ${where} says ${euros(c.minor)} as its total cost, but ${String(qty).slice(0, 12)} × ${euros(u.minor)} is ${euros(expected)}.`, { line: i + 1, recorded: euros(c.minor), expected: euros(expected) });
    if (g.minor !== c.minor) return fail('LINE_ARITHMETIC', `The invoice's ${where} says ${euros(g.minor)} as its gross amount, but its own total cost is ${euros(c.minor)}.`, { line: i + 1, recorded: euros(g.minor), expected: euros(c.minor) });
    lines.push({ line: i + 1, quantity: Number(qty), unitPrice: u.minor, totalCost: c.minor, gross: g.minor, description: text(line, 'ItemDescription') ?? null });
  }
  if (!lines.length) return fail('NO_LINES', 'The invoice has no invoice lines.');

  const taxes = [];
  for (const t of children(child(inv, 'TaxesOutputs'), 'Tax')) {
    const base = cents(text(child(t, 'TaxableBase'), 'TotalAmount'), 'a taxable base');
    const amount = cents(text(child(t, 'TaxAmount'), 'TotalAmount'), 'a tax amount');
    if (!base.ok) return fail(base.code, base.message);
    if (!amount.ok) return fail(amount.code, amount.message);
    taxes.push({ type: text(t, 'TaxTypeCode'), rate: text(t, 'TaxRate'), base: base.minor, amount: amount.minor });
  }

  // The sums the invoice states about itself. Each one is checked against the parts it is made of, in exact cents.
  const lineSum = lines.reduce((a, l) => a + l.gross, 0);
  const taxSum = taxes.reduce((a, t) => a + t.amount, 0);
  const checks = [
    { id: 'gross_from_lines', recorded: totals.TotalGrossAmount, expected: lineSum, what: 'the gross amount' },
    { id: 'before_taxes', recorded: totals.TotalGrossAmountBeforeTaxes, expected: totals.TotalGrossAmount - discounts.minor + surcharges.minor, what: 'the amount before taxes' },
    { id: 'taxes_from_parts', recorded: totals.TotalTaxOutputs, expected: taxSum, what: 'the tax total' },
    { id: 'invoice_total', recorded: totals.InvoiceTotal, expected: totals.TotalGrossAmountBeforeTaxes + totals.TotalTaxOutputs - totals.TotalTaxesWithheld, what: 'the invoice total' },
    { id: 'outstanding', recorded: totals.TotalOutstandingAmount, expected: totals.InvoiceTotal, what: 'the outstanding amount' },
    { id: 'executable', recorded: totals.TotalExecutableAmount, expected: totals.InvoiceTotal, what: 'the executable amount' },
  ];
  for (const c of checks) {
    if (c.recorded !== c.expected) return fail('ARITHMETIC_MISMATCH', `The invoice says ${euros(c.recorded)} for ${c.what}, but its own parts come to ${euros(c.expected)}.`, { check: c.id, recorded: euros(c.recorded), expected: euros(c.expected) });
  }

  return {
    ok: true,
    invoice: {
      market: 'ES', format: 'FacturaE', version, issuerType,
      number, series: text(invHeader, 'InvoiceSeriesCode') ?? null, issued, currency,
      sellerTaxId: sellerTax, buyerTaxId: buyerTax,
      totals: { gross: totals.TotalGrossAmount, beforeTaxes: totals.TotalGrossAmountBeforeTaxes, taxes: totals.TotalTaxOutputs, withheld: totals.TotalTaxesWithheld, total: totals.InvoiceTotal },
      lines, taxes,
      checks: checks.map((c) => ({ id: c.id, ok: true })),
    },
  };
}
