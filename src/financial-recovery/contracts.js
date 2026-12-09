// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Canonical reconciliation contracts and exact-integer calculation helpers.
//
// Invariants:
// - Monetary values are BigInt minor units in memory.
// - Currency is always explicit and validated through platform contracts.
// - Missing evidence remains missing; it is never inferred.
// - Content hashes prove integrity only, not source authenticity.
// - Tenant, client-workspace and legal-entity boundaries are explicit.
// - Serializable output converts BigInt values to decimal strings.

import {
  formatMinorWithCurrency,
  normalizeCurrency,
} from '../platform/contracts.js';
import { canonicalJsonStringify } from '../evidence/provenance.js';
import { sha256 } from '../loop/sha256.js';

export const FINANCIAL_RECOVERY_ENGINE_VERSION =
  '1.0.0-supplier-reconciliation-recovery-working-capital';

export const RECONCILIATION_SOURCE_KIND = Object.freeze({
  SUPPLIER_STATEMENT: 'SUPPLIER_STATEMENT',
  AP_LEDGER: 'AP_LEDGER',
  SUPPLIER_INVOICE: 'SUPPLIER_INVOICE',
  CREDIT_NOTE: 'CREDIT_NOTE',
  PAYMENT_RECORD: 'PAYMENT_RECORD',
  BANK_STATEMENT: 'BANK_STATEMENT',
  AP_CONTROL_ACCOUNT: 'AP_CONTROL_ACCOUNT',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  RECEIPT: 'RECEIPT',
});

export const RECONCILIATION_LINE_KIND = Object.freeze({
  OPENING_BALANCE: 'OPENING_BALANCE',
  CLOSING_BALANCE: 'CLOSING_BALANCE',
  INVOICE: 'INVOICE',
  CREDIT_NOTE: 'CREDIT_NOTE',
  PAYMENT: 'PAYMENT',
  ADJUSTMENT: 'ADJUSTMENT',
  REVERSAL: 'REVERSAL',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  RECEIPT: 'RECEIPT',
  GL_POSTING: 'GL_POSTING',
  UNKNOWN: 'UNKNOWN',
});

export const BALANCE_EFFECT = Object.freeze({
  INCREASE_PAYABLE: 'INCREASE_PAYABLE',
  DECREASE_PAYABLE: 'DECREASE_PAYABLE',
  NO_PAYABLE_EFFECT: 'NO_PAYABLE_EFFECT',
  UNKNOWN: 'UNKNOWN',
});

export const AMOUNT_CONVENTION = Object.freeze({
  SIGNED_BALANCE_EFFECT: 'SIGNED_BALANCE_EFFECT',
  ABSOLUTE_WITH_LINE_KIND: 'ABSOLUTE_WITH_LINE_KIND',
  DEBIT_CREDIT_COLUMNS: 'DEBIT_CREDIT_COLUMNS',
});

export const MATCH_METHOD = Object.freeze({
  EXACT_SOURCE_IDENTIFIER: 'EXACT_SOURCE_IDENTIFIER',
  EXACT_NORMALIZED_REFERENCE: 'EXACT_NORMALIZED_REFERENCE',
  EXPLICIT_ALLOCATION_REFERENCE: 'EXPLICIT_ALLOCATION_REFERENCE',
  DETERMINISTIC_COMPOSITE_KEY: 'DETERMINISTIC_COMPOSITE_KEY',
  ONE_TO_MANY_REFERENCE_TOTAL: 'ONE_TO_MANY_REFERENCE_TOTAL',
  MANY_TO_ONE_REFERENCE_TOTAL: 'MANY_TO_ONE_REFERENCE_TOTAL',
  PARTIAL_SETTLEMENT_REFERENCE: 'PARTIAL_SETTLEMENT_REFERENCE',
  AMOUNT_DATE_SUPPLIER_CANDIDATE: 'AMOUNT_DATE_SUPPLIER_CANDIDATE',
  GROUPED_REMITTANCE_CANDIDATE: 'GROUPED_REMITTANCE_CANDIDATE',
  MANUAL_REVIEW_DECISION: 'MANUAL_REVIEW_DECISION',
});

