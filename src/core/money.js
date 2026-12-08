// src/core/money.js
// Exact money for the whole platform. One type, one set of rules.
//
// Rules this file enforces and never relaxes:
//   1. A money value is a BigInt count of minor units plus a currency. Nothing else.
//   2. Number is never used for arithmetic. It appears only in toPersist(), behind a bound check.
//   3. Nothing rounds silently. Anything that cannot be represented exactly throws.
//   4. Two currencies never mix without an explicit, evidenced conversion (not implemented here on purpose).
 
import { exponentOf, normaliseCurrency } from './currency.js';
 
export class MoneyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'MoneyError';
    this.code = code;
    this.details = details;
  }
}
const fail = (code, message, details) => { throw new MoneyError(code, message, details); };
 
// node:sqlite returns INTEGER columns as JavaScript numbers, so persistence is bounded even though
// arithmetic is not. Crossing this bound is an error, never a truncation.
export const PERSIST_MAX_MINOR = 9007199254740991n;
export const PERSIST_MIN_MINOR = -9007199254740991n;
 
const DECIMAL = /^([+-]?)(\d{1,30})(?:\.(\d{1,18}))?$/;
const INTEGER = /^([+-]?)(\d{1,30})$/;
 
export function isMoney(value) {
  return !!value && typeof value === 'object' && value.__money === true && typeof value.minor === 'bigint';
}
 
export function money(minor, currency) {
  const cur = normaliseCurrency(currency);
  let m;
  if (typeof minor === 'bigint') m = minor;
  else if (typeof minor === 'string' && INTEGER.test(minor.trim())) m = BigInt(minor.trim());
  else if (typeof minor === 'number') {
    if (!Number.isSafeInteger(minor)) {
      fail('MINOR_NOT_SAFE_INTEGER',
        'A minor-unit amount given as a number must be a safe integer, got ' + String(minor) + '. Pass a BigInt or a string instead.',
        { minor: String(minor) });
    }
    m = BigInt(minor);
  } else {
    fail('MINOR_NOT_INTEGER', 'A minor-unit amount must be a BigInt, an integer string, or a safe integer, got ' + JSON.stringify(minor) + '.', { minor: String(minor) });
  }
  return Object.freeze({ __money: true, minor: m, currency: cur, exponent: exponentOf(cur) });
}
 
export const zero = (currency) => money(0n, currency);
 
/** Parse an unambiguous decimal string. Grouping separators and decimal commas are refused, not guessed. */
export function fromDecimal(input, currency) {
  const cur = normaliseCurrency(currency);
  const exponent = exponentOf(cur);
  if (typeof input !== 'string') {
    fail('AMOUNT_NOT_STRING', 'An amount must be given as a string so no precision is lost before it arrives, got ' + typeof input + '.', { input: String(input) });
  }
  const raw = input.trim();
  const m = DECIMAL.exec(raw);
  if (!m) {
    fail('AMOUNT_UNREADABLE',
      'The amount "' + input + '" is not a plain decimal number. Thousands separators, decimal commas and exponent notation are refused because their meaning is not certain.',
      { input });
  }
  const [, sign, whole, frac = ''] = m;
  if (frac.length > exponent) {
    fail('AMOUNT_TOO_PRECISE',
      'The amount "' + input + '" has ' + frac.length + ' decimal places but ' + cur + ' has ' + exponent + '. Rounding it would change the money, so it is refused.',
      { input, currency: cur, exponent });
  }
  const magnitude = BigInt(whole + frac.padEnd(exponent, '0'));
  return money(sign === '-' ? -magnitude : magnitude, cur);
}
 
export function toDecimal(value) {
  assertMoney(value);
  const negative = value.minor < 0n;
  const digits = (negative ? -value.minor : value.minor).toString().padStart(value.exponent + 1, '0');
  const cut = digits.length - value.exponent;
  const text = value.exponent ? digits.slice(0, cut) + '.' + digits.slice(cut) : digits;
  return (negative ? '-' : '') + text;
}
 
function assertMoney(value, field = 'amount') {
  if (!isMoney(value)) fail('NOT_MONEY', 'The ' + field + ' is not a money value.', { field });
  return value;
}
 
function sameCurrency(a, b, operation) {
  assertMoney(a, 'first amount');
  assertMoney(b, 'second amount');
  if (a.currency !== b.currency) {
    fail('CURRENCY_MISMATCH',
      'Cannot ' + operation + ' ' + a.currency + ' and ' + b.currency + '. A conversion needs a rate with a source and a date, which this engine does not invent.',
      { left: a.currency, right: b.currency });
  }
}
 
export function add(a, b) { sameCurrency(a, b, 'add'); return money(a.minor + b.minor, a.currency); }
export function subtract(a, b) { sameCurrency(a, b, 'subtract'); return money(a.minor - b.minor, a.currency); }
export function negate(a) { assertMoney(a); return money(-a.minor, a.currency); }
export function absolute(a) { assertMoney(a); return money(a.minor < 0n ? -a.minor : a.minor, a.currency); }
export function compare(a, b) { sameCurrency(a, b, 'compare'); return a.minor < b.minor ? -1 : a.minor > b.minor ? 1 : 0; }
export function equals(a, b) { return isMoney(a) && isMoney(b) && a.currency === b.currency && a.minor === b.minor; }
export function isZero(a) { assertMoney(a); return a.minor === 0n; }
export function isNegative(a) { assertMoney(a); return a.minor < 0n; }
export function isPositive(a) { assertMoney(a); return a.minor > 0n; }
export function minOf(a, b) { return compare(a, b) <= 0 ? a : b; }
export function maxOf(a, b) { return compare(a, b) >= 0 ? a : b; }
 
