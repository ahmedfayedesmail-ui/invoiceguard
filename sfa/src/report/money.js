// Integer minor-unit money (ARCHITECTURE-V2 2.11). This is arithmetic, not a fee rule:
// the exponent table is ISO 4217 minor units and nothing here decides what a fee should be.
import { exponentOf, toMinor } from '../contracts/currency.js';
export { exponentOf, toMinor };
/** THE one place that decides what a currency is: a string of exactly three letters, any case, folded to upper case; anything else (padded, longer, an array, a number) is null.
 *  test/contracts/currency-one-owner.test.js fails if another currency regex appears in src/report, src/office or src/gate. Padded values are refused, not trimmed. */
export const normCurrency = (c) => (typeof c === 'string' && /^[A-Za-z]{3}$/.test(c) ? c.toUpperCase() : null);
export function isCurrency(c) { return normCurrency(c) !== null; }

export function fromMinor(minor, currency) {
  const e = exponentOf(currency);
  return minor / 10 ** e;
}
/** Exact decimal string, no grouping: the machine-readable form used in CSV. */
export function formatMinor(minor, currency) {
  const e = exponentOf(currency);
  if (minor == null || !Number.isSafeInteger(minor)) return '';
  const neg = minor < 0;
  const a = Math.abs(minor);
  const s = e ? String(a).padStart(e + 1, '0') : String(a);
  const body = e ? s.slice(0, -e) + '.' + s.slice(-e) : s;
  return (neg ? '-' : '') + body;
}
/** Same value with thousands separators, for the human-readable report. Deterministic, no Intl. */
export function groupMinor(minor, currency) {
  const s = formatMinor(minor, currency);
  if (!s) return '';
  const neg = s.startsWith('-');
  const [i, f] = (neg ? s.slice(1) : s).split('.');
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + g + (f != null ? '.' + f : '');
}
export function sumMinor(list) {
  let t = 0;
  for (const x of list) { if (!Number.isSafeInteger(x)) return null; t += x; if (!Number.isSafeInteger(t)) return null; }
  return t;
}
/** THE formatter for a major-unit amount shown to a person: ISO exponent, exact decimal string, sign kept, no float display. An amount that is not a number or cannot be held exactly reads as such, never as a rounded figure. */
export const amountText = (n, currency) => { const m = typeof n === 'number' ? toMinor(n, currency) : null; return m == null ? 'an amount that could not be read' : formatMinor(m, currency); };
/** A figure this tool COMPUTED (a sum of rows, a difference) shown to a person: float noise from the arithmetic is rounded to the currency's minor unit first, then the one formatter prints it. Never use it for a figure the file or a person stated: that goes through amountText, which refuses digits it cannot show exactly. */
export const sumText = (n, currency) => { if (typeof n !== 'number' || !Number.isFinite(n)) return amountText(n, currency); const k = 10 ** exponentOf(currency); const r = Math.round(Math.abs(n) * k) / k; return amountText(n < 0 && r !== 0 ? -r : r, currency); };
export const moneyText = (minor, currency) => (minor == null ? '' : `${groupMinor(minor, currency)} ${String(currency ?? '').toUpperCase()}`.trim());
const SYMBOL = { EUR: '\u20ac', USD: '$', GBP: '\u00a3', EGP: 'E\u00a3', SAR: 'SAR ', AED: 'AED ', JPY: '\u00a5' };
/** A money figure as a person reads it: grouped thousands, the currency's own symbol, exact minor units, and never a rounded
 *  figure for something that could not be held exactly. This is the display form; formatMinor stays the machine form. */
export const moneyDisplay = (minor, currency) => {
  const s = groupMinor(minor, currency);
  if (!s) return 'an amount that could not be read';
  const c = String(currency ?? '').toUpperCase();
  return (SYMBOL[c] ?? (c ? c + ' ' : '')) + s;
};

// Fail-closed totals (NS, Round 6): a total that cannot be held exactly keeps no number at all.
// One consistent representation: { minor: null, count: n, unsafe: true }, money null, never a
// rounded float, never formatted as zero, never entering a sign-off amount or a money rank.
/** The one sentence for a total that cannot be held exactly. UI and exports print it verbatim. */
export const UNSAFE_TOTAL_TEXT = 'Total unavailable: exceeds exact numeric range';
/** A bucket (or gate cell) that keeps no exact number: flagged, or carrying no safe-integer minor. */
export const isUnsafeBucket = (b) => b != null && typeof b === 'object' && (b.unsafe === true || !Number.isSafeInteger(b.minor));
/**
 * Add one minor-unit figure to a { minor, count } bucket. The count grows with every figure the
 * bucket stands for. The moment an input is not an exact safe integer, or the running sum would
 * cross the safe range in either direction, the bucket keeps no number: minor null, unsafe true.
 */
export function addToBucket(bucket, minor) {
  bucket.count = (bucket.count ?? 0) + 1;
  if (isUnsafeBucket(bucket) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(bucket.minor + minor)) { bucket.minor = null; bucket.unsafe = true; return bucket; }
  bucket.minor += minor;
  return bucket;
}
/** Gate cell shape ({ money, minor, count } in that key order). An unsafe minor becomes nulls plus unsafe: true, never a rounded money. */
export function bucketCell(minor, count, currency) {
  return Number.isSafeInteger(minor) ? { money: fromMinor(minor, currency), minor, count } : { money: null, minor: null, count, unsafe: true };
}
/** Text for a total cell: the unavailable sentence, else the exact grouped figure. */
export function totalText(bucket, currency) {
  return isUnsafeBucket(bucket) ? UNSAFE_TOTAL_TEXT : moneyText(bucket?.minor ?? 0, currency);
}