export const MATCH_CONFIDENCE = Object.freeze({
  HIGH_DETERMINISTIC: 'HIGH_DETERMINISTIC',
  MEDIUM_CORRELATED: 'MEDIUM_CORRELATED',
  AMBIGUOUS_REQUIRES_REVIEW: 'AMBIGUOUS_REQUIRES_REVIEW',
});

export const MATCH_STATE = Object.freeze({
  MATCHED: 'MATCHED',
  PARTIALLY_MATCHED: 'PARTIALLY_MATCHED',
  CANDIDATE: 'CANDIDATE',
  AMBIGUOUS: 'AMBIGUOUS',
  UNMATCHED: 'UNMATCHED',
  REVERSED: 'REVERSED',
  DUPLICATED: 'DUPLICATED',
  TIMING_DIFFERENCE: 'TIMING_DIFFERENCE',
  SUPERSEDED: 'SUPERSEDED',
});

export const RECONCILIATION_LAYER = Object.freeze({
  STATEMENT_TO_AP: 'STATEMENT_TO_AP',
  AP_TO_SOURCE_DOCUMENT: 'AP_TO_SOURCE_DOCUMENT',
  PAYMENT_TO_BANK: 'PAYMENT_TO_BANK',
  STATEMENT_PAYMENT_TO_BUYER_PAYMENT:
    'STATEMENT_PAYMENT_TO_BUYER_PAYMENT',
  AP_TO_CONTROL_ACCOUNT: 'AP_TO_CONTROL_ACCOUNT',
  RECEIPT_TO_INVOICE: 'RECEIPT_TO_INVOICE',
});

export const RECONCILIATION_EXCEPTION_CLASS = Object.freeze({
  STATEMENT_INVOICE_MISSING_FROM_AP:
    'STATEMENT_INVOICE_MISSING_FROM_AP',
  AP_INVOICE_MISSING_FROM_STATEMENT:
    'AP_INVOICE_MISSING_FROM_STATEMENT',
  STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS:
    'STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS',
  BUYER_CREDIT_MISSING_FROM_STATEMENT:
    'BUYER_CREDIT_MISSING_FROM_STATEMENT',
  CREDIT_UNAPPLIED: 'CREDIT_UNAPPLIED',
  BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER:
    'BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER',
  SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED:
    'SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED',
  PAYMENT_NOT_SUPPORTED_BY_BANK:
    'PAYMENT_NOT_SUPPORTED_BY_BANK',
  BANK_OUTFLOW_NOT_ALLOCATED:
    'BANK_OUTFLOW_NOT_ALLOCATED',
  DUPLICATE_STATEMENT_LINE: 'DUPLICATE_STATEMENT_LINE',
  DUPLICATE_AP_OBLIGATION: 'DUPLICATE_AP_OBLIGATION',
  AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
  CURRENCY_MISMATCH: 'CURRENCY_MISMATCH',
  DATE_MISMATCH: 'DATE_MISMATCH',
  REFERENCE_MISMATCH: 'REFERENCE_MISMATCH',
  SUPPLIER_ACCOUNT_MISMATCH: 'SUPPLIER_ACCOUNT_MISMATCH',
  WRONG_SUPPLIER_OR_ENTITY_POSTING:
    'WRONG_SUPPLIER_OR_ENTITY_POSTING',
  UNALLOCATED_PAYMENT: 'UNALLOCATED_PAYMENT',
  UNALLOCATED_CREDIT: 'UNALLOCATED_CREDIT',
  OPENING_BALANCE_DISAGREEMENT:
    'OPENING_BALANCE_DISAGREEMENT',
  CLOSING_BALANCE_DISAGREEMENT:
    'CLOSING_BALANCE_DISAGREEMENT',
  STATEMENT_ROLL_FORWARD_FAILURE:
    'STATEMENT_ROLL_FORWARD_FAILURE',
  AP_ROLL_FORWARD_FAILURE: 'AP_ROLL_FORWARD_FAILURE',
  POTENTIAL_UNRECORDED_GRNI:
    'POTENTIAL_UNRECORDED_GRNI',
  TIMING_DIFFERENCE: 'TIMING_DIFFERENCE',
  AMBIGUOUS_CANDIDATE: 'AMBIGUOUS_CANDIDATE',
  STALE_UNRESOLVED_ITEM: 'STALE_UNRESOLVED_ITEM',
  REVERSAL_WITHOUT_ORIGINAL: 'REVERSAL_WITHOUT_ORIGINAL',
});

