// src/core/currency.js
// Lifecycle-aware ISO-4217 registry with explicit provenance.
//
// Two gates, reported separately and never merged:
//   verifyInternal()       structural integrity of this table
//   verifyOfficialSource() FAIL_CLOSED until a human pins the real published list hash
//
// This table is a SEED. It is not a complete ISO-4217 registry and says so in
// REGISTRY.coverage. Nothing in the platform may describe it as authoritative.
 
import { createHash } from 'node:crypto';
 
export class CurrencyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'CurrencyError';
    this.code = code;
    this.details = details;
  }
}
const fail = (code, message, details) => { throw new CurrencyError(code, message, details); };
 
// code, exponent, name, from (inclusive), to (exclusive, null = still current), successor
const SEED = [
  ['EUR', 2, 'Euro', '1999-01-01', null, null],
  ['USD', 2, 'US Dollar', null, null, null],
  ['GBP', 2, 'Pound Sterling', null, null, null],
  ['CHF', 2, 'Swiss Franc', null, null, null],
  ['SEK', 2, 'Swedish Krona', null, null, null],
  ['NOK', 2, 'Norwegian Krone', null, null, null],
  ['DKK', 2, 'Danish Krone', null, null, null],
  ['PLN', 2, 'Zloty', null, null, null],
  ['CZK', 2, 'Czech Koruna', null, null, null],
  ['HUF', 2, 'Forint', null, null, null],
  ['RON', 2, 'Romanian Leu', null, null, null],
  ['BGN', 2, 'Bulgarian Lev', null, null, null],
  ['TRY', 2, 'Turkish Lira', null, null, null],
  ['CAD', 2, 'Canadian Dollar', null, null, null],
  ['AUD', 2, 'Australian Dollar', null, null, null],
  ['NZD', 2, 'New Zealand Dollar', null, null, null],
  ['MXN', 2, 'Mexican Peso', null, null, null],
  ['BRL', 2, 'Brazilian Real', null, null, null],
  ['INR', 2, 'Indian Rupee', null, null, null],
  ['CNY', 2, 'Yuan Renminbi', null, null, null],
  ['SGD', 2, 'Singapore Dollar', null, null, null],
  ['HKD', 2, 'Hong Kong Dollar', null, null, null],
  ['ZAR', 2, 'Rand', null, null, null],
  ['AED', 2, 'UAE Dirham', null, null, null],
  ['SAR', 2, 'Saudi Riyal', null, null, null],
  ['EGP', 2, 'Egyptian Pound', null, null, null],
  ['MAD', 2, 'Moroccan Dirham', null, null, null],
  // zero-decimal
  ['JPY', 0, 'Yen', null, null, null],
  ['KRW', 0, 'Won', null, null, null],
  ['ISK', 0, 'Iceland Krona', null, null, null],
  ['CLP', 0, 'Chilean Peso', null, null, null],
  ['VND', 0, 'Dong', null, null, null],
  ['XAF', 0, 'CFA Franc BEAC', null, null, null],
  ['XOF', 0, 'CFA Franc BCEAO', null, null, null],
  ['XPF', 0, 'CFP Franc', null, null, null],
  ['RWF', 0, 'Rwanda Franc', null, null, null],
  ['UGX', 0, 'Uganda Shilling', null, null, null],
  ['PYG', 0, 'Guarani', null, null, null],
  ['DJF', 0, 'Djibouti Franc', null, null, null],
  ['GNF', 0, 'Guinean Franc', null, null, null],
  ['KMF', 0, 'Comorian Franc', null, null, null],
  ['BIF', 0, 'Burundi Franc', null, null, null],
  ['VUV', 0, 'Vatu', null, null, null],
  // three-decimal
  ['KWD', 3, 'Kuwaiti Dinar', null, null, null],
  ['BHD', 3, 'Bahraini Dinar', null, null, null],
  ['OMR', 3, 'Rial Omani', null, null, null],
  ['JOD', 3, 'Jordanian Dinar', null, null, null],
  ['TND', 3, 'Tunisian Dinar', null, null, null],
  ['LYD', 3, 'Libyan Dinar', null, null, null],
  ['IQD', 3, 'Iraqi Dinar', null, null, null],
  // four-decimal fund code
  ['CLF', 4, 'Unidad de Fomento', null, null, null],
  // withdrawn, euro adoption dates
  ['HRK', 2, 'Kuna', null, '2023-01-01', 'EUR'],
  ['LTL', 2, 'Lithuanian Litas', null, '2015-01-01', 'EUR'],
  ['LVL', 2, 'Latvian Lats', null, '2014-01-01', 'EUR'],
  ['EEK', 2, 'Kroon', null, '2011-01-01', 'EUR'],
  ['SKK', 2, 'Slovak Koruna', null, '2009-01-01', 'EUR'],
  ['MTL', 2, 'Maltese Lira', null, '2008-01-01', 'EUR'],
  ['CYP', 2, 'Cyprus Pound', null, '2008-01-01', 'EUR'],
  ['SIT', 2, 'Tolar', null, '2007-01-01', 'EUR']
];
 
