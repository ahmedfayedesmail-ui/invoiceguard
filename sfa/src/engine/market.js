// The one place that turns a settlement marketplace name into a market code. Every consumer (windows, calendar,
// report marketplace and windows) imports this and keeps no table of its own: test/a-engine/market-mapper.test.js fails when a second one appears.
// "Amazon.es (SYNTHETIC)" -> "ES"; "Amazon.com" -> "US"; anything not an Amazon store name -> null. Never guessed, never defaulted.
// ie and com.be are confirmed from the repo's own store lists (src/manual.js, src/oauth.js). Other TLDs are added only when a repo source names them.
// A code here only says which store a name is. It does not say a claim route is verified for that store: that is decided by a loaded pack, not by this table.
export const STORE_CODES = Object.freeze({ com: 'US', 'co.uk': 'UK', uk: 'UK', es: 'ES', de: 'DE', fr: 'FR', it: 'IT', nl: 'NL', se: 'SE', pl: 'PL', be: 'BE', 'com.be': 'BE', ie: 'IE', ca: 'CA', 'com.mx': 'MX', 'com.au': 'AU', 'co.jp': 'JP', in: 'IN', ae: 'AE', sa: 'SA', 'com.tr': 'TR', sg: 'SG', 'com.br': 'BR' });

/** A store name for a code the pipeline read from the file's own rows, derived from the one table above (so the code goes back through marketCode unchanged). */
export const storeNameOf = (code) => { const k = Object.keys(STORE_CODES).find((x) => STORE_CODES[x] === code); return k ? `Amazon.${k}` : null; };

export function marketCode(name) {
  // The whole value must be an Amazon store name (optionally with a leading www. and the synthetic tag). A lookalike, a URL, a longer string or a value with
  // hidden characters is not a store: it maps to null, which has no verified route.
  const m = /^\s*(?:www\.)?amazon\.([a-z.]+?)\s*(?:\(SYNTHETIC\))?\s*$/i.exec(String(name ?? ''));
  if (!m) return null;
  const tld = m[1].toLowerCase().replace(/\.$/, '');
  return Object.prototype.hasOwnProperty.call(STORE_CODES, tld) ? STORE_CODES[tld] : null;
}
