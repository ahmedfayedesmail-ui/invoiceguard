// InvoiceGuard Global Platform — Core Platform Contracts, Isolation Guards & Exact BigInt Money
// Pure isomorphic ES2022+ module (zero node:* imports, zero floating-point money math).

export const PLATFORM_VERSION = '0.2.0-foundation-unverified';

export const IMPLEMENTATION_STATUS = Object.freeze({
  IMPLEMENTED: 'IMPLEMENTED',
  PARTIAL: 'PARTIAL',
  DESIGNED_NOT_IMPLEMENTED: 'DESIGNED_NOT_IMPLEMENTED',
  DEFERRED: 'DEFERRED',
});

export const PROCESSING_MODE = Object.freeze({
  LOCAL_ZERO_EGRESS: 'LOCAL_ZERO_EGRESS',
  PRIVATE_TENANT_SERVER: 'PRIVATE_TENANT_SERVER',
  HYBRID_AUTHORIZED_CONNECTOR: 'HYBRID_AUTHORIZED_CONNECTOR',
});

// Strict separation across financial truth lifecycle — never pool potential/exposure into confirmed cash.
export const FINANCIAL_VALUE_STATE = Object.freeze({
  ESTIMATED_EXPOSURE: 'ESTIMATED_EXPOSURE',
  CANDIDATE_OPPORTUNITY: 'CANDIDATE_OPPORTUNITY',
  VERIFIED_VALUE: 'VERIFIED_VALUE',
  APPROVED_FOR_ACTION: 'APPROVED_FOR_ACTION',
  SUBMITTED_CLAIM: 'SUBMITTED_CLAIM',
  ACKNOWLEDGED_AMOUNT: 'ACKNOWLEDGED_AMOUNT',
  BANK_CONFIRMED_CASH: 'BANK_CONFIRMED_CASH',
  NON_CASH_SETTLEMENT: 'NON_CASH_SETTLEMENT',
  PREVENTED_LOSS: 'PREVENTED_LOSS',
  REALIZED_OPERATIONAL_SAVINGS: 'REALIZED_OPERATIONAL_SAVINGS',
});

export const CONFIDENCE_LEVEL = Object.freeze({
  HIGH_DETERMINISTIC: 'HIGH_DETERMINISTIC',
  MEDIUM_CORRELATED: 'MEDIUM_CORRELATED',
  LOW_HEURISTIC: 'LOW_HEURISTIC',
  AMBIGUOUS_REQUIRES_REVIEW: 'AMBIGUOUS_REQUIRES_REVIEW',
});

export const ISO_CURRENCY_DECIMALS = Object.freeze({
  // 0 decimal currencies
  JPY: 0,
  KRW: 0,
  VND: 0,
  // 2 decimal currencies
  EUR: 2,
  USD: 2,
  GBP: 2,
  PLN: 2,
  CHF: 2,
  SEK: 2,
  NOK: 2,
  DKK: 2,
  CZK: 2,
  HUF: 2,
  RON: 2,
  BGN: 2,
  BRL: 2,
  MXN: 2,
  CAD: 2,
  AUD: 2,
  NZD: 2,
  SGD: 2,
  AED: 2,
  SAR: 2,
  // 3 decimal currencies
  BHD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
  JOD: 3,
  IQD: 3,
  // 4 decimal currencies
  CLF: 4,
  UYW: 4,
});

const REALIZED_STATES = new Set([
  FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
  FINANCIAL_VALUE_STATE.NON_CASH_SETTLEMENT,
  FINANCIAL_VALUE_STATE.PREVENTED_LOSS,
  FINANCIAL_VALUE_STATE.REALIZED_OPERATIONAL_SAVINGS,
]);

const ACTIONABLE_VERIFIED_STATES = new Set([
  FINANCIAL_VALUE_STATE.VERIFIED_VALUE,
  FINANCIAL_VALUE_STATE.APPROVED_FOR_ACTION,
  FINANCIAL_VALUE_STATE.SUBMITTED_CLAIM,
  FINANCIAL_VALUE_STATE.ACKNOWLEDGED_AMOUNT,
]);

export function isRealizedState(state) {
  return REALIZED_STATES.has(state);
}

export function isActionableVerifiedState(state) {
  return ACTIONABLE_VERIFIED_STATES.has(state);
}

export function isCandidateOrExposureState(state) {
  return (
    state === FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE ||
    state === FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY
  );
}

export function getCurrencyDecimals(currency) {
  const code = String(currency ?? '').trim().toUpperCase();
  if (!code || !(code in ISO_CURRENCY_DECIMALS)) {
    const err = new Error(`ERR_UNKNOWN_CURRENCY_PRECISION: unsupported ISO-4217 currency "${currency}"`);
    err.code = 'ERR_UNKNOWN_CURRENCY_PRECISION';
    throw err;
  }
  return ISO_CURRENCY_DECIMALS[code];
}