export const EXCEPTION_SEVERITY = Object.freeze({
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
  INFORMATIONAL: 'INFORMATIONAL',
});

export const REVIEW_ACTION = Object.freeze({
  VERIFY_SOURCE_DOCUMENT: 'VERIFY_SOURCE_DOCUMENT',
  REVIEW_AP_POSTING: 'REVIEW_AP_POSTING',
  REVIEW_SUPPLIER_ACCOUNT: 'REVIEW_SUPPLIER_ACCOUNT',
  REQUEST_SUPPLIER_CLARIFICATION:
    'REQUEST_SUPPLIER_CLARIFICATION',
  REQUEST_CREDIT_NOTE: 'REQUEST_CREDIT_NOTE',
  ALLOCATE_PAYMENT: 'ALLOCATE_PAYMENT',
  ALLOCATE_CREDIT: 'ALLOCATE_CREDIT',
  VERIFY_BANK_SETTLEMENT: 'VERIFY_BANK_SETTLEMENT',
  REVIEW_OPENING_BALANCE: 'REVIEW_OPENING_BALANCE',
  REVIEW_CLOSING_BALANCE: 'REVIEW_CLOSING_BALANCE',
  REVIEW_ENTITY_POSTING: 'REVIEW_ENTITY_POSTING',
  REVIEW_AMBIGUOUS_CANDIDATES:
    'REVIEW_AMBIGUOUS_CANDIDATES',
  WAIT_FOR_TIMING_CUTOFF: 'WAIT_FOR_TIMING_CUTOFF',
  NO_ACTION_INFORMATIONAL: 'NO_ACTION_INFORMATIONAL',
});

export const COVERAGE_STATE = Object.freeze({
  PERFORMED: 'PERFORMED',
  PARTIAL: 'PARTIAL',
  NOT_PERFORMED_MISSING_SOURCE:
    'NOT_PERFORMED_MISSING_SOURCE',
  NOT_PERFORMED_INVALID_SOURCE:
    'NOT_PERFORMED_INVALID_SOURCE',
});

export const SOURCE_AUTHENTICITY_CLAIM = Object.freeze({
  USER_SUPPLIED_UNAUTHENTICATED:
    'USER_SUPPLIED_UNAUTHENTICATED',
  USER_ATTESTED_DOCUMENT: 'USER_ATTESTED_DOCUMENT',
  HUMAN_REVIEWED_DOCUMENT: 'HUMAN_REVIEWED_DOCUMENT',
  EXTERNALLY_AUTHENTICATED_SOURCE:
    'EXTERNALLY_AUTHENTICATED_SOURCE',
});

export const RECONCILIATION_VALUE_STATE = Object.freeze({
  UNQUANTIFIED_EXCEPTION: 'UNQUANTIFIED_EXCEPTION',
  POTENTIAL_EXPOSURE: 'POTENTIAL_EXPOSURE',
  EVIDENCE_SUPPORTED_RECOVERABLE:
    'EVIDENCE_SUPPORTED_RECOVERABLE',
  FORMALLY_DISPUTED_OR_REQUESTED:
    'FORMALLY_DISPUTED_OR_REQUESTED',
  SUPPLIER_ACCEPTED_CREDIT:
    'SUPPLIER_ACCEPTED_CREDIT',
  CASH_RECOVERED_BANK_SUPPORTED:
    'CASH_RECOVERED_BANK_SUPPORTED',
  VERIFIED_PAYMENT_PREVENTED:
    'VERIFIED_PAYMENT_PREVENTED',
  SIMULATED_BENEFIT: 'SIMULATED_BENEFIT',
});

