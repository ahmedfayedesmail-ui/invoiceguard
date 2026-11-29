// Pair-keyed line dictionary. UNOFFICIAL: Amazon publishes no list of amount-type / amount-description values
// (docs/research/amazon-report-formats.md, docs/SCHEMA-VERIFIED.md). Keys are (amount-type, amount-description). A pair not listed is 'unclassified'.
// A wildcard type ('*') is allowed only where the description is unambiguous across types in the cited guides. Nothing is matched by prefix.
export const DICTIONARY_SOURCE = 'unofficial: third-party guides, see docs/SCHEMA-VERIFIED.md, checked 2026-11-28';
export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// [amount-type, amount-description, class]. Type names are as seen in third-party guides; unverified.
export const PAIRS = [
  ['itemprice', 'principal', 'item_price'],
  ['itemfees', 'commission', 'referral_fee'],
  ['itemfees', 'refundcommission', 'referral_fee'],
  ['itemfees', 'fbaperunitfulfillmentfee', 'fba_fee'],
  ['itemfees', 'fbaweightbasedfee', 'fba_fee'],
  ['itemfees', 'fbaperorderfulfillmentfee', 'fba_fee'],
  ['itemprice', 'shippingcharge', 'shipping'],
  ['itemprice', 'tax', 'tax'],
  ['promotion', 'principal', 'promotion'],
  ['promotion', 'shipping', 'promotion'],
];
const MAP = new Map(PAIRS.map(([t, d, c]) => [t + '|' + d, c]));
export const KNOWN = Object.fromEntries(PAIRS.map(([t, d, c]) => [t + '|' + d, { cls: c, type: t, desc: d }]));
/** classifyPair(amountType, desc) -> class | 'unclassified'. Exact pair only. */
export function classifyPair(amountType, desc) { return MAP.get(norm(amountType) + '|' + norm(desc)) ?? 'unclassified'; }