export function normalizeCurrency(currency) {
  const code = String(currency ?? '').trim().toUpperCase();
  getCurrencyDecimals(code);
  return code;
}

/**
 * Strict integer-minor-unit parser using BigInt (zero binary float rounding).
 * Accepts signed decimal text matching the requested profile:
 * - 'STRICT_ISO_DOT': e.g. "1234.56", "-50.00", "1234"
 * - 'SPANISH_COMMA' / 'EUROPEAN_COMMA': e.g. "1.234,56" or "1234,56"
 * - 'AUTO': accepts unambiguous '.' decimal (unless thousands ambiguity like '1.234') or explicit ',dd' European decimal.
 */
export function parseMoneyToMinor(raw, currency = 'EUR', decimalProfile = 'STRICT_ISO_DOT') {
  const decimals = getCurrencyDecimals(currency);
  if (typeof raw === 'bigint') return raw;
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) {
    const err = new Error('ERR_EMPTY_MONEY_VALUE');
    err.code = 'ERR_EMPTY_MONEY_VALUE';
    throw err;
  }

  let normalized = s.replace(/[€$£]/g, '');
  const signMatch = /^([+-])(.*)$/.exec(normalized);
  const sign = signMatch ? (signMatch[1] === '-' ? -1n : 1n) : 1n;
  normalized = signMatch ? signMatch[2] : normalized;

  if (decimalProfile === 'SPANISH_COMMA' || decimalProfile === 'EUROPEAN_COMMA') {
    if (!/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(normalized) && !/^\d+(,\d+)?$/.test(normalized)) {
      const err = new Error(`ERR_INVALID_MONEY_FORMAT("${raw}", profile=${decimalProfile})`);
      err.code = 'ERR_INVALID_MONEY_FORMAT';
      throw err;
    }
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (decimalProfile === 'AUTO') {
    if (/^\d+(,\d{1,4})$/.test(normalized) && !normalized.includes('.')) {
      normalized = normalized.replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(normalized)) {
      normalized = normalized.replace(/,/g, '');
    } else if (/^\d+(\.\d+)?$/.test(normalized)) {
      // Reject ambiguous single group dot followed by exactly 3 digits when currency uses 2 decimals unless explicit ISO
      if (/\.\d{3}$/.test(normalized) && decimals === 2) {
        const err = new Error(`ERR_AMBIGUOUS_DECIMAL_SEPARATOR("${raw}")`);
        err.code = 'ERR_AMBIGUOUS_DECIMAL_SEPARATOR';
        throw err;
      }
    } else {
      const err = new Error(`ERR_INVALID_MONEY_FORMAT("${raw}", profile=${decimalProfile})`);
      err.code = 'ERR_INVALID_MONEY_FORMAT';
      throw err;
    }
  } else {
    // STRICT_ISO_DOT
    if (!/^\d+(\.\d+)?$/.test(normalized)) {
      const err = new Error(`ERR_INVALID_MONEY_FORMAT("${raw}", profile=${decimalProfile})`);
      err.code = 'ERR_INVALID_MONEY_FORMAT';
      throw err;
    }
    if (/\.\d{3}$/.test(normalized) && decimals === 2) {
      const err = new Error(`ERR_AMBIGUOUS_DECIMAL_OR_THOUSANDS("${raw}")`);
      err.code = 'ERR_AMBIGUOUS_DECIMAL_OR_THOUSANDS';
      throw err;
    }
  }

  const [wholePart, fracPartRaw = ''] = normalized.split('.');
  if (fracPartRaw.length > decimals) {
    // Check if excess digits are all zeros; otherwise fail closed rather than silently truncating
    const trimmedTrailing = fracPartRaw.slice(decimals);
    if (!/^0*$/.test(trimmedTrailing)) {
      const err = new Error(
        `ERR_MONEY_PRECISION_EXCEEDED("${raw}" exceeds ${decimals} minor units for ${currency})`
      );
      err.code = 'ERR_MONEY_PRECISION_EXCEEDED';
      throw err;
    }
  }
  const paddedFrac = fracPartRaw.slice(0, decimals).padEnd(decimals, '0');
  const scale = 10n ** BigInt(decimals);
  const absMinor = BigInt(wholePart) * scale + (decimals > 0 ? BigInt(paddedFrac || '0') : 0n);
  return sign * absMinor;
}