const SOURCE_KINDS = new Set(
  Object.values(RECONCILIATION_SOURCE_KIND),
);
const LINE_KINDS = new Set(
  Object.values(RECONCILIATION_LINE_KIND),
);
const BALANCE_EFFECTS = new Set(
  Object.values(BALANCE_EFFECT),
);

function fail(code, detail = '') {
  const suffix = detail ? `: ${detail}` : '';
  const error = new Error(`${code}${suffix}`);
  error.code = code;
  throw error;
}

export function requiredText(value, code) {
  const result = String(value ?? '').trim();
  if (!result) fail(code);
  return result;
}

export function optionalText(value) {
  const result = String(value ?? '').trim();
  return result || null;
}

export function assertEnum(value, allowedValues, code) {
  if (!allowedValues.includes(value)) {
    fail(code, String(value));
  }
  return value;
}

export function normalizeScope(scope = {}) {
  const tenantId = requiredText(
    scope.tenantId,
    'ERR_RECOVERY_TENANT_ID_REQUIRED',
  );

  return Object.freeze({
    tenantId,
    legalEntityId: optionalText(scope.legalEntityId),
    clientWorkspaceId: optionalText(scope.clientWorkspaceId),
  });
}

export function scopeKey(scope = {}) {
  const normalized = normalizeScope(scope);
  return [
    normalized.tenantId,
    normalized.clientWorkspaceId || 'NO_CLIENT_WORKSPACE',
    normalized.legalEntityId || 'NO_LEGAL_ENTITY',
  ].join('::');
}

export function assertScopeIsolation(
  expectedScope,
  actualScope,
  label = 'financial_recovery_record',
) {
  const expected = normalizeScope(expectedScope);
  const actual = normalizeScope(actualScope);

  if (expected.tenantId !== actual.tenantId) {
    fail(
      'ERR_RECOVERY_TENANT_ISOLATION_VIOLATION',
      `${label} belongs to tenant "${actual.tenantId}", expected "${expected.tenantId}"`,
    );
  }

  if (
    expected.clientWorkspaceId &&
    actual.clientWorkspaceId !== expected.clientWorkspaceId
  ) {
    fail(
      'ERR_RECOVERY_CLIENT_WORKSPACE_ISOLATION_VIOLATION',
      `${label} belongs to client workspace "${actual.clientWorkspaceId}", expected "${expected.clientWorkspaceId}"`,
    );
  }

  if (
    expected.legalEntityId &&
    actual.legalEntityId !== expected.legalEntityId
  ) {
    fail(
      'ERR_RECOVERY_LEGAL_ENTITY_ISOLATION_VIOLATION',
      `${label} belongs to legal entity "${actual.legalEntityId}", expected "${expected.legalEntityId}"`,
    );
  }

  return true;
}

export function absoluteMinor(value) {
  const amount = BigInt(value);
  return amount < 0n ? -amount : amount;
}

export function signMinor(value) {
  const amount = BigInt(value);
  if (amount > 0n) return 1n;
  if (amount < 0n) return -1n;
  return 0n;
}

export function minimumMinor(a, b) {
  const left = BigInt(a);
  const right = BigInt(b);
  return left < right ? left : right;
}

export function maximumMinor(a, b) {
  const left = BigInt(a);
  const right = BigInt(b);
  return left > right ? left : right;
}

export function sumMinor(values = []) {
  let total = 0n;
  for (const value of values) {
    total += BigInt(value ?? 0n);
  }
  return total;
}

export function divideRoundHalfUp(
  numerator,
  denominator,
) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);

  if (d === 0n) {
    fail('ERR_RECOVERY_DIVISION_BY_ZERO');
  }

  const negative = (n < 0n) !== (d < 0n);
  const absoluteNumerator = n < 0n ? -n : n;
  const absoluteDenominator = d < 0n ? -d : d;
  const rounded =
    (absoluteNumerator + absoluteDenominator / 2n) /
    absoluteDenominator;

  return negative ? -rounded : rounded;
}

