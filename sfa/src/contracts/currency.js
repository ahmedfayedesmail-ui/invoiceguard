// Money helpers. No FX, no conversion, no sum across currencies. Sums are done in integer minor units.
// Exponents are ISO 4217 facts, not fee rules. Default 2.
// ISO 4217 minor-unit exponents. This is the ONE table; src/report and every other module import it from here.
const Z = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
const T = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
export const CURRENCY_EXPONENT = Object.freeze({ ...Object.fromEntries(Z.map((k) => [k, 0])), ...Object.fromEntries(T.map((k) => [k, 3])) });
export const exponentOf = (cur) => CURRENCY_EXPONENT[String(cur ?? '').toUpperCase()] ?? 2;
export const toMinor = (v, cur) => Math.round(Number(v) * 10 ** exponentOf(cur));
export const fromMinor = (m, cur) => m / 10 ** exponentOf(cur);
/** Sums amounts of ONE currency. Throws if given rows of different currencies. */
export function sumMinor(items) {
  let cur = null, total = 0;
  for (const { money, currency } of items) { if (money == null) continue; if (cur == null) cur = currency; else if (cur !== currency) throw new Error('sumMinor: mixed currencies'); total += toMinor(money, currency); }
  return { currency: cur, minor: total, money: cur == null ? 0 : fromMinor(total, cur) };
}
