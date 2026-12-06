// The e-invoice entry point: one market's reader, one registry, one tracking ledger, and one sentence about what none of it claims.
import { readFacturae, NOT_COMPLIANCE, SUPPORTED_VERSIONS } from './facturae.js';
import { marketFor, MARKETS, MODEL, EXTENSION_POINT } from './registry.js';
import { append, stateOf, historyOf, standingOf, attemptsOf, acceptedAttemptsOf, STATES } from './ledger.js';

export { NOT_COMPLIANCE, SUPPORTED_VERSIONS, marketFor, MARKETS, MODEL, EXTENSION_POINT, append, stateOf, historyOf, standingOf, attemptsOf, acceptedAttemptsOf, STATES };

/** Read a file for a named market. Refuses an unsupported market before it reads a byte of the file, and never guesses a format. */
export function importInvoice({ bytesOrText, market = 'ES' } = {}) {
  const m = marketFor(market);
  if (!m.ok) return m;
  if (m.market.reader !== 'facturae') return { ok: false, code: 'NO_READER', message: `The registry names ${m.market.reader} as the reader for ${m.market.id}, and this build has no such reader.` };
  const r = readFacturae(bytesOrText);
  if (!r.ok) return { ...r, market: m.market.id };
  return { ok: true, market: m.market, invoice: r.invoice };
}