const ENTRIES = Object.freeze(SEED.map(([code, exponent, name, from, to, successor]) =>
  Object.freeze({
    code, exponent, name,
    effectiveFrom: from, effectiveTo: to,
    successor,
    status: to ? 'withdrawn' : 'current',
    confidence: 'seed-unverified'
  })
));
 
const BY_CODE = new Map(ENTRIES.map((e) => [e.code, e]));
 
export const REGISTRY = Object.freeze({
  schema: 'invoiceguard.currency-registry.v1',
  version: '0.2.0-seed',
  compiledAt: '2026-12-08',
  coverage: 'partial-seed',
  authoritative: false,
  entryCount: ENTRIES.length,
  declaration:
    'This is a seed table of ' + ENTRIES.length + ' currencies compiled for engineering. ' +
    'It is not a complete or verified ISO-4217 registry, and no part of the product may present it as one.',
  officialSource: Object.freeze({
    authority: 'SIX Group, ISO 4217 Maintenance Agency',
    listName: 'List One: Currency, fund and precious metal codes',
    sha256: null,
    publishedDate: null,
    pinnedBy: null,
    howToPin:
      'Download the official published list, compute its SHA-256, and set sha256, publishedDate and pinnedBy here in one reviewed commit.'
  })
});
 
export function normaliseCurrency(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(code)) {
    fail('CURRENCY_INVALID', 'A currency must be a three-letter code, got ' + JSON.stringify(value) + '.', { value });
  }
  return code;
}
 
export function isKnown(value) {
  try { return BY_CODE.has(normaliseCurrency(value)); } catch { return false; }
}
 
export function entryOf(value) {
  const code = normaliseCurrency(value);
  const entry = BY_CODE.get(code);
  if (!entry) fail('CURRENCY_UNKNOWN', 'Currency ' + code + ' is not in the seed registry.', { code });
  return entry;
}
 
export function exponentOf(value) {
  return entryOf(value).exponent;
}
 
export function listCurrencies() {
  return ENTRIES.map((e) => ({ ...e }));
}
 
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;
const NAIVE_DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;

/**
 * Validate and normalise an instant.
 * - Accepts Date instances, explicit-timezone ISO-8601 timestamps (Z or ±HH:MM),
 *   or YYYY-MM-DD date-only strings (interpreted deterministically as UTC midnight).
 * - Rejects timezone-naive date-time strings (DATE_TIMEZONE_REQUIRED) unless an explicit
 *   deterministic sourceTimezoneOffset (e.g. 'Z' or '+02:00') is supplied.
 */
export function instantOf(value, field = 'date', { sourceTimezoneOffset = null } = {}) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) fail('DATE_INVALID', 'The ' + field + ' is not a valid date.', { field });
    return new Date(value.getTime());
  }
  if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    if (DATE_ONLY_RE.test(raw)) {
      const ms = Date.parse(raw + 'T00:00:00.000Z');
      if (Number.isNaN(ms)) fail('DATE_INVALID', 'The ' + field + ' "' + value + '" cannot be read as a date.', { field, value });
      return new Date(ms);
    }
    if (NAIVE_DATETIME_RE.test(raw)) {
      if (typeof sourceTimezoneOffset === 'string' && /^(?:Z|[+-]\d{2}:\d{2})$/i.test(sourceTimezoneOffset.trim())) {
        const ms = Date.parse(raw.replace(' ', 'T') + sourceTimezoneOffset.trim());
        if (Number.isNaN(ms)) fail('DATE_INVALID', 'The ' + field + ' "' + value + '" cannot be read as a date.', { field, value });
        return new Date(ms);
      }
      fail('DATE_TIMEZONE_REQUIRED', 'The ' + field + ' "' + value + '" is missing an explicit timezone offset (use Z or ±HH:MM).', { field, value });
    }
    if (!ISO_WITH_TZ_RE.test(raw)) {
      fail('DATE_INVALID', 'The ' + field + ' "' + value + '" cannot be read as an ISO-8601 date with explicit timezone.', { field, value });
    }
    const ms = Date.parse(raw.replace(' ', 'T'));
    if (Number.isNaN(ms)) fail('DATE_INVALID', 'The ' + field + ' "' + value + '" cannot be read as a date.', { field, value });
    return new Date(ms);
  }
  fail('DATE_MISSING', 'A ' + field + ' is required.', { field });
}
 
