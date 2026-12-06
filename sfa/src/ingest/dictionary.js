// Pair-keyed settlement value dictionary. We have not found a list of amount-type / amount-description / transaction-type values (the Seller Central help pages could not be read), so every value
// here was seen in other sellers' reports and is NOT authoritative (see value-sets.js, which carries observed:true / authoritative:false and the sources).
// Key = (amount-type, amount-description), compared case-insensitively with whitespace collapsed; the raw strings are always kept by the caller.
// A value or pair that is not listed is HELD_UNKNOWN_VALUE: kept as an unclassified row and counted. It is never dropped and never accused.
import { VALUE_SETS } from './value-sets.js';
export const DICTIONARY_SOURCE = 'names seen in other sellers\' reports, not a list from Amazon: value-sets.js (from rules branch settlement-value-sets.json @06d61bd)';
export const HELD_UNKNOWN_VALUE = 'HELD_UNKNOWN_VALUE';
export const HELD_UNKNOWN_VALUE_TEXT = 'This settlement value is not in the list of values we have seen. The list is ours and incomplete, so a name that is not in it is kept as unclassified and never guessed. It was not treated as an error.';
export const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const strip = (t) => norm(String(t).replace(/\?$/, ''));
const TYPES = new Set(VALUE_SETS.amountType.map((x) => norm(x.value)));
const TX = new Set(VALUE_SETS.transactionType.map((x) => norm(x.value)));
const DESC = new Map(); // norm(desc) -> { types:Set, uncertain:Set, entry }
for (const e of VALUE_SETS.amountDescription) {
  const k = norm(e.value); const cur = DESC.get(k) ?? { types: new Set(), uncertain: new Set(), entry: e };
  for (const t of e.amountTypesSeen ?? []) (String(t).endsWith('?') ? cur.uncertain : cur.types).add(strip(t));
  DESC.set(k, cur);
}
// SFA classes for the lines the engine audits. Everything else that is observed is 'observed_other'. Mapping is SFA's reading, not Amazon's.
const CLS = new Map([
  ['itemprice|principal', 'item_price'], ['itemfees|commission', 'referral_fee'], ['itemfees|refundcommission', 'referral_fee'],
  ['itemfees|fbaperunitfulfillmentfee', 'fba_fee'], ['itemfees|fbaweightbasedfee', 'fba_fee'], ['itemfees|fbaperorderfulfillmentfee', 'fba_fee'],
  ['itemprice|shipping', 'shipping'], ['itemprice|tax', 'tax'], ['promotion|shipping', 'promotion'],
]);
/** Pairs seen in a cited source but not in the generated value-sets.js (whose source JSON is not on this branch, so it is not edited by hand). Same status as every other value: observed, not authoritative. Class is always 'observed_other' (never a fee we audit). Add a pair only with a cited entry in docs/research/pair-supplement-sources.json (no URL in this file). */
export const PAIR_SUPPLEMENT = [
  { pair: 'itemwithheldtax|marketplacefacilitatorvat-principal' },
];
const SUPP = new Set(PAIR_SUPPLEMENT.map((x) => x.pair));
/** classifyPairDetailed(amountType, desc) -> { cls, known, heldReason, pairSeen, typeKnown, descKnown, observed:true, authoritative:false } */
const PAIR_CACHE = new Map(); // (amountType, desc) strings -> frozen result; a file repeats a handful of pairs millions of times
export function classifyPairDetailed(amountType, desc) {
  if (typeof amountType === 'string' && typeof desc === 'string') {
    const ck = amountType + '\u0001' + desc; let hit = PAIR_CACHE.get(ck);
    if (hit === undefined) { hit = Object.freeze(classifyPairUncached(amountType, desc)); if (PAIR_CACHE.size < 4096) PAIR_CACHE.set(ck, hit); }
    return hit;
  }
  return classifyPairUncached(amountType, desc);
}
function classifyPairUncached(amountType, desc) {
  const t = norm(amountType), d = norm(desc); const e = DESC.get(d);
  const typeKnown = TYPES.has(t), descKnown = !!e;
  const pairSeen = !!e && (e.types.has(t) || e.uncertain.has(t));
  const noTypeEvidence = !!e && e.types.size === 0 && e.uncertain.size === 0; // description seen without any amount-type recorded
  const suppKnown = SUPP.has(t.replace(/\s/g, '') + '|' + d.replace(/\s/g, ''));
  const known = suppKnown || (descKnown && typeKnown && (pairSeen || noTypeEvidence));
  if (!known) return { cls: HELD_UNKNOWN_VALUE, known: false, heldReason: HELD_UNKNOWN_VALUE_TEXT, pairSeen, typeKnown, descKnown, observed: true, authoritative: false };
  return { cls: CLS.get(t.replace(/\s/g, '') + '|' + d.replace(/\s/g, '')) ?? 'observed_other', known: true, heldReason: null, pairSeen, typeKnown, descKnown, observed: true, authoritative: false };
}
/** classifyPair -> class string, or 'HELD_UNKNOWN_VALUE'. */
export const classifyPair = (amountType, desc) => classifyPairDetailed(amountType, desc).cls;
export const isKnownTransactionType = (v) => TX.has(norm(v));
export const OBSERVED_COUNTS = { transactionTypes: TX.size, amountTypes: TYPES.size, amountDescriptions: DESC.size };
