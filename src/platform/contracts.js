// InvoiceGuard Global Platform — Core Platform Contracts, Isolation Guards & Exact BigInt Money
// Pure isomorphic ES2022+ module (zero node:* imports, zero floating-point money math).

export const PLATFORM_VERSION = '0.2.5-crypto-proof-provisioning-integrity';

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

// Independent legal approval state — strictly distinct from calculation engine output & human approval.
export const LEGAL_APPROVAL_STATE = Object.freeze({
  BLOCKED_PENDING_LEGAL_DECISION: 'BLOCKED_PENDING_LEGAL_DECISION',
  LEGAL_COUNSEL_CLEARED: 'LEGAL_COUNSEL_CLEARED',
  NOT_APPLICABLE_OPERATIONAL: 'NOT_APPLICABLE_OPERATIONAL',
});

// Explicit bank account ownership & authorization states — fail-closed by default.
export const ACCOUNT_AUTHORITY_STATE = Object.freeze({
  USER_ATTESTED: 'USER_ATTESTED',
  DOCUMENT_REFERENCE_SUPPLIED: 'DOCUMENT_REFERENCE_SUPPLIED',
  DOCUMENT_MANUALLY_REVIEWED: 'DOCUMENT_MANUALLY_REVIEWED',
  INDEPENDENTLY_VERIFIED: 'INDEPENDENTLY_VERIFIED',
  NOT_AUTHORIZED: 'NOT_AUTHORIZED',
  ACCOUNT_AUTHORITY_UNVERIFIED: 'ACCOUNT_AUTHORITY_UNVERIFIED',
});

export const ACCOUNT_OWNERSHIP_STATE = ACCOUNT_AUTHORITY_STATE;

// Explicit bank source authenticity states — strictly separate from SHA-256 content integrity.
export const SOURCE_AUTHENTICITY_STATE = Object.freeze({
  USER_SUPPLIED_UNAUTHENTICATED: 'USER_SUPPLIED_UNAUTHENTICATED',
  USER_ATTESTED_BANK_DOCUMENT: 'USER_ATTESTED_BANK_DOCUMENT',
  HUMAN_REVIEWED_BANK_DOCUMENT: 'HUMAN_REVIEWED_BANK_DOCUMENT',
  BANK_ORIGIN_AUTHENTICATED: 'BANK_ORIGIN_AUTHENTICATED',
  AUTHENTICITY_INVALIDATED: 'AUTHENTICITY_INVALIDATED',
});

export const TRUSTED_ACCOUNT_VERIFICATION_PROVIDERS = new Set([
  'OPEN_BANKING_AIS',
  'SIGNED_BANK_CERTIFICATE',
  'MICRO_DEPOSIT_VERIFIED',
  'EBICS_OWNERSHIP_PROOF',
  'PROVISIONED_TENANT_CONFIG',
]);

export const TRUSTED_BANK_ORIGIN_CHANNELS = new Set([
  'PSD2_AIS',
  'EBICS_SIGNED',
  'BANK_SIGNED_STATEMENT',
  'SWIFT_AUTHENTICATED_FEED',
]);

// Explicit human identity assurance levels — never describe a typed name as authenticated.
export const IDENTITY_ASSURANCE_LEVEL = Object.freeze({
  MANUALLY_RECORDED_UNAUTHENTICATED: 'MANUALLY_RECORDED_UNAUTHENTICATED',
  SERVER_AUTHENTICATED_ACTOR: 'SERVER_AUTHENTICATED_ACTOR',
  WEBAUTHN_HARDWARE_ASSERTED: 'WEBAUTHN_HARDWARE_ASSERTED',
});