export function formatMinorToDecimal(minorBigInt, currency = 'EUR') {
  const decimals = getCurrencyDecimals(currency);
  const v = BigInt(minorBigInt ?? 0n);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  if (decimals === 0) return `${neg ? '-' : ''}${abs.toString()}`;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(decimals, '0');
  return `${neg ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatMinorWithCurrency(minorBigInt, currency = 'EUR') {
  const code = normalizeCurrency(currency);
  return `${formatMinorToDecimal(minorBigInt, code)} ${code}`;
}

export function addMinorSameCurrency(a, b) {
  if (!a || !b) {
    const err = new Error('ERR_MISSING_MONEY_OPERAND');
    err.code = 'ERR_MISSING_MONEY_OPERAND';
    throw err;
  }
  const curA = normalizeCurrency(a.currency);
  const curB = normalizeCurrency(b.currency);
  if (curA !== curB) {
    const err = new Error(`ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN(${curA} vs ${curB})`);
    err.code = 'ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN';
    throw err;
  }
  return {
    amountMinor: BigInt(a.amountMinor) + BigInt(b.amountMinor),
    currency: curA,
  };
}

export function createMoneyBucketMap() {
  const buckets = new Map();
  return {
    add(state, currency, minorDelta) {
      if (!Object.values(FINANCIAL_VALUE_STATE).includes(state)) {
        const err = new Error(`ERR_UNKNOWN_FINANCIAL_VALUE_STATE("${state}")`);
        err.code = 'ERR_UNKNOWN_FINANCIAL_VALUE_STATE';
        throw err;
      }
      const code = normalizeCurrency(currency);
      const key = `${state}::${code}`;
      const prev = buckets.get(key) ?? 0n;
      buckets.set(key, prev + BigInt(minorDelta));
    },
    get(state, currency) {
      const code = normalizeCurrency(currency);
      return buckets.get(`${state}::${code}`) ?? 0n;
    },
    entries() {
      const out = [];
      for (const [key, minor] of buckets.entries()) {
        const [financialState, currency] = key.split('::');
        out.push({
          financialState,
          currency,
          amountMinor: minor.toString(),
          formatted: formatMinorWithCurrency(minor, currency),
        });
      }
      out.sort((x, y) =>
        `${x.financialState}:${x.currency}`.localeCompare(`${y.financialState}:${y.currency}`)
      );
      return out;
    },
  };
}

export function createTenantContext({
  tenantId,
  legalEntityId = null,
  jurisdiction = 'ES',
  baseCurrency = 'EUR',
  processingMode = PROCESSING_MODE.LOCAL_ZERO_EGRESS,
  consentGranted = false,
  consentTimestamp = null,
  externalAiAuthorized = false,
  decimalProfile = 'AUTO',
  dateOrder = 'ISO',
  observationCutoffDate = null,
  actor = 'local_analyst',
} = {}) {
  const cleanTenant = String(tenantId ?? '').trim();
  if (!cleanTenant) {
    const err = new Error('ERR_TENANT_ID_REQUIRED');
    err.code = 'ERR_TENANT_ID_REQUIRED';
    throw err;
  }
  return Object.freeze({
    tenantId: cleanTenant,
    legalEntityId: legalEntityId ? String(legalEntityId).trim() : null,
    jurisdiction: String(jurisdiction || 'GLOBAL').trim().toUpperCase(),
    baseCurrency: normalizeCurrency(baseCurrency),
    processingMode,
    consentGranted: Boolean(consentGranted),
    consentTimestamp: consentTimestamp || (consentGranted ? new Date().toISOString() : null),
    externalAiAuthorized: Boolean(externalAiAuthorized),
    decimalProfile,
    dateOrder,
    observationCutoffDate: observationCutoffDate || new Date().toISOString().slice(0, 10),
    actor: String(actor || 'local_analyst'),
  });
}

export function assertTenantIsolation(expectedTenantId, recordTenantId, recordLabel = 'record') {
  if (!expectedTenantId || !recordTenantId || String(expectedTenantId) !== String(recordTenantId)) {
    const err = new Error(
      `ERR_CROSS_TENANT_ISOLATION_VIOLATION: "${recordLabel}" tenant "${recordTenantId}" does not match active tenant "${expectedTenantId}"`
    );
    err.code = 'ERR_CROSS_TENANT_ISOLATION_VIOLATION';
    throw err;
  }
}

export function assertDataConsent(tenantContext) {
  if (!tenantContext || tenantContext.consentGranted !== true) {
    const err = new Error('ERR_EXPLICIT_CONSENT_REQUIRED: Customer data processing refused without explicit consent');
    err.code = 'ERR_EXPLICIT_CONSENT_REQUIRED';
    throw err;
  }
}

export function assertExternalAiAuthorized(tenantContext) {
  if (!tenantContext || tenantContext.externalAiAuthorized !== true) {
    const err = new Error(
      'ERR_EXTERNAL_AI_DISABLED_BY_DEFAULT: External AI transmission requires explicit customer authorization'
    );
    err.code = 'ERR_EXTERNAL_AI_DISABLED_BY_DEFAULT';
    throw err;
  }
}