/** Multiply by a whole count (a quantity). Ratios must go through allocate so no remainder is lost. */
export function multiplyByInteger(a, count) {
  assertMoney(a);
  let n;
  if (typeof count === 'bigint') n = count;
  else if (typeof count === 'number' && Number.isSafeInteger(count)) n = BigInt(count);
  else if (typeof count === 'string' && INTEGER.test(count.trim())) n = BigInt(count.trim());
  else fail('FACTOR_NOT_INTEGER', 'A money amount can only be multiplied by a whole number; use allocate for a share.', { count: String(count) });
  return money(a.minor * n, a.currency);
}
 
export function sum(values, currency = null) {
  if (!Array.isArray(values)) fail('SUM_NOT_ARRAY', 'A total needs a list of amounts.');
  if (!values.length) {
    if (!currency) fail('SUM_EMPTY_NO_CURRENCY', 'A total of nothing still needs a currency.');
    return zero(currency);
  }
  const cur = currency ? normaliseCurrency(currency) : values[0].currency;
  let total = zero(cur);
  for (const v of values) total = add(total, v);
  return total;
}
 
/** Group a mixed-currency list. A multi-currency total is never one number. */
export function totalsByCurrency(values) {
  const out = new Map();
  for (const v of values) {
    assertMoney(v);
    out.set(v.currency, out.has(v.currency) ? add(out.get(v.currency), v) : v);
  }
  return out;
}
 
/**
 * Split an amount across whole-number weights with no remainder lost.
 * Largest-remainder method, deterministic tie-break by position. BigInt throughout.
 */
export function allocate(total, weights) {
  assertMoney(total);
  if (!Array.isArray(weights) || weights.length === 0) fail('WEIGHTS_EMPTY', 'A split needs at least one share.');
  const w = weights.map((value, index) => {
    let n;
    if (typeof value === 'bigint') n = value;
    else if (typeof value === 'number' && Number.isSafeInteger(value)) n = BigInt(value);
    else if (typeof value === 'string' && INTEGER.test(value.trim())) n = BigInt(value.trim());
    else fail('WEIGHT_NOT_INTEGER', 'Share ' + (index + 1) + ' is not a whole number.', { index, value: String(value) });
    if (n < 0n) fail('WEIGHT_NEGATIVE', 'Share ' + (index + 1) + ' is negative.', { index });
    return n;
  });
  const totalWeight = w.reduce((a, b) => a + b, 0n);
  if (totalWeight === 0n) fail('WEIGHTS_ALL_ZERO', 'Every share is zero, so the amount cannot be split.');
 
  const negative = total.minor < 0n;
  const magnitude = negative ? -total.minor : total.minor;
  const base = w.map((wi) => (magnitude * wi) / totalWeight);
  let remainder = magnitude - base.reduce((a, b) => a + b, 0n);
 
  const order = w
    .map((wi, index) => ({ index, rest: (magnitude * wi) % totalWeight }))
    .sort((p, q) => (q.rest === p.rest ? p.index - q.index : (q.rest > p.rest ? 1 : -1)));
 
  const out = base.slice();
  for (let k = 0; remainder > 0n; k += 1, remainder -= 1n) out[order[k].index] += 1n;
  return out.map((mi) => money(negative ? -mi : mi, total.currency));
}
 
/** Split proportionally to a list of money weights of the same currency. */
export function allocateByMoney(total, parts) {
  assertMoney(total);
  for (const p of parts) sameCurrency(total, p, 'split');
  return allocate(total, parts.map((p) => (p.minor < 0n ? -p.minor : p.minor)));
}
 
export function assertPersistable(value) {
  assertMoney(value);
  if (value.minor > PERSIST_MAX_MINOR || value.minor < PERSIST_MIN_MINOR) {
    fail('MONEY_NOT_PERSISTABLE',
      'The amount ' + toDecimal(value) + ' ' + value.currency + ' is larger than this database can store exactly. It was not written.',
      { minor: value.minor.toString(), currency: value.currency });
  }
  return value;
}
 
/** The only place a money value becomes a JavaScript number, and only after the bound check. */
export function toPersist(value) {
  assertPersistable(value);
  return { minor: Number(value.minor), currency: value.currency };
}
 
export function fromPersist(minor, currency) {
  if (minor === null || minor === undefined) return null;
  return money(minor, currency);
}
 
export function serialize(value) {
  assertMoney(value);
  return { minor: value.minor.toString(), currency: value.currency, exponent: value.exponent, decimal: toDecimal(value) };
}
 
export function deserialize(spec) {
  if (!spec) return null;
  return money(spec.minor, spec.currency);
}
 
/**
 * Convert a legacy SQLite REAL value. The shortest round-trip string of the float is used, so no
 * rounding can hide here: anything with more decimals than the currency allows, or in exponent
 * notation, is refused and the caller quarantines the row.
 */
export function fromLegacyReal(value, currency) {
  const cur = normaliseCurrency(currency);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('LEGACY_NOT_FINITE', 'The stored value ' + String(value) + ' is not a finite number.', { value: String(value), currency: cur });
  }
  const text = String(value);
  if (!DECIMAL.test(text)) {
    fail('LEGACY_UNREADABLE',
      'The stored value ' + text + ' is not a plain decimal (exponent notation or similar), so it cannot be converted exactly.',
      { value: text, currency: cur });
  }
  try {
    return fromDecimal(text, cur);
  } catch (error) {
    fail('LEGACY_PRECISION_LOSS',
      'The stored value ' + text + ' carries more precision than ' + cur + ' allows, so converting it would change the money.',
      { value: text, currency: cur, cause: error.code });
  }
}
