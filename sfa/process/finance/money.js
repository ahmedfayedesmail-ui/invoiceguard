// Integer money for the finance checks.
//
// Every amount in this directory is an integer count of the currency's minor unit: cents for EUR,
// yen for JPY, fils for KWD. Amounts are read from their decimal text and added as integers, so
// 0.10 + 0.20 is exactly 30 and never 30.000000000000004. No floating point value ever holds money:
// the only division here is done in BigInt, which is exact.
//
// The ISO 4217 exponent table below decides how many decimals a currency has. It is a fact about the
// currency, not a fee rule, and it is the only place in this directory that decides it.

const ZERO_DECIMALS = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMALS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export class MoneyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'MoneyError';
    this.code = code;
    this.details = details;
  }
}

/** Three-letter ISO code, upper-cased. Anything else is refused: a guessed currency would misplace the decimal point. */
export function normaliseCurrency(currency) {
  const c = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(c)) throw new MoneyError('CURRENCY_INVALID', 'Not a three-letter currency code: ' + JSON.stringify(currency ?? null), { currency: currency ?? null });
  return c;
}

export function exponentFor(currency) {
  const c = normaliseCurrency(currency);
  if (ZERO_DECIMALS.has(c)) return 0;
  if (THREE_DECIMALS.has(c)) return 3;
  return 2;
}

export function isMinor(value) {
  return Number.isSafeInteger(value);
}

function assertMinor(value, label) {
  if (!isMinor(value)) throw new MoneyError('AMOUNT_NOT_INTEGER', label + ' must be a whole number of minor units, got ' + JSON.stringify(value ?? null), { label, value: value ?? null });
  return value;
}

const AMOUNT_TEXT = /^([+-]?)(\d*)(?:\.(\d+))?$/;

/**
 * Decimal text -> integer minor units. Strict on purpose: "1,234.56" (a thousands separator), "1e3"
 * and "12.345" for a two-decimal currency are all refused rather than quietly reinterpreted.
 */
export function parseMinor(text, currency) {
  const exp = exponentFor(currency);
  if (typeof text !== 'string') throw new MoneyError('AMOUNT_NOT_TEXT', 'Amounts are read from text, not from numbers: pass the figure as written, e.g. "12.34".', { text: text ?? null });
  const s = text.trim();
  if (s === '') throw new MoneyError('AMOUNT_EMPTY', 'The amount is empty.');
  const m = AMOUNT_TEXT.exec(s);
  if (!m) throw new MoneyError('AMOUNT_UNREADABLE', 'Not a plain decimal amount: ' + JSON.stringify(s), { text: s });
  const [, sign, whole, fraction = ''] = m;
  if (whole === '' && fraction === '') throw new MoneyError('AMOUNT_UNREADABLE', 'Not a plain decimal amount: ' + JSON.stringify(s), { text: s });
  if (fraction.length > exp) throw new MoneyError('AMOUNT_TOO_MANY_DECIMALS', JSON.stringify(s) + ' has more decimals than the currency allows (' + exp + '). Rounding it here would change the amount silently.', { text: s, exponent: exp });
  const digits = whole.replace(/^0+(?=\d)/, '') + fraction.padEnd(exp, '0');
  const value = Number(digits);
  if (!Number.isSafeInteger(value)) throw new MoneyError('AMOUNT_OUT_OF_RANGE', JSON.stringify(s) + ' is too large to hold exactly.', { text: s });
  return sign === '-' ? -value : value;
}

/** Integer minor units -> exact decimal text, e.g. 123456 EUR -> "1234.56". No grouping, no locale. */
export function formatMinor(minor, currency) {
  const exp = exponentFor(currency);
  assertMinor(minor, 'minor');
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const body = exp ? digits.slice(0, -exp) + '.' + digits.slice(-exp) : digits;
  return (neg ? '-' : '') + body;
}

export function addMinor(a, b) {
  assertMinor(a, 'a');
  assertMinor(b, 'b');
  const total = a + b;
  if (!Number.isSafeInteger(total)) throw new MoneyError('AMOUNT_OUT_OF_RANGE', 'The total is too large to hold exactly.');
  return total;
}

export function sumMinor(values) {
  let total = 0;
  for (const v of values) {
    assertMinor(v, 'value');
    total += v;
    if (!Number.isSafeInteger(total)) throw new MoneyError('AMOUNT_OUT_OF_RANGE', 'The total is too large to hold exactly.');
  }
  return total;
}

/**
 * Split one amount into whole minor units across weights so the parts add back to the amount exactly.
 * The largest-remainder method, with ties going to the earlier weight, so the split is deterministic.
 * Used when the records name the invoices a payment covers but not how much goes to each.
 */
export function allocateMinor(totalMinor, weights) {
  assertMinor(totalMinor, 'total');
  if (!Array.isArray(weights) || weights.length === 0) throw new MoneyError('WEIGHTS_EMPTY', 'Splitting an amount needs at least one weight.');
  const w = weights.map((x, i) => {
    if (!Number.isSafeInteger(x) || x < 0) throw new MoneyError('WEIGHT_INVALID', 'Weight ' + i + ' is not a whole number of zero or more.', { index: i, weight: x ?? null });
    return x;
  });
  const totalWeight = w.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) throw new MoneyError('WEIGHTS_ALL_ZERO', 'Every weight is zero, so there is nothing to split by.');
  const abs = Math.abs(totalMinor);
  const A = BigInt(abs);
  const W = BigInt(totalWeight);
  const parts = w.map((x) => Number((A * BigInt(x)) / W));
  const used = parts.reduce((a, b) => a + b, 0);
  const left = abs - used;
  const order = w
    .map((x, i) => ({ i, rest: Number((A * BigInt(x)) % W) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; k < left; k++) parts[order[k].i] += 1;
  const sign = totalMinor < 0 ? -1 : 1;
  return parts.map((p) => sign * p);
}

/** True when every value in the list is a whole number of minor units. Used by the audit gate. */
export function allMinor(values) {
  return values.every(isMinor);
}
