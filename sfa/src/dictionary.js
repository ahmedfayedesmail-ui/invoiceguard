// Line dictionary. UNOFFICIAL: Amazon publishes no list of amount-type / amount-description values.
// These names were seen in third-party guides . The engine uses them only to
// recognise lines; anything else is listed as unclassified, never guessed. Replace this table, do not edit the engine.
export const DICTIONARY_SOURCE = 'Unofficial: fee and amount names collected from third-party seller guides. Amazon does not publish the full list, so a name not in it is shown as unclassified, never guessed. Last reviewed 2026-11-28.';
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const KNOWN = {
  principal: { cls: 'item_price' },
  commission: { cls: 'referral_fee' },
  refundcommission: { cls: 'referral_fee' },
  fbaperunitfulfillmentfee: { cls: 'fba_fee' },
  fbaweightbasedfee: { cls: 'fba_fee' },
  fbaperorderfulfillmentfee: { cls: 'fba_fee' },
  shippingcharge: { cls: 'shipping' },
  tax: { cls: 'tax' },
  promotion: { cls: 'promotion' },
};
export function classify(amountType, desc) {
  const d = norm(desc), t = norm(amountType);
  if (Object.hasOwn(KNOWN, d)) return KNOWN[d].cls; // own keys only: file text like 'constructor' must not hit the prototype (S-4)
  if (/^fba/.test(d)) return 'fba_fee'; // pattern: any FBA-prefixed fee line is treated as an FBA fee line
  if (d === '' && t === '') return 'unclassified';
  return 'unclassified';
}
export const isOtherLike = (desc) => /^(other|miscellaneous|misc|adjustment|other[-_ ]?transaction)/i.test(String(desc || '').trim());