export function percentageOfMinor(
  amountMinor,
  rateBasisPoints,
) {
  return divideRoundHalfUp(
    BigInt(amountMinor) * BigInt(rateBasisPoints),
    10_000n,
  );
}

export function differenceMinor(left, right) {
  return BigInt(left) - BigInt(right);
}

export function moneySnapshot(
  amountMinor,
  currency,
) {
  const normalizedCurrency = normalizeCurrency(currency);
  const amount = BigInt(amountMinor);

  return Object.freeze({
    currency: normalizedCurrency,
    amountMinor: amount.toString(),
    formatted: formatMinorWithCurrency(
      amount,
      normalizedCurrency,
    ),
  });
}

export function normalizeIsoDate(
  value,
  {
    required = false,
    errorCode = 'ERR_INVALID_RECOVERY_DATE',
  } = {},
) {
  const raw = String(value ?? '').trim();

  if (!raw) {
    if (required) fail(errorCode, 'date is required');
    return null;
  }

  const match =
    /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);

  if (!match) {
    fail(errorCode, `"${raw}" must use YYYY-MM-DD`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month)
  ) {
    fail(errorCode, `"${raw}" is not a valid calendar date`);
  }

  return raw;
}

function isLeapYear(year) {
  return (
    year % 4 === 0 &&
    (year % 100 !== 0 || year % 400 === 0)
  );
}

function daysInMonth(year, month) {
  const days = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return days[month - 1];
}

// Howard Hinnant civil-date conversion. It operates on calendar
// integers and does not introduce local-time or timezone behaviour.
export function civilDayNumber(isoDate) {
  const date = normalizeIsoDate(isoDate, { required: true });
  const [rawYear, rawMonth, rawDay] = date
    .split('-')
    .map(Number);

  let year = rawYear;
  const month = rawMonth;
  const day = rawDay;

  year -= month <= 2 ? 1 : 0;
  const era = Math.floor(
    (year >= 0 ? year : year - 399) / 400,
  );
  const yearOfEra = year - era * 400;
  const adjustedMonth =
    month > 2 ? month - 3 : month + 9;
  const dayOfYear =
    Math.floor((153 * adjustedMonth + 2) / 5) +
    day -
    1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;

  return era * 146097 + dayOfEra;
}

export function daysBetweenIso(leftDate, rightDate) {
  if (!leftDate || !rightDate) return null;
  return (
    civilDayNumber(rightDate) -
    civilDayNumber(leftDate)
  );
}

export function stableRecoveryId(prefix, value) {
  const cleanPrefix = requiredText(
    prefix,
    'ERR_RECOVERY_ID_PREFIX_REQUIRED',
  )
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');

  return `${cleanPrefix}-${sha256(
    canonicalJsonStringify(value),
  ).slice(0, 24)}`;
}

export function createEvidencePointer({
  sourceId,
  sourceSha256 = null,
  filename = null,
  rowNumber = null,
  fieldReferences = {},
  recordId = null,
  authenticityClaim =
    SOURCE_AUTHENTICITY_CLAIM.USER_SUPPLIED_UNAUTHENTICATED,
  limitations = [],
} = {}) {
  const cleanSourceId = requiredText(
    sourceId,
    'ERR_RECOVERY_EVIDENCE_SOURCE_ID_REQUIRED',
  );

  assertEnum(
    authenticityClaim,
    Object.values(SOURCE_AUTHENTICITY_CLAIM),
    'ERR_INVALID_RECOVERY_SOURCE_AUTHENTICITY_CLAIM',
  );

  const normalizedRowNumber =
    rowNumber === null || rowNumber === undefined
      ? null
      : Number(rowNumber);

  if (
    normalizedRowNumber !== null &&
    (!Number.isSafeInteger(normalizedRowNumber) ||
      normalizedRowNumber < 1)
  ) {
    fail(
      'ERR_INVALID_RECOVERY_EVIDENCE_ROW_NUMBER',
      String(rowNumber),
    );
  }

  const cleanHash = optionalText(sourceSha256);
  const disclosedLimitations = [
    ...new Set(
      [
        ...(limitations || []).map(String),
        ...(cleanHash
          ? []
          : [
              'Source content hash was not supplied; content integrity cannot be checked from this pointer.',
            ]),
      ].filter(Boolean),
    ),
  ];

  return Object.freeze({
    sourceId: cleanSourceId,
    sourceSha256: cleanHash,
    filename: optionalText(filename),
    rowNumber: normalizedRowNumber,
    fieldReferences: Object.freeze({
      ...(fieldReferences || {}),
    }),
    recordId: optionalText(recordId),
    authenticityClaim,
    integrityHashPresent: Boolean(cleanHash),
    authenticityVerified:
      authenticityClaim ===
      SOURCE_AUTHENTICITY_CLAIM.EXTERNALLY_AUTHENTICATED_SOURCE,
    limitations: Object.freeze(disclosedLimitations),
  });
}

