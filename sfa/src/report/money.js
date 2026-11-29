// Integer minor-unit money (ARCHITECTURE-V2 2.11). This is arithmetic, not a fee rule:
// the exponent table is ISO 4217 minor units and nothing here decides what a fee should be.
const ZERO = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export function exponentOf(currency) {
  const c = String(currency ?? '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return 2;
  if (ZERO.has(c)) return 0;
  if (THREE.has(c)) return 3;
  return 2;
}
export function isCurrency(c) { return /^[A-Z]{3}$/.test(String(c ?? '').toUpperCase()); }

/** Major units -> integer minor units, via the decimal string, so no float drift is added. */
export function toMinor(amount, currency) {
  const e = exponentOf(currency);
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const s = n.toFixed(e);
  const neg = s.startsWith('-');
  const [i, f = ''] = (neg ? s.slice(1) : s).split('.');
  const digits = (i || '0') + f.padEnd(e, '0');
  const v = Number(digits);
  if (!Number.isSafeInteger(v)) return null;
  return neg ? -v : v;
}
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
export const moneyText = (minor, currency) => (minor == null ? '' : `${groupMinor(minor, currency)} ${String(currency ?? '').toUpperCase()}`.trim());
