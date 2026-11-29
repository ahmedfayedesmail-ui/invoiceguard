// The 2026-12-10 change for prepaid-label returns (R: seller-facing-strings.json, aprl2026_12_10).
// For seller-fulfilled orders in UK, DE, FR, IT and ES, Amazon refunds the customer automatically when a
// prepaid-label return is lost in transit or refused at delivery, so no SAFE-T claim is suggested for
// those returns. Three states, never just suppress-or-show:
//   before     the return is dated before 2026-12-10: no suggestion, and we say we have no source
//   suppressed on or after the date and lost or refused: no suggestion, the banner and the exception
//   still_open on or after the date and anything else: the suggestion may be shown
//   unknown    the return date cannot be told: no suggestion
// Single source: one Amazon.de forum post of 2026-11-25. The notice says so.
import { SELLER_STRINGS } from './eu-data.js';

export const APRL_CUTOFF = '2026-12-10';
export const APRL_STORES = ['UK', 'DE', 'FR', 'IT', 'ES'];
const LOST = new Set(['lost', 'lost_in_transit', 'refused', 'refused_at_delivery']);

export function aprlNotice(finding, store, strings = SELLER_STRINGS) {
  const a = strings.aprl2026_12_10;
  if (!APRL_STORES.includes(String(store ?? '').toUpperCase())) return null;
  // Only a return the engine marks as prepaid-label (finding.aprl === true) is gated; for any other
  // case the banner is shown as information and nothing is suppressed.
  if (finding?.aprl !== true) return { singleSource: true, source: a.source, flag: a.flag, state: 'unflagged', suggest: null, lines: [a.banner, a.exceptionLine] };
  const date = String(finding?.returnDate ?? '');
  const outcome = String(finding?.returnOutcome ?? '');
  const base = { singleSource: true, source: a.source, flag: a.flag };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ...base, state: 'unknown', suggest: false, lines: [strings.windowCandidates.unknown] };
  if (date < APRL_CUTOFF) return { ...base, state: 'before', suggest: false, lines: [a.beforeDate] };
  if (LOST.has(outcome)) return { ...base, state: 'suppressed', suggest: false, lines: [a.banner, a.exceptionLine] };
  return { ...base, state: 'still_open', suggest: true, lines: [a.stillOpen] };
}