export function createReconciliationLine({
  lineId = null,
  scope,
  sourceKind,
  lineKind,
  sourceRecordId = null,
  supplierId = null,
  supplierAccountId = null,
  supplierName = null,
  supplierTaxId = null,
  supplierIban = null,
  legalEntityAccountId = null,
  primaryReference = null,
  normalizedReference = null,
  alternateReferences = [],
  allocationReferences = [],
  documentDate = null,
  dueDate = null,
  postingDate = null,
  valueDate = null,
  statementPeriodStart = null,
  statementPeriodEnd = null,
  currency,
  amountMinor,
  balanceEffect,
  openingBalanceMinor = null,
  closingBalanceMinor = null,
  runningBalanceMinor = null,
  quantityMicro = null,
  unitPriceMinor = null,
  purchaseOrderReference = null,
  receiptReference = null,
  reversalReference = null,
  evidence,
  attributes = {},
  limitations = [],
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!SOURCE_KINDS.has(sourceKind)) {
    fail(
      'ERR_INVALID_RECONCILIATION_SOURCE_KIND',
      String(sourceKind),
    );
  }

  if (!LINE_KINDS.has(lineKind)) {
    fail(
      'ERR_INVALID_RECONCILIATION_LINE_KIND',
      String(lineKind),
    );
  }

  if (!BALANCE_EFFECTS.has(balanceEffect)) {
    fail(
      'ERR_INVALID_RECONCILIATION_BALANCE_EFFECT',
      String(balanceEffect),
    );
  }

  const normalizedCurrency = normalizeCurrency(currency);
  const normalizedAmount = BigInt(amountMinor);

  if (
    balanceEffect === BALANCE_EFFECT.INCREASE_PAYABLE &&
    normalizedAmount < 0n
  ) {
    fail(
      'ERR_INCREASE_PAYABLE_REQUIRES_NON_NEGATIVE_AMOUNT',
    );
  }

  if (
    balanceEffect === BALANCE_EFFECT.DECREASE_PAYABLE &&
    normalizedAmount > 0n
  ) {
    fail(
      'ERR_DECREASE_PAYABLE_REQUIRES_NON_POSITIVE_AMOUNT',
    );
  }

  if (
    balanceEffect === BALANCE_EFFECT.NO_PAYABLE_EFFECT &&
    normalizedAmount !== 0n
  ) {
    fail(
      'ERR_NO_PAYABLE_EFFECT_REQUIRES_ZERO_AMOUNT',
    );
  }

  const cleanEvidence =
    evidence?.sourceId
      ? createEvidencePointer(evidence)
      : null;

  const materialLine =
    lineKind !== RECONCILIATION_LINE_KIND.PURCHASE_ORDER &&
    lineKind !== RECONCILIATION_LINE_KIND.RECEIPT;

  const disclosedLimitations = [
    ...new Set(
      [
        ...(limitations || []).map(String),
        ...(!cleanEvidence && materialLine
          ? [
              'No source evidence pointer was supplied for this material line.',
            ]
          : []),
        ...(!optionalText(supplierId) &&
        !optionalText(supplierTaxId) &&
        !optionalText(supplierAccountId)
          ? [
              'No deterministic supplier identifier is available.',
            ]
          : []),
      ].filter(Boolean),
    ),
  ];

  const idPayload = {
    scope: normalizedScope,
    sourceKind,
    lineKind,
    sourceRecordId: optionalText(sourceRecordId),
    supplierId: optionalText(supplierId),
    supplierAccountId: optionalText(supplierAccountId),
    normalizedReference: optionalText(normalizedReference),
    documentDate: normalizeIsoDate(documentDate),
    postingDate: normalizeIsoDate(postingDate),
    valueDate: normalizeIsoDate(valueDate),
    currency: normalizedCurrency,
    amountMinor: normalizedAmount.toString(),
    evidence: cleanEvidence
      ? {
          sourceId: cleanEvidence.sourceId,
          sourceSha256: cleanEvidence.sourceSha256,
          rowNumber: cleanEvidence.rowNumber,
        }
      : null,
  };

  const resolvedLineId =
    optionalText(lineId) ||
    stableRecoveryId('RLINE', idPayload);

  return Object.freeze({
    lineId: resolvedLineId,
    scope: normalizedScope,
    sourceKind,
    lineKind,
    sourceRecordId: optionalText(sourceRecordId),
    supplierId: optionalText(supplierId),
    supplierAccountId: optionalText(supplierAccountId),
    supplierName: optionalText(supplierName),
    supplierTaxId: optionalText(supplierTaxId),
    supplierIban: optionalText(supplierIban),
    legalEntityAccountId: optionalText(
      legalEntityAccountId,
    ),
    primaryReference: optionalText(primaryReference),
    normalizedReference: optionalText(
      normalizedReference,
    ),
    alternateReferences: Object.freeze([
      ...new Set(
        (alternateReferences || [])
          .map(optionalText)
          .filter(Boolean),
      ),
    ]),
    allocationReferences: Object.freeze([
      ...new Set(
        (allocationReferences || [])
          .map(optionalText)
          .filter(Boolean),
      ),
    ]),
    documentDate: normalizeIsoDate(documentDate),
    dueDate: normalizeIsoDate(dueDate),
    postingDate: normalizeIsoDate(postingDate),
    valueDate: normalizeIsoDate(valueDate),
    statementPeriodStart: normalizeIsoDate(
      statementPeriodStart,
    ),
    statementPeriodEnd: normalizeIsoDate(
      statementPeriodEnd,
    ),
    currency: normalizedCurrency,
    amountMinor: normalizedAmount,
    formattedAmount: formatMinorWithCurrency(
      normalizedAmount,
      normalizedCurrency,
    ),
    balanceEffect,
    openingBalanceMinor:
      openingBalanceMinor === null ||
      openingBalanceMinor === undefined
        ? null
        : BigInt(openingBalanceMinor),
    closingBalanceMinor:
      closingBalanceMinor === null ||
      closingBalanceMinor === undefined
        ? null
        : BigInt(closingBalanceMinor),
    runningBalanceMinor:
      runningBalanceMinor === null ||
      runningBalanceMinor === undefined
        ? null
        : BigInt(runningBalanceMinor),
    quantityMicro:
      quantityMicro === null ||
      quantityMicro === undefined
        ? null
        : BigInt(quantityMicro),
    unitPriceMinor:
      unitPriceMinor === null ||
      unitPriceMinor === undefined
        ? null
        : BigInt(unitPriceMinor),
    purchaseOrderReference: optionalText(
      purchaseOrderReference,
    ),
    receiptReference: optionalText(receiptReference),
    reversalReference: optionalText(
      reversalReference,
    ),
    evidence: cleanEvidence,
    attributes: Object.freeze({ ...(attributes || {}) }),
    limitations: Object.freeze(disclosedLimitations),
  });
}

export function serializeRecoveryValue(value) {
  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map(serializeRecoveryValue);
  }

  if (value && typeof value === 'object') {
    const result = {};

    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined) {
        result[key] = serializeRecoveryValue(child);
      }
    }

    return result;
  }

  return value;
}

export function freezeDeep(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.isFrozen(value)
  ) {
    return value;
  }

  for (const child of Object.values(value)) {
    freezeDeep(child);
  }

  return Object.freeze(value);
}
