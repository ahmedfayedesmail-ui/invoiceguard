// Which markets this tool reads, and what a new one would need. One market is supported today, and the shape of the second one is
// written down here so that adding it is a job someone can pick up, not a rewrite.
//
// A market is data plus a reader: the data says what the country's format is called and which versions of it this tool understands;
// the reader turns the file into the same small model every market's reader must produce (see facturae.js's return value). Nothing in
// the rest of the tool reads a market's own format: it reads the model.
export const EXTENSION_POINT = 'src/einvoice/registry.js: add one entry to MARKETS and one reader with the same shape as facturae.js (readX(bytesOrText) -> { ok, invoice } | { ok: false, code, message, detail }). Nothing else changes.';

/** The model every market's reader must return, field by field. It is here so a second market cannot quietly return less. */
export const MODEL = Object.freeze({
  required: ['market', 'format', 'version', 'number', 'issued', 'currency', 'sellerTaxId', 'buyerTaxId', 'totals', 'lines', 'taxes', 'checks'],
  totals: ['gross', 'beforeTaxes', 'taxes', 'withheld', 'total'],
});

export const MARKETS = Object.freeze([
  Object.freeze({
    id: 'ES',
    country: 'Spain',
    format: 'FacturaE',
    versions: ['3.2', '3.2.1', '3.2.2'],
    reader: 'facturae',
    // Said on every surface that shows a market: what the tool does, and what it does not do.
    note: 'Read, checked for structure and for its own arithmetic, and tracked. Not signed, not certified, not sent to the tax authority.',
  }),
]);

const refuse = (code, message, detail = null) => ({ ok: false, code, message, detail });

/** The market this tool reads for a country code, or a refusal that names what a new one would take. */
export function marketFor(id) {
  const key = String(id ?? '').trim().toUpperCase();
  if (!key) return refuse('MARKET_MISSING', 'No market was named, so there is no format to read this file in.');
  const market = MARKETS.find((m) => m.id === key);
  if (!market) return refuse('MARKET_UNSUPPORTED', `This tool reads e-invoices for ${MARKETS.map((m) => m.country + ' (' + m.id + ')').join(', ')} and no other market yet. It does not guess a format for ${key.slice(0, 8)}.`, { extensionPoint: EXTENSION_POINT });
  return { ok: true, market };
}