/** Lifecycle status of a currency at an instant. */
export function statusAt(value, when = new Date()) {
  const code = normaliseCurrency(value);
  const entry = BY_CODE.get(code);
  const at = instantOf(when, 'reference date');
  if (!entry) return { code, status: 'UNKNOWN', at: at.toISOString(), reason: 'not present in the seed registry' };
  if (entry.effectiveFrom && at < instantOf(entry.effectiveFrom, 'effectiveFrom')) {
    return { code, status: 'NOT_YET_VALID', at: at.toISOString(), effectiveFrom: entry.effectiveFrom };
  }
  if (entry.effectiveTo && at >= instantOf(entry.effectiveTo, 'effectiveTo')) {
    return { code, status: 'WITHDRAWN', at: at.toISOString(), effectiveTo: entry.effectiveTo, successor: entry.successor };
  }
  return { code, status: 'ACTIVE', at: at.toISOString(), exponent: entry.exponent };
}
 
export function assertUsableAt(value, when = new Date()) {
  const s = statusAt(value, when);
  if (s.status !== 'ACTIVE') {
    fail('CURRENCY_NOT_USABLE',
      s.code + ' was ' + s.status.toLowerCase().replace(/_/g, ' ') + ' on ' + s.at + '.',
      s);
  }
  return s;
}
 
export function verifyInternal() {
  const problems = [];
  const seen = new Set();
  for (const e of ENTRIES) {
    if (!/^[A-Z]{3}$/.test(e.code)) problems.push('invalid code ' + e.code);
    if (seen.has(e.code)) problems.push('duplicate code ' + e.code);
    seen.add(e.code);
    if (![0, 2, 3, 4].includes(e.exponent)) problems.push(e.code + ' has an unexpected exponent ' + e.exponent);
    try {
      const from = e.effectiveFrom ? instantOf(e.effectiveFrom, 'effectiveFrom') : null;
      const to = e.effectiveTo ? instantOf(e.effectiveTo, 'effectiveTo') : null;
      if (from && to && to <= from) problems.push(e.code + ' ends before it begins');
    } catch (err) {
      problems.push(e.code + ' has an unreadable lifecycle date: ' + err.message);
    }
    if (e.status === 'withdrawn' && !e.effectiveTo) problems.push(e.code + ' is withdrawn with no end date');
    if (e.status === 'current' && e.effectiveTo) problems.push(e.code + ' is current with an end date');
  }
  return { gate: 'internal', status: problems.length ? 'FAIL' : 'PASS', checked: ENTRIES.length, problems };
}
 
/** The official gate. FAIL_CLOSED while no real list hash is pinned. No synthetic hash is ever substituted. */
export function verifyOfficialSource(listBytes = null) {
  const pin = REGISTRY.officialSource;
  if (!pin.sha256) {
    return {
      gate: 'official-iso4217',
      status: 'FAIL_CLOSED',
      reason: 'No official ISO-4217 list hash is pinned in this build.',
      unblock: pin.howToPin
    };
  }
  if (!listBytes) {
    return { gate: 'official-iso4217', status: 'UNVERIFIED_THIS_RUN', reason: 'A pin exists but no list was supplied to compare.' };
  }
  const actual = createHash('sha256').update(listBytes).digest('hex');
  return actual === pin.sha256
    ? { gate: 'official-iso4217', status: 'PASS', sha256: actual, publishedDate: pin.publishedDate }
    : { gate: 'official-iso4217', status: 'FAIL', expected: pin.sha256, actual };
}
 
export function registryTrust(listBytes = null) {
  return {
    generatedAt: new Date().toISOString(),
    registry: REGISTRY,
    internal: verifyInternal(),
    official: verifyOfficialSource(listBytes),
    statement:
      'Internal structure is checked by this build. Official ISO-4217 correctness is NOT established until a published list hash is pinned.'
  };
}
