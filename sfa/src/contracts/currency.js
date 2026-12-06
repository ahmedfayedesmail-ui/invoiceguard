// Money helpers. No FX, no conversion, no sum across currencies. Sums are done in integer minor units.
// Exponents are ISO 4217 facts, not fee rules. Default 2.
// ISO 4217 minor-unit exponents. This is the ONE table; src/report and every other module import it from here.
import { isKnownCurrency } from '../data/iso4217.js';
const Z = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
const T = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
export const CURRENCY_EXPONENT = Object.freeze({ ...Object.fromEntries(Z.map((k) => [k, 0])), ...Object.fromEntries(T.map((k) => [k, 3])) });
export const exponentOf = (cur) => CURRENCY_EXPONENT[String(cur ?? '').toUpperCase()] ?? 2;
/**
 * The exponent, or null when the code is not an assigned ISO 4217 currency. Use this at every boundary that accepts a
 * currency from outside the tool: an unknown code must refuse, never default to two decimals. exponentOf keeps its ISO
 * default because forty call sites assume a number, and changing it under them would turn a refusal into a silent
 * 10 ** null === 1. Moving those call sites onto this function is a separate, auditable change.
 */
export const exponentOrNull = (cur) => (isKnownCurrency(cur) ? exponentOf(cur) : null);
/**
 * Major units -> integer minor units, exactly, or null. A figure with more decimal places than its currency has is NOT exact in minor units, so it is
 * refused (null) and never rounded: rounding would change the person's money without saying so. Only float noise from arithmetic is accepted (a value within
 * a few ulps of a whole minor unit, such as 0.1 + 0.2). A string must be plain decimal digits as written; '', null, booleans, hex and spaces are refused.
 */
export const toMinor = (v, cur) => {
  const e = exponentOf(cur);
  // The digits are read as written, with no float arithmetic and no toFixed. A number is written by its shortest exact decimal form; one that needs
  // exponent notation (1e-7, 1e21) or more decimals than the currency has (including a float artefact such as 0.1 + 0.2) is not exact in minor units.
  const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v : null;
  if (s == null || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const neg = s[0] === '-'; const [i, f = ''] = (neg ? s.slice(1) : s).split('.');
  if (f.length > e && /[^0]/.test(f.slice(e))) return null;
  const n = Number(i + f.slice(0, e).padEnd(e, '0'));
  if (!Number.isSafeInteger(n)) return null;
  return n === 0 ? 0 : neg ? -n : n;
};
export const fromMinor = (m, cur) => m / 10 ** exponentOf(cur);
/** Sums amounts of ONE currency. Throws if given rows of different currencies. */
export function sumMinor(items) {
  let cur = null, total = 0;
  for (const { money, currency } of items) { if (money == null) continue; if (cur == null) cur = currency; else if (cur !== currency) throw new Error('sumMinor: mixed currencies'); const m = toMinor(money, currency); if (m == null || total == null || !Number.isSafeInteger(total + m)) total = null; else total += m; }
  return { currency: cur, minor: total, money: cur == null || total == null ? null : fromMinor(total, cur) };
}