// Explicit financial date roles — never silently substitute posting/booking/transaction date for bank value date.
export const DATE_SEMANTIC_ROLE = Object.freeze({
  BANK_VALUE_DATE: 'BANK_VALUE_DATE',
  BOOKING_POSTING_DATE: 'BOOKING_POSTING_DATE',
  POSTING_DATE: 'POSTING_DATE',
  TRANSACTION_DATE: 'TRANSACTION_DATE',
  PAYMENT_INITIATION_DATE: 'PAYMENT_INITIATION_DATE',
  SETTLEMENT_DATE: 'SETTLEMENT_DATE',
  AMBIGUOUS_GENERIC_DATE: 'AMBIGUOUS_GENERIC_DATE',
  INVOICE_DATE: 'INVOICE_DATE',
  EFFECTIVE_EVENT_DATE: 'EFFECTIVE_EVENT_DATE',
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
  HUMAN_REVIEWED_RECEIPT: 'HUMAN_REVIEWED_RECEIPT',
  USER_ATTESTED_RECEIPT: 'USER_ATTESTED_RECEIPT',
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
  FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT,
  FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT,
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

export function assertSameCurrency(curA, curB, context = 'arithmetic') {
  const a = normalizeCurrency(curA);
  const b = normalizeCurrency(curB);
  if (a !== b) {
    const err = new Error(
      `ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN(${a} vs ${b} in ${context}): Explicit evidenced FX conversion model required`
    );
    err.code = 'ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN';
    throw err;
  }
  return a;
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Guarded conversion from BigInt to Number for strictly non-monetary uses (e.g., UI chart scaling).
 * Throws fail-closed if the BigInt exceeds IEEE-754 safe integer bounds.
 */
export function safeBigIntToNumber(value, label = 'value') {
  const v = BigInt(value);
  if (v > MAX_SAFE_BIGINT || v < MIN_SAFE_BIGINT) {
    const err = new Error(`ERR_UNSAFE_BIGINT_NUMBER_CONVERSION: "${label}" (${v.toString()}) exceeds IEEE-754 safe integer range`);
    err.code = 'ERR_UNSAFE_BIGINT_NUMBER_CONVERSION';
    throw err;
  }
  return Number(v);
}

/**
 * Strict integer-minor-unit parser using BigInt (zero binary float rounding).
 * Accepts signed decimal text matching the requested profile:
 * - 'STRICT_ISO_DOT': e.g. "1234.56", "-50.00", "1234"
 * - 'SPANISH_COMMA' / 'EUROPEAN_COMMA': e.g. "1.234,56" or "1234,56"
 * - 'AUTO': accepts unambiguous '.' decimal (unless thousands ambiguity like '1.234' for 2-dec currency) or explicit ',dd' European decimal.
 */
export function parseMoneyToMinor(raw, currency = 'EUR', decimalProfile = 'STRICT_ISO_DOT') {
  const decimals = getCurrencyDecimals(currency);
  if (typeof raw === 'bigint') return raw;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      const err = new Error(`ERR_INVALID_MONEY_FORMAT("${raw}")`);
      err.code = 'ERR_INVALID_MONEY_FORMAT';
      throw err;
    }
    if (!Number.isInteger(raw)) {
      const err = new Error(
        `ERR_UNSAFE_FLOAT_MONEY_INPUT("${raw}"): Pass decimal string or BigInt minor units instead of binary float`
      );
      err.code = 'ERR_UNSAFE_FLOAT_MONEY_INPUT';
      throw err;
    }
    if (!Number.isSafeInteger(raw)) {
      const err = new Error(`ERR_UNSAFE_INTEGER_MONEY_INPUT("${raw}"): Integer exceeds safe precision`);
      err.code = 'ERR_UNSAFE_INTEGER_MONEY_INPUT';
      throw err;
    }
    return BigInt(raw) * 10n ** BigInt(decimals);
  }

  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) {
    const err = new Error('ERR_EMPTY_MONEY_VALUE');
    err.code = 'ERR_EMPTY_MONEY_VALUE';
    throw err;
  }

  let normalized = s.replace(/[€$£¥]/g, '');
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
      if (decimals === 0 && /,\d{3}$/.test(normalized)) {
        const err = new Error(`ERR_AMBIGUOUS_DECIMAL_SEPARATOR("${raw}")`);
        err.code = 'ERR_AMBIGUOUS_DECIMAL_SEPARATOR';
        throw err;
      }
      normalized = normalized.replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(normalized)) {
      normalized = normalized.replace(/,/g, '');
    } else if (/^\d+(\.\d+)?$/.test(normalized)) {
      if (/\.\d{3}$/.test(normalized) && (decimals === 2 || decimals === 0)) {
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
  const cur = assertSameCurrency(a.currency, b.currency, 'addMinorSameCurrency');
  return {
    amountMinor: BigInt(a.amountMinor) + BigInt(b.amountMinor),
    currency: cur,
  };
}

export function subtractMinorSameCurrency(a, b) {
  if (!a || !b) {
    const err = new Error('ERR_MISSING_MONEY_OPERAND');
    err.code = 'ERR_MISSING_MONEY_OPERAND';
    throw err;
  }
  const cur = assertSameCurrency(a.currency, b.currency, 'subtractMinorSameCurrency');
  return {
    amountMinor: BigInt(a.amountMinor) - BigInt(b.amountMinor),
    currency: cur,
  };
}

export function compareMinorSameCurrency(a, b) {
  if (!a || !b) {
    const err = new Error('ERR_MISSING_MONEY_OPERAND');
    err.code = 'ERR_MISSING_MONEY_OPERAND';
    throw err;
  }
  assertSameCurrency(a.currency, b.currency, 'compareMinorSameCurrency');
  const va = BigInt(a.amountMinor);
  const vb = BigInt(b.amountMinor);
  return va < vb ? -1 : va > vb ? 1 : 0;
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

export function isValidVerificationProof(proof) {
  if (!proof || typeof proof !== 'object') return false;
  const providerType = String(proof.providerType || '').trim().toUpperCase();
  if (!TRUSTED_ACCOUNT_VERIFICATION_PROVIDERS.has(providerType)) return false;
  if (!proof.proofId || !String(proof.proofId).trim()) return false;
  if (!proof.verifierIdentity || !String(proof.verifierIdentity).trim()) return false;
  if (!proof.verifiedAt || !String(proof.verifiedAt).trim()) return false;
  if (!proof.proofDigest || !/^[a-f0-9]{16,128}$/i.test(String(proof.proofDigest).trim())) return false;
  return true;
}

export function isValidBankOriginProof(proof) {
  if (!proof || typeof proof !== 'object') return false;
  const channel = String(proof.channel || '').trim().toUpperCase();
  if (!TRUSTED_BANK_ORIGIN_CHANNELS.has(channel)) return false;
  if (!proof.providerId || !String(proof.providerId).trim()) return false;
  if (!proof.authenticatedAt || !String(proof.authenticatedAt).trim()) return false;
  if (!proof.statementDigest || !/^[a-f0-9]{16,128}$/i.test(String(proof.statementDigest).trim())) return false;
  return true;
}

function normalizeTrustedBankAccountConfig(entry, defaultTenantId, defaultLegalEntityId) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const cleanId = entry.trim().replace(/\s+/g, '').toUpperCase();
    if (!cleanId) return null;
    return Object.freeze({
      accountId: cleanId,
      tenantId: defaultTenantId,
      legalEntityId: defaultLegalEntityId || null,
      currency: null,
      authorityState: ACCOUNT_AUTHORITY_STATE.USER_ATTESTED,
      verificationMethod: 'CALLER_STRING_ALLOWLIST_UNVERIFIED',
      ownershipEvidenceRef: null,
      verificationProof: null,
      verifiedBy: null,
      zeroItLimitation:
        'Caller-supplied account string cannot enter INDEPENDENTLY_VERIFIED; requires server provisioning authority or cryptographic verificationProof.',
    });
  }
  if (typeof entry === 'object') {
    const cleanId = String(entry.accountId || entry.iban || '').trim().replace(/\s+/g, '').toUpperCase();
    if (!cleanId) return null;
    const requestedState = entry.authorityState;
    if (
      requestedState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED ||
      requestedState === 'ACCOUNT_AUTHORITY_VERIFIED'
    ) {
      const err = new Error(
        `ERR_FORGED_ACCOUNT_AUTHORITY_STATE: Account "${cleanId}" cannot claim INDEPENDENTLY_VERIFIED in createTenantContext(); use cryptographic verifyAccountIndependently() or server provisionTrustedAccounts().`
      );
      err.code = 'ERR_FORGED_ACCOUNT_AUTHORITY_STATE';
      throw err;
    }

    let state = ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED;
    if (Object.values(ACCOUNT_AUTHORITY_STATE).includes(requestedState)) {
      state = requestedState;
    } else if (entry.ownershipEvidenceRef) {
      state = ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED;
    }

    return Object.freeze({
      accountId: cleanId,
      tenantId: entry.tenantId ? String(entry.tenantId).trim() : defaultTenantId,
      legalEntityId: entry.legalEntityId ? String(entry.legalEntityId).trim() : (defaultLegalEntityId || null),
      currency: entry.currency ? normalizeCurrency(entry.currency) : null,
      authorityState: state,
      verificationMethod: entry.verificationMethod ? String(entry.verificationMethod).trim() : null,
      ownershipEvidenceRef: entry.ownershipEvidenceRef ? String(entry.ownershipEvidenceRef).trim() : null,
      verificationProof: null,
      verifiedBy: entry.verifiedBy ? String(entry.verifiedBy).trim() : null,
      zeroItLimitation:
        entry.zeroItLimitation ||
        'Account ownership has not been cryptographically verified; insufficient for BANK_CONFIRMED_CASH.',
    });
  }
  return null;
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
  legalApprovals = null,
  authorizedBankAccounts = null,
  trustedProvisioningBoundary = undefined,
} = {}) {
  if (trustedProvisioningBoundary !== undefined) {
    const err = new Error(
      'ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN: Callers cannot declare trustedProvisioningBoundary in createTenantContext().'
    );
    err.code = 'ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN';
    throw err;
  }
  const cleanTenant = String(tenantId ?? '').trim();
  if (!cleanTenant) {
    const err = new Error('ERR_TENANT_ID_REQUIRED');
    err.code = 'ERR_TENANT_ID_REQUIRED';
    throw err;
  }
  const cleanEntity = legalEntityId ? String(legalEntityId).trim() : null;
  const normalizedAccounts = Array.isArray(authorizedBankAccounts)
    ? authorizedBankAccounts
        .map((a) => normalizeTrustedBankAccountConfig(a, cleanTenant, cleanEntity))
        .filter(Boolean)
    : null;

  return Object.freeze({
    tenantId: cleanTenant,
    legalEntityId: cleanEntity,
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
    legalApprovals: legalApprovals && typeof legalApprovals === 'object' ? Object.freeze({ ...legalApprovals }) : Object.freeze({}),
    authorizedBankAccounts: normalizedAccounts ? Object.freeze(normalizedAccounts) : null,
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
