// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Deterministic, evidence-linked, multi-layer reconciliation engine.
//
// Financial truth invariants:
// - Exact and explicitly allocated matches run before candidate matching.
// - Candidate correlation never becomes a confirmed match automatically.
// - Ambiguous candidates remain quarantined for human review.
// - Currency conversion is never inferred or performed.
// - A payment-to-record match is not proof of bank settlement.
// - Stable match and exception identities preserve append-only review history
//   across reruns when corrected or additional sources are imported.
// - Duplicate, timing and unresolved states remain distinct.
// - Every material output retains source-row evidence and calculation basis.
//
// Integration assumption:
// Reconciliation lines are produced by source-normalizer.js. Existing graph
// identity aliases can later be projected into supplierAliases without making
// that adapter an authority for payment, bank settlement or value realization.

import {
  absoluteMinor,
  assertScopeIsolation,
  COVERAGE_STATE,
  daysBetweenIso,
  EXCEPTION_SEVERITY,
  MATCH_CONFIDENCE,
  MATCH_METHOD,
  MATCH_STATE,
  minimumMinor,
  moneySnapshot,
  normalizeScope,
  optionalText,
  RECONCILIATION_EXCEPTION_CLASS,
  RECONCILIATION_LAYER,
  RECONCILIATION_LINE_KIND,
  RECONCILIATION_SOURCE_KIND,
  RECONCILIATION_VALUE_STATE,
  REVIEW_ACTION,
  stableRecoveryId,
  sumMinor,
} from './contracts.js';
import {
  analyseBalanceRollForwards,
} from './balance-roll-forward.js';

const DEFAULT_OPTIONS = Object.freeze({
  documentDateWindowDays: 7,
  paymentDateWindowDays: 10,
  timingDifferenceWindowDays: 45,
  staleItemDays: 90,
  subsetCandidateLimit: 12,
  subsetSolutionLimit: 2,
  maximumCandidateAlternatives: 25,
});

const DOCUMENT_LINE_KINDS = Object.freeze([
  RECONCILIATION_LINE_KIND.INVOICE,
  RECONCILIATION_LINE_KIND.CREDIT_NOTE,
  RECONCILIATION_LINE_KIND.ADJUSTMENT,
  RECONCILIATION_LINE_KIND.REVERSAL,
]);

const PAYABLE_LINE_KINDS = Object.freeze([
  ...DOCUMENT_LINE_KINDS,
  RECONCILIATION_LINE_KIND.PAYMENT,
]);

const LAYER_SPECIFICATIONS = Object.freeze([
  Object.freeze({
    layer: RECONCILIATION_LAYER.STATEMENT_TO_AP,
    leftSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.SUPPLIER_STATEMENT,
    ]),
    rightSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.AP_LEDGER,
    ]),
    leftLineKinds: PAYABLE_LINE_KINDS,
    rightLineKinds: PAYABLE_LINE_KINDS,
    dateWindowOption: 'documentDateWindowDays',
  }),
  Object.freeze({
    layer: RECONCILIATION_LAYER.AP_TO_SOURCE_DOCUMENT,
    leftSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.AP_LEDGER,
    ]),
    rightSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.SUPPLIER_INVOICE,
      RECONCILIATION_SOURCE_KIND.CREDIT_NOTE,
    ]),
    leftLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.INVOICE,
      RECONCILIATION_LINE_KIND.CREDIT_NOTE,
    ]),
    rightLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.INVOICE,
      RECONCILIATION_LINE_KIND.CREDIT_NOTE,
    ]),
    dateWindowOption: 'documentDateWindowDays',
  }),
  Object.freeze({
    layer:
      RECONCILIATION_LAYER.STATEMENT_PAYMENT_TO_BUYER_PAYMENT,
    leftSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.SUPPLIER_STATEMENT,
    ]),
    rightSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.PAYMENT_RECORD,
      RECONCILIATION_SOURCE_KIND.AP_LEDGER,
    ]),
    leftLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.PAYMENT,
    ]),
    rightLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.PAYMENT,
    ]),
    dateWindowOption: 'paymentDateWindowDays',
  }),
  Object.freeze({
    layer: RECONCILIATION_LAYER.PAYMENT_TO_BANK,
    leftSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.PAYMENT_RECORD,
    ]),
    rightSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.BANK_STATEMENT,
    ]),
    leftLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.PAYMENT,
    ]),
    rightLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.PAYMENT,
    ]),
    dateWindowOption: 'paymentDateWindowDays',
  }),
  Object.freeze({
    layer: RECONCILIATION_LAYER.AP_TO_CONTROL_ACCOUNT,
    leftSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.AP_LEDGER,
    ]),
    rightSourceKinds: Object.freeze([
      RECONCILIATION_SOURCE_KIND.AP_CONTROL_ACCOUNT,
    ]),
    leftLineKinds: PAYABLE_LINE_KINDS,
    rightLineKinds: Object.freeze([
      RECONCILIATION_LINE_KIND.GL_POSTING,
      RECONCILIATION_LINE_KIND.ADJUSTMENT,
      RECONCILIATION_LINE_KIND.REVERSAL,
    ]),
    dateWindowOption: 'documentDateWindowDays',
  }),
]);

function fail(code, detail = '') {
  const error = new Error(
    detail ? `${code}: ${detail}` : code,
  );
  error.code = code;
  throw error;
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function sortedUnique(values) {
  return unique(values).sort();
}

function compareIds(left, right) {
  return left.lineId.localeCompare(right.lineId);
}

function lineDate(line) {
  if (
    line.sourceKind ===
      RECONCILIATION_SOURCE_KIND.BANK_STATEMENT &&
    line.valueDate
  ) {
    return line.valueDate;
  }

  return (
    line.valueDate ||
    line.postingDate ||
    line.documentDate ||
    line.dueDate ||
    null
  );
}

function absoluteDaysBetween(left, right) {
  const difference = daysBetweenIso(
    lineDate(left),
    lineDate(right),
  );

  return difference === null
    ? null
    : Math.abs(difference);
}

function normalizedName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function explicitSupplierKeys(line) {
  return sortedUnique([
    line.supplierAccountId
      ? `ACCOUNT:${line.supplierAccountId}`
      : null,
    line.supplierId
      ? `SUPPLIER:${line.supplierId}`
      : null,
    line.supplierTaxId
      ? `TAX:${line.supplierTaxId}`
      : null,
    line.supplierIban
      ? `IBAN:${line.supplierIban}`
      : null,
  ]);
}

function normalizeSupplierAliases(
  aliases = {},
) {
  const result = new Map();

  if (aliases instanceof Map) {
    for (const [alias, canonical] of aliases) {
      const cleanAlias = optionalText(alias);
      const cleanCanonical = optionalText(canonical);

      if (cleanAlias && cleanCanonical) {
        result.set(
          cleanAlias.toUpperCase(),
          cleanCanonical.toUpperCase(),
        );
      }
    }

    return result;
  }

  for (const [alias, canonical] of Object.entries(
    aliases || {},
  )) {
    const cleanAlias = optionalText(alias);
    const cleanCanonical = optionalText(canonical);

    if (cleanAlias && cleanCanonical) {
      result.set(
        cleanAlias.toUpperCase(),
        cleanCanonical.toUpperCase(),
      );
    }
  }

  return result;
}

function canonicalSupplierKey(
  line,
  supplierAliases,
) {
  const explicitKeys = explicitSupplierKeys(line);

  for (const key of explicitKeys) {
    const canonical =
      supplierAliases.get(key.toUpperCase());

    if (canonical) {
      return `CANONICAL:${canonical}`;
    }
  }

  if (explicitKeys.length > 0) {
    return explicitKeys[0];
  }

  return null;
}

function supplierNameKey(line) {
  const name = normalizedName(line.supplierName);
  return name ? `NAME:${name}` : null;
}

function supplierCompatibility(
  left,
  right,
  supplierAliases,
) {
  const leftCanonical = canonicalSupplierKey(
    left,
    supplierAliases,
  );
  const rightCanonical = canonicalSupplierKey(
    right,
    supplierAliases,
  );

  if (leftCanonical && rightCanonical) {
    return Object.freeze({
      compatible: leftCanonical === rightCanonical,
      deterministic: true,
      key:
        leftCanonical === rightCanonical
          ? leftCanonical
          : null,
      reason:
        leftCanonical === rightCanonical
          ? 'EXPLICIT_OR_CONFIRMED_ALIAS_IDENTITY'
          : 'EXPLICIT_SUPPLIER_IDENTITIES_DIFFER',
    });
  }

  const leftKeys = new Set(
    explicitSupplierKeys(left),
  );
  const rightKeys = explicitSupplierKeys(right);
  const sharedExplicitKey = rightKeys.find((key) =>
    leftKeys.has(key),
  );

  if (sharedExplicitKey) {
    return Object.freeze({
      compatible: true,
      deterministic: true,
      key: sharedExplicitKey,
      reason: 'SHARED_EXPLICIT_SUPPLIER_IDENTIFIER',
    });
  }

  const leftName = supplierNameKey(left);
  const rightName = supplierNameKey(right);

  if (leftName && rightName && leftName === rightName) {
    return Object.freeze({
      compatible: true,
      deterministic: false,
      key: leftName,
      reason: 'NORMALIZED_SUPPLIER_NAME_ONLY',
    });
  }

  return Object.freeze({
    compatible: false,
    deterministic: false,
    key: null,
    reason: 'SUPPLIER_IDENTITY_NOT_CORRELATED',
  });
}

function lineReferences(line) {
  return sortedUnique([
    line.normalizedReference,
    ...(line.alternateReferences || []),
    ...(line.allocationReferences || []),
    line.purchaseOrderReference,
    line.receiptReference,
    line.reversalReference,
  ]);
}

function referenceIntersection(left, right) {
  const rightReferences = new Set(
    lineReferences(right),
  );

  return lineReferences(left).filter((reference) =>
    rightReferences.has(reference),
  );
}

function hasExplicitAllocationIntersection(
  left,
  right,
) {
  const leftAllocation = new Set(
    left.allocationReferences || [],
  );
  const rightAllocation = new Set(
    right.allocationReferences || [],
  );
  const leftReferences = lineReferences(left);
  const rightReferences = lineReferences(right);

  return (
    rightReferences.some((reference) =>
      leftAllocation.has(reference),
    ) ||
    leftReferences.some((reference) =>
      rightAllocation.has(reference),
    )
  );
}

function lineFamily(line) {
  switch (line.lineKind) {
    case RECONCILIATION_LINE_KIND.INVOICE:
      return 'INVOICE';

    case RECONCILIATION_LINE_KIND.CREDIT_NOTE:
      return 'CREDIT';

    case RECONCILIATION_LINE_KIND.PAYMENT:
      return 'PAYMENT';

    case RECONCILIATION_LINE_KIND.REVERSAL:
      return 'REVERSAL';

    case RECONCILIATION_LINE_KIND.ADJUSTMENT:
    case RECONCILIATION_LINE_KIND.GL_POSTING:
      return 'POSTING';

    default:
      return line.lineKind;
  }
}

function familiesCompatible(
  left,
  right,
  layer,
) {
  const leftFamily = lineFamily(left);
  const rightFamily = lineFamily(right);

  if (
    layer ===
    RECONCILIATION_LAYER.AP_TO_CONTROL_ACCOUNT
  ) {
    return true;
  }

  if (leftFamily === rightFamily) {
    return true;
  }

  if (
    layer ===
      RECONCILIATION_LAYER.AP_TO_SOURCE_DOCUMENT &&
    ((leftFamily === 'CREDIT' &&
      right.sourceKind ===
        RECONCILIATION_SOURCE_KIND.CREDIT_NOTE) ||
      (rightFamily === 'CREDIT' &&
        left.sourceKind ===
          RECONCILIATION_SOURCE_KIND.CREDIT_NOTE))
  ) {
    return true;
  }

  return false;
}

function comparableAmount(line) {
  return BigInt(line.amountMinor);
}

function amountsEqual(left, right) {
  return (
    comparableAmount(left) ===
    comparableAmount(right)
  );
}

function absoluteAmountsEqual(left, right) {
  return (
    absoluteMinor(left.amountMinor) ===
    absoluteMinor(right.amountMinor)
  );
}

function amountCompatibleForLayer(
  left,
  right,
  layer,
) {
  if (
    layer ===
      RECONCILIATION_LAYER.PAYMENT_TO_BANK ||
    layer ===
      RECONCILIATION_LAYER.STATEMENT_PAYMENT_TO_BUYER_PAYMENT
  ) {
    return absoluteAmountsEqual(left, right);
  }

  return amountsEqual(left, right);
}

function totalForLayer(
  lines,
  layer,
) {
  if (
    layer ===
      RECONCILIATION_LAYER.PAYMENT_TO_BANK ||
    layer ===
      RECONCILIATION_LAYER.STATEMENT_PAYMENT_TO_BUYER_PAYMENT
  ) {
    return sumMinor(
      lines.map((line) =>
        absoluteMinor(line.amountMinor),
      ),
    );
  }

  return sumMinor(
    lines.map((line) => line.amountMinor),
  );
}

function amountForLayer(
  line,
  layer,
) {
  if (
    layer ===
      RECONCILIATION_LAYER.PAYMENT_TO_BANK ||
    layer ===
      RECONCILIATION_LAYER.STATEMENT_PAYMENT_TO_BUYER_PAYMENT
  ) {
    return absoluteMinor(line.amountMinor);
  }

  return BigInt(line.amountMinor);
}

function evidenceForLine(line) {
  if (!line.evidence) {
    return Object.freeze({
      lineId: line.lineId,
      sourceKind: line.sourceKind,
      sourceRecordId: line.sourceRecordId,
      evidenceMissing: true,
    });
  }

  return Object.freeze({
    lineId: line.lineId,
    sourceKind: line.sourceKind,
    sourceRecordId: line.sourceRecordId,
    sourceId: line.evidence.sourceId,
    sourceSha256: line.evidence.sourceSha256,
    filename: line.evidence.filename,
    rowNumber: line.evidence.rowNumber,
    fieldReferences:
      line.evidence.fieldReferences,
    authenticityClaim:
      line.evidence.authenticityClaim,
    integrityHashPresent:
      line.evidence.integrityHashPresent,
    authenticityVerified:
      line.evidence.authenticityVerified,
    limitations:
      line.evidence.limitations || [],
  });
}

function evidenceForLines(lines) {
  return lines.map(evidenceForLine);
}

function combinedLimitations(lines) {
  return sortedUnique(
    lines.flatMap((line) => [
      ...(line.limitations || []),
      ...(line.evidence?.limitations || []),
    ]),
  );
}

function createMatch({
  scope,
  layer,
  leftLines,
  rightLines,
  method,
  confidence,
  state,
  currency,
  matchedAmountMinor,
  commonReferences = [],
  supplierIdentity,
  calculation,
  limitations = [],
}) {
  const sortedLeft = [...leftLines].sort(compareIds);
  const sortedRight = [...rightLines].sort(compareIds);
  const leftLineIds = sortedLeft.map(
    (line) => line.lineId,
  );
  const rightLineIds = sortedRight.map(
    (line) => line.lineId,
  );

  const matchId = stableRecoveryId('RMATCH', {
    scope,
    layer,
    method,
    leftLineIds,
    rightLineIds,
    currency,
    matchedAmountMinor:
      BigInt(matchedAmountMinor).toString(),
  });

  return Object.freeze({
    matchId,
    scope,
    layer,
    state,
    method,
    confidence,
    currency,
    matchedAmount: moneySnapshot(
      absoluteMinor(matchedAmountMinor),
      currency,
    ),
    leftAmount: moneySnapshot(
      totalForLayer(sortedLeft, layer),
      currency,
    ),
    rightAmount: moneySnapshot(
      totalForLayer(sortedRight, layer),
      currency,
    ),
    leftLineIds: Object.freeze(leftLineIds),
    rightLineIds: Object.freeze(rightLineIds),
    commonReferences: Object.freeze(
      sortedUnique(commonReferences),
    ),
    supplierIdentity: Object.freeze({
      key: supplierIdentity?.key || null,
      deterministic:
        supplierIdentity?.deterministic || false,
      basis:
        supplierIdentity?.reason ||
        'SUPPLIER_IDENTITY_NOT_CORRELATED',
    }),
    calculation: Object.freeze({
      ...calculation,
      matchedAmountMinor:
        BigInt(matchedAmountMinor).toString(),
    }),
    evidence: Object.freeze([
      ...evidenceForLines(sortedLeft),
      ...evidenceForLines(sortedRight),
    ]),
    limitations: Object.freeze(
      sortedUnique([
        ...combinedLimitations([
          ...sortedLeft,
          ...sortedRight,
        ]),
        ...limitations,
      ]),
    ),
    requiresHumanDecision:
      state === MATCH_STATE.CANDIDATE ||
      state === MATCH_STATE.AMBIGUOUS,
    provesBankSettlement:
      layer ===
        RECONCILIATION_LAYER.PAYMENT_TO_BANK &&
      state === MATCH_STATE.MATCHED &&
      sortedRight.every(
        (line) =>
          line.sourceKind ===
          RECONCILIATION_SOURCE_KIND.BANK_STATEMENT,
      ),
  });
}

function defaultSeverity(exceptionClass) {
  switch (exceptionClass) {
    case RECONCILIATION_EXCEPTION_CLASS.DUPLICATE_AP_OBLIGATION:
    case RECONCILIATION_EXCEPTION_CLASS.WRONG_SUPPLIER_OR_ENTITY_POSTING:
    case RECONCILIATION_EXCEPTION_CLASS.PAYMENT_NOT_SUPPORTED_BY_BANK:
      return EXCEPTION_SEVERITY.HIGH;

    case RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE:
      return EXCEPTION_SEVERITY.INFORMATIONAL;

    case RECONCILIATION_EXCEPTION_CLASS.AMBIGUOUS_CANDIDATE:
    case RECONCILIATION_EXCEPTION_CLASS.DATE_MISMATCH:
    case RECONCILIATION_EXCEPTION_CLASS.REFERENCE_MISMATCH:
      return EXCEPTION_SEVERITY.LOW;

    default:
      return EXCEPTION_SEVERITY.MEDIUM;
  }
}

function defaultReviewAction(exceptionClass) {
  switch (exceptionClass) {
    case RECONCILIATION_EXCEPTION_CLASS.STATEMENT_INVOICE_MISSING_FROM_AP:
    case RECONCILIATION_EXCEPTION_CLASS.AP_INVOICE_MISSING_FROM_STATEMENT:
      return REVIEW_ACTION.VERIFY_SOURCE_DOCUMENT;

    case RECONCILIATION_EXCEPTION_CLASS.STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS:
      return REVIEW_ACTION.REQUEST_CREDIT_NOTE;

    case RECONCILIATION_EXCEPTION_CLASS.BUYER_CREDIT_MISSING_FROM_STATEMENT:
    case RECONCILIATION_EXCEPTION_CLASS.CREDIT_UNAPPLIED:
    case RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_CREDIT:
      return REVIEW_ACTION.ALLOCATE_CREDIT;

    case RECONCILIATION_EXCEPTION_CLASS.BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER:
    case RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED:
      return REVIEW_ACTION.REQUEST_SUPPLIER_CLARIFICATION;

    case RECONCILIATION_EXCEPTION_CLASS.PAYMENT_NOT_SUPPORTED_BY_BANK:
      return REVIEW_ACTION.VERIFY_BANK_SETTLEMENT;

    case RECONCILIATION_EXCEPTION_CLASS.BANK_OUTFLOW_NOT_ALLOCATED:
    case RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_PAYMENT:
      return REVIEW_ACTION.ALLOCATE_PAYMENT;

    case RECONCILIATION_EXCEPTION_CLASS.OPENING_BALANCE_DISAGREEMENT:
      return REVIEW_ACTION.REVIEW_OPENING_BALANCE;

    case RECONCILIATION_EXCEPTION_CLASS.CLOSING_BALANCE_DISAGREEMENT:
    case RECONCILIATION_EXCEPTION_CLASS.STATEMENT_ROLL_FORWARD_FAILURE:
    case RECONCILIATION_EXCEPTION_CLASS.AP_ROLL_FORWARD_FAILURE:
      return REVIEW_ACTION.REVIEW_CLOSING_BALANCE;

    case RECONCILIATION_EXCEPTION_CLASS.WRONG_SUPPLIER_OR_ENTITY_POSTING:
    case RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_ACCOUNT_MISMATCH:
      return REVIEW_ACTION.REVIEW_ENTITY_POSTING;

    case RECONCILIATION_EXCEPTION_CLASS.AMBIGUOUS_CANDIDATE:
      return REVIEW_ACTION.REVIEW_AMBIGUOUS_CANDIDATES;

    case RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE:
      return REVIEW_ACTION.WAIT_FOR_TIMING_CUTOFF;

    default:
      return REVIEW_ACTION.REVIEW_AP_POSTING;
  }
}

function defaultExceptionExplanation(
  exceptionClass,
) {
  const messages = Object.freeze({
    [RECONCILIATION_EXCEPTION_CLASS.STATEMENT_INVOICE_MISSING_FROM_AP]:
      'A supplier-statement invoice has no reconciled AP-ledger obligation.',
    [RECONCILIATION_EXCEPTION_CLASS.AP_INVOICE_MISSING_FROM_STATEMENT]:
      'An AP-ledger invoice has no reconciled supplier-statement line.',
    [RECONCILIATION_EXCEPTION_CLASS.STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS]:
      'A supplier-statement credit has no reconciled credit in the buyer records.',
    [RECONCILIATION_EXCEPTION_CLASS.BUYER_CREDIT_MISSING_FROM_STATEMENT]:
      'A buyer-recorded credit has no reconciled supplier-statement credit.',
    [RECONCILIATION_EXCEPTION_CLASS.BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER]:
      'A buyer payment has not been reconciled to the supplier statement.',
    [RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED]:
      'A payment shown by the supplier has no reconciled buyer payment record.',
    [RECONCILIATION_EXCEPTION_CLASS.PAYMENT_NOT_SUPPORTED_BY_BANK]:
      'A buyer payment record has no reconciled bank-statement transaction. This does not prove the payment failed.',
    [RECONCILIATION_EXCEPTION_CLASS.BANK_OUTFLOW_NOT_ALLOCATED]:
      'A bank outflow has no reconciled buyer payment record or allocation.',
    [RECONCILIATION_EXCEPTION_CLASS.DUPLICATE_STATEMENT_LINE]:
      'Two or more supplier-statement lines have the same deterministic duplicate signature.',
    [RECONCILIATION_EXCEPTION_CLASS.DUPLICATE_AP_OBLIGATION]:
      'Two or more AP obligations have the same deterministic duplicate signature.',
    [RECONCILIATION_EXCEPTION_CLASS.AMOUNT_MISMATCH]:
      'The correlated records carry different monetary amounts.',
    [RECONCILIATION_EXCEPTION_CLASS.CURRENCY_MISMATCH]:
      'The correlated records use different currencies. No conversion was inferred.',
    [RECONCILIATION_EXCEPTION_CLASS.DATE_MISMATCH]:
      'The correlated records fall outside the configured date window.',
    [RECONCILIATION_EXCEPTION_CLASS.REFERENCE_MISMATCH]:
      'Amount, supplier and date evidence correlate, but the document references differ.',
    [RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_ACCOUNT_MISMATCH]:
      'The correlated records point to different supplier accounts.',
    [RECONCILIATION_EXCEPTION_CLASS.WRONG_SUPPLIER_OR_ENTITY_POSTING]:
      'Reference and amount evidence correlate, but supplier or legal-entity evidence differs.',
    [RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_PAYMENT]:
      'The payment has no confirmed allocation to an obligation.',
    [RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_CREDIT]:
      'The credit has no confirmed allocation to an obligation.',
    [RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE]:
      'The records correlate but appear in different reporting or posting periods. This is not classified as financial loss.',
    [RECONCILIATION_EXCEPTION_CLASS.AMBIGUOUS_CANDIDATE]:
      'More than one plausible reconciliation candidate exists, or the available evidence is not deterministic.',
    [RECONCILIATION_EXCEPTION_CLASS.STALE_UNRESOLVED_ITEM]:
      'The unresolved item is older than the configured aging threshold.',
  });

  return (
    messages[exceptionClass] ||
    'A reconciliation exception requires human review.'
  );
}

function createException({
  scope,
  layer,
  exceptionClass,
  lines,
  currency,
  amountMinor,
  signedDifferenceMinor = null,
  confidence =
    MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
  matchState = MATCH_STATE.UNMATCHED,
  severity = null,
  explanation = null,
  nextReviewAction = null,
  calculation = {},
  relatedMatchId = null,
  alternativeLineIds = [],
  valueState =
    RECONCILIATION_VALUE_STATE.UNQUANTIFIED_EXCEPTION,
  limitations = [],
}) {
  const sortedLines = [...lines].sort(compareIds);
  const relatedLineIds = sortedLines.map(
    (line) => line.lineId,
  );

  const exceptionId = stableRecoveryId('REX', {
    scope,
    layer,
    exceptionClass,
    relatedLineIds,
    alternativeLineIds: sortedUnique(
      alternativeLineIds,
    ),
    currency,
    amountMinor: BigInt(amountMinor).toString(),
    signedDifferenceMinor:
      signedDifferenceMinor === null
        ? null
        : BigInt(signedDifferenceMinor).toString(),
  });

  return Object.freeze({
    exceptionId,
    scope,
    layer,
    exceptionClass,
    severity:
      severity || defaultSeverity(exceptionClass),
    confidence,
    matchState,
    currency,
    amount: moneySnapshot(
      absoluteMinor(amountMinor),
      currency,
    ),
    signedDifference:
      signedDifferenceMinor === null
        ? null
        : moneySnapshot(
            signedDifferenceMinor,
            currency,
          ),
    valueState,
    explanation:
      explanation ||
      defaultExceptionExplanation(exceptionClass),
    nextReviewAction:
      nextReviewAction ||
      defaultReviewAction(exceptionClass),
    calculation: Object.freeze({
      ...calculation,
      amountMinor: BigInt(amountMinor).toString(),
      signedDifferenceMinor:
        signedDifferenceMinor === null
          ? null
          : BigInt(
              signedDifferenceMinor,
            ).toString(),
    }),
    relatedLineIds: Object.freeze(relatedLineIds),
    alternativeLineIds: Object.freeze(
      sortedUnique(alternativeLineIds),
    ),
    relatedMatchId,
    evidence: Object.freeze(
      evidenceForLines(sortedLines),
    ),
    limitations: Object.freeze(
      sortedUnique([
        ...combinedLimitations(sortedLines),
        ...limitations,
      ]),
    ),
    requiresHumanDecision: true,
  });
}

function validateOptions(options = {}) {
  const result = {
    ...DEFAULT_OPTIONS,
    ...(options || {}),
  };

  for (const field of [
    'documentDateWindowDays',
    'paymentDateWindowDays',
    'timingDifferenceWindowDays',
    'staleItemDays',
    'subsetCandidateLimit',
    'subsetSolutionLimit',
    'maximumCandidateAlternatives',
  ]) {
    if (
      !Number.isSafeInteger(result[field]) ||
      result[field] < 0
    ) {
      fail(
        'ERR_INVALID_RECONCILIATION_OPTION',
        field,
      );
    }
  }

  if (result.subsetSolutionLimit < 2) {
    fail(
      'ERR_RECONCILIATION_SUBSET_SOLUTION_LIMIT_TOO_LOW',
      'At least two solutions must be detectable to preserve ambiguity.',
    );
  }

  return Object.freeze(result);
}

function validateLines(scope, lines) {
  if (!Array.isArray(lines)) {
    fail('ERR_RECONCILIATION_LINES_ARRAY_REQUIRED');
  }

  const seen = new Set();

  for (const line of lines) {
    if (!line?.lineId) {
      fail('ERR_RECONCILIATION_LINE_ID_REQUIRED');
    }

    if (seen.has(line.lineId)) {
      fail(
        'ERR_DUPLICATE_RECONCILIATION_LINE_ID',
        line.lineId,
      );
    }

    seen.add(line.lineId);
    assertScopeIsolation(
      scope,
      line.scope,
      `reconciliation line ${line.lineId}`,
    );
  }
}

function legalEntityCompatible(left, right) {
  if (
    !left.scope.legalEntityId ||
    !right.scope.legalEntityId
  ) {
    return true;
  }

  return (
    left.scope.legalEntityId ===
    right.scope.legalEntityId
  );
}

function basePairCompatibility({
  left,
  right,
  layer,
  supplierAliases,
}) {
  if (left.currency !== right.currency) {
    return false;
  }

  if (!legalEntityCompatible(left, right)) {
    return false;
  }

  if (!familiesCompatible(left, right, layer)) {
    return false;
  }

  const supplier = supplierCompatibility(
    left,
    right,
    supplierAliases,
  );

  return supplier.compatible;
}

function deterministicPairCompatibility({
  left,
  right,
  layer,
  supplierAliases,
}) {
  if (
    !basePairCompatibility({
      left,
      right,
      layer,
      supplierAliases,
    })
  ) {
    return false;
  }

  const supplier = supplierCompatibility(
    left,
    right,
    supplierAliases,
  );

  return (
    supplier.deterministic &&
    referenceIntersection(left, right).length > 0
  );
}

function createPairMatch({
  scope,
  layer,
  left,
  right,
  method,
  supplierAliases,
}) {
  const supplier = supplierCompatibility(
    left,
    right,
    supplierAliases,
  );
  const commonReferences =
    referenceIntersection(left, right);
  const matchedAmount = minimumMinor(
    absoluteMinor(left.amountMinor),
    absoluteMinor(right.amountMinor),
  );

  return createMatch({
    scope,
    layer,
    leftLines: [left],
    rightLines: [right],
    method,
    confidence:
      MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
    state: amountsEqualForLayer(
      left,
      right,
      layer,
    )
      ? MATCH_STATE.MATCHED
      : MATCH_STATE.PARTIALLY_MATCHED,
    currency: left.currency,
    matchedAmountMinor: matchedAmount,
    commonReferences,
    supplierIdentity: supplier,
    calculation: {
      formula:
        'minimum(absolute(left_amount_minor), absolute(right_amount_minor))',
      leftAmountMinor:
        BigInt(left.amountMinor).toString(),
      rightAmountMinor:
        BigInt(right.amountMinor).toString(),
    },
  });
}

function amountsEqualForLayer(
  left,
  right,
  layer,
) {
  return amountCompatibleForLayer(
    left,
    right,
    layer,
  );
}

function duplicateSignature(
  line,
  supplierAliases,
) {
  const supplier =
    canonicalSupplierKey(line, supplierAliases) ||
    supplierNameKey(line) ||
    'UNRESOLVED_SUPPLIER';

  return [
    line.sourceKind,
    lineFamily(line),
    supplier,
    line.scope.legalEntityId ||
      'UNRESOLVED_LEGAL_ENTITY',
    line.currency,
    BigInt(line.amountMinor).toString(),
    line.normalizedReference ||
      lineReferences(line)[0] ||
      'NO_REFERENCE',
    lineDate(line) || 'NO_DATE',
  ].join('::');
}

function detectDuplicates({
  scope,
  lines,
  supplierAliases,
}) {
  const groups = new Map();

  for (const line of lines) {
    if (
      line.lineKind !==
        RECONCILIATION_LINE_KIND.INVOICE &&
      line.lineKind !==
        RECONCILIATION_LINE_KIND.CREDIT_NOTE &&
      line.lineKind !==
        RECONCILIATION_LINE_KIND.PAYMENT
    ) {
      continue;
    }

    const signature = duplicateSignature(
      line,
      supplierAliases,
    );

    if (!groups.has(signature)) {
      groups.set(signature, []);
    }

    groups.get(signature).push(line);
  }

  const duplicateLineIds = new Set();
  const duplicateGroups = [];
  const exceptions = [];

  for (const [signature, groupLines] of groups) {
    if (groupLines.length < 2) continue;

    const sorted = [...groupLines].sort(compareIds);
    const retainedLine = sorted[0];
    const duplicateLines = sorted.slice(1);

    for (const line of duplicateLines) {
      duplicateLineIds.add(line.lineId);
    }

    const isStatement = sorted.every(
      (line) =>
        line.sourceKind ===
        RECONCILIATION_SOURCE_KIND.SUPPLIER_STATEMENT,
    );

    const isApObligation = sorted.every(
      (line) =>
        line.sourceKind ===
          RECONCILIATION_SOURCE_KIND.AP_LEDGER &&
        line.lineKind ===
          RECONCILIATION_LINE_KIND.INVOICE,
    );

    if (!isStatement && !isApObligation) {
      continue;
    }

    const exceptionClass = isStatement
      ? RECONCILIATION_EXCEPTION_CLASS.DUPLICATE_STATEMENT_LINE
      : RECONCILIATION_EXCEPTION_CLASS.DUPLICATE_AP_OBLIGATION;

    const duplicateAmount = sumMinor(
      duplicateLines.map((line) =>
        absoluteMinor(line.amountMinor),
      ),
    );

    const exception = createException({
      scope,
      layer: RECONCILIATION_LAYER.STATEMENT_TO_AP,
      exceptionClass,
      lines: sorted,
      currency: retainedLine.currency,
      amountMinor: duplicateAmount,
      confidence:
        MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
      matchState: MATCH_STATE.DUPLICATED,
      valueState:
        RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
      calculation: {
        formula:
          'sum(absolute(amount_minor) for duplicate rows excluding retained row)',
        duplicateSignature: signature,
        retainedLineId: retainedLine.lineId,
        duplicateLineIds:
          duplicateLines.map(
            (line) => line.lineId,
          ),
      },
      limitations: [
        'A deterministic duplicate signature identifies repeated records, not by itself a duplicate payment or recoverable cash outcome.',
      ],
    });

    duplicateGroups.push(
      Object.freeze({
        duplicateGroupId: stableRecoveryId(
          'RDUP',
          {
            scope,
            signature,
            lineIds: sorted.map(
              (line) => line.lineId,
            ),
          },
        ),
        signature,
        retainedLineId: retainedLine.lineId,
        duplicateLineIds: Object.freeze(
          duplicateLines.map(
            (line) => line.lineId,
          ),
        ),
        exceptionId: exception.exceptionId,
      }),
    );

    exceptions.push(exception);
  }

  return Object.freeze({
    duplicateLineIds,
    duplicateGroups: Object.freeze(
      duplicateGroups,
    ),
    exceptions: Object.freeze(exceptions),
  });
}

function candidatePairs({
  leftLines,
  rightLines,
  layer,
  supplierAliases,
  requireReference = true,
  requireAmount = true,
}) {
  const pairs = [];

  for (const left of leftLines) {
    for (const right of rightLines) {
      if (
        !basePairCompatibility({
          left,
          right,
          layer,
          supplierAliases,
        })
      ) {
        continue;
      }

      const commonReferences =
        referenceIntersection(left, right);

      if (
        requireReference &&
        commonReferences.length === 0
      ) {
        continue;
      }

      if (
        requireAmount &&
        !amountCompatibleForLayer(
          left,
          right,
          layer,
        )
      ) {
        continue;
      }

      pairs.push(
        Object.freeze({
          left,
          right,
          commonReferences,
          supplier: supplierCompatibility(
            left,
            right,
            supplierAliases,
          ),
        }),
      );
    }
  }

  return pairs;
}

function mutualUniquePairs(pairs) {
  const byLeft = new Map();
  const byRight = new Map();

  for (const pair of pairs) {
    if (!byLeft.has(pair.left.lineId)) {
      byLeft.set(pair.left.lineId, []);
    }

    if (!byRight.has(pair.right.lineId)) {
      byRight.set(pair.right.lineId, []);
    }

    byLeft.get(pair.left.lineId).push(pair);
    byRight.get(pair.right.lineId).push(pair);
  }

  return pairs
    .filter(
      (pair) =>
        byLeft.get(pair.left.lineId).length === 1 &&
        byRight.get(pair.right.lineId).length === 1,
    )
    .sort((left, right) => {
      const leftOrder =
        left.left.lineId.localeCompare(
          right.left.lineId,
        );

      return leftOrder !== 0
        ? leftOrder
        : left.right.lineId.localeCompare(
            right.right.lineId,
          );
    });
}

function findSubsetSolutions({
  candidates,
  targetMinor,
  layer,
  maximumCandidates,
  solutionLimit,
}) {
  const sortedCandidates = [...candidates]
    .sort(compareIds)
    .slice(0, maximumCandidates);
  const target = BigInt(targetMinor);
  const solutions = [];

  function visit(index, total, selected) {
    if (solutions.length >= solutionLimit) return;

    if (
      selected.length >= 2 &&
      total === target
    ) {
      solutions.push([...selected]);
      return;
    }

    if (index >= sortedCandidates.length) return;

    const current = sortedCandidates[index];
    const amount = amountForLayer(current, layer);

    visit(
      index + 1,
      total + amount,
      [...selected, current],
    );

    visit(index + 1, total, selected);
  }

  visit(0, 0n, []);
  return solutions;
}

function sharedReferencesAcrossGroup(
  anchor,
  candidates,
) {
  const references = new Set();

  for (const candidate of candidates) {
    for (const reference of referenceIntersection(
      anchor,
      candidate,
    )) {
      references.add(reference);
    }
  }

  return [...references].sort();
}

function consumeMatch(
  match,
  consumedLeft,
  consumedRight,
  matches,
) {
  for (const lineId of match.leftLineIds) {
    consumedLeft.add(lineId);
  }

  for (const lineId of match.rightLineIds) {
    consumedRight.add(lineId);
  }

  matches.push(match);
}

function availableLines(lines, consumed) {
  return lines.filter(
    (line) => !consumed.has(line.lineId),
  );
}

function runExactOneToOne({
  scope,
  layer,
  leftLines,
  rightLines,
  supplierAliases,
  consumedLeft,
  consumedRight,
  matches,
}) {
  const pairs = candidatePairs({
    leftLines: availableLines(
      leftLines,
      consumedLeft,
    ),
    rightLines: availableLines(
      rightLines,
      consumedRight,
    ),
    layer,
    supplierAliases,
    requireReference: true,
    requireAmount: true,
  }).filter(
    (pair) => pair.supplier.deterministic,
  );

  for (const pair of mutualUniquePairs(pairs)) {
    if (
      consumedLeft.has(pair.left.lineId) ||
      consumedRight.has(pair.right.lineId)
    ) {
      continue;
    }

    const method =
      hasExplicitAllocationIntersection(
        pair.left,
        pair.right,
      )
        ? MATCH_METHOD.EXPLICIT_ALLOCATION_REFERENCE
        : MATCH_METHOD.EXACT_NORMALIZED_REFERENCE;

    consumeMatch(
      createPairMatch({
        scope,
        layer,
        left: pair.left,
        right: pair.right,
        method,
        supplierAliases,
      }),
      consumedLeft,
      consumedRight,
      matches,
    );
  }
}

function runOneToMany({
  scope,
  layer,
  leftLines,
  rightLines,
  supplierAliases,
  options,
  consumedLeft,
  consumedRight,
  matches,
}) {
  for (const left of availableLines(
    leftLines,
    consumedLeft,
  ).sort(compareIds)) {
    const candidates = availableLines(
      rightLines,
      consumedRight,
    ).filter((right) =>
      deterministicPairCompatibility({
        left,
        right,
        layer,
        supplierAliases,
      }),
    );

    if (candidates.length < 2) continue;

    const solutions = findSubsetSolutions({
      candidates,
      targetMinor: amountForLayer(left, layer),
      layer,
      maximumCandidates:
        options.subsetCandidateLimit,
      solutionLimit: options.subsetSolutionLimit,
    });

    if (solutions.length !== 1) continue;

    const selected = solutions[0];
    const supplier = supplierCompatibility(
      left,
      selected[0],
      supplierAliases,
    );

    const match = createMatch({
      scope,
      layer,
      leftLines: [left],
      rightLines: selected,
      method:
        MATCH_METHOD.ONE_TO_MANY_REFERENCE_TOTAL,
      confidence:
        MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
      state: MATCH_STATE.MATCHED,
      currency: left.currency,
      matchedAmountMinor: absoluteMinor(
        left.amountMinor,
      ),
      commonReferences:
        sharedReferencesAcrossGroup(
          left,
          selected,
        ),
      supplierIdentity: supplier,
      calculation: {
        formula:
          'left_amount_minor = sum(right_amount_minor)',
        leftAmountMinor:
          amountForLayer(left, layer).toString(),
        rightAmountMinor: totalForLayer(
          selected,
          layer,
        ).toString(),
        groupedLineCount: selected.length,
      },
    });

    consumeMatch(
      match,
      consumedLeft,
      consumedRight,
      matches,
    );
  }
}

function runManyToOne({
  scope,
  layer,
  leftLines,
  rightLines,
  supplierAliases,
  options,
  consumedLeft,
  consumedRight,
  matches,
}) {
  for (const right of availableLines(
    rightLines,
    consumedRight,
  ).sort(compareIds)) {
    const candidates = availableLines(
      leftLines,
      consumedLeft,
    ).filter((left) =>
      deterministicPairCompatibility({
        left,
        right,
        layer,
        supplierAliases,
      }),
    );

    if (candidates.length < 2) continue;

    const solutions = findSubsetSolutions({
      candidates,
      targetMinor: amountForLayer(right, layer),
      layer,
      maximumCandidates:
        options.subsetCandidateLimit,
      solutionLimit: options.subsetSolutionLimit,
    });

    if (solutions.length !== 1) continue;

    const selected = solutions[0];
    const supplier = supplierCompatibility(
      selected[0],
      right,
      supplierAliases,
    );

    const match = createMatch({
      scope,
      layer,
      leftLines: selected,
      rightLines: [right],
      method:
        MATCH_METHOD.MANY_TO_ONE_REFERENCE_TOTAL,
      confidence:
        MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
      state: MATCH_STATE.MATCHED,
      currency: right.currency,
      matchedAmountMinor: absoluteMinor(
        right.amountMinor,
      ),
      commonReferences:
        sharedReferencesAcrossGroup(
          right,
          selected,
        ),
      supplierIdentity: supplier,
      calculation: {
        formula:
          'sum(left_amount_minor) = right_amount_minor',
        leftAmountMinor: totalForLayer(
          selected,
          layer,
        ).toString(),
        rightAmountMinor:
          amountForLayer(right, layer).toString(),
        groupedLineCount: selected.length,
      },
    });

    consumeMatch(
      match,
      consumedLeft,
      consumedRight,
      matches,
    );
  }
}

function runPartialReferenceMatches({
  scope,
  layer,
  leftLines,
  rightLines,
  supplierAliases,
  consumedLeft,
  consumedRight,
  matches,
  exceptions,
}) {
  const pairs = candidatePairs({
    leftLines: availableLines(
      leftLines,
      consumedLeft,
    ),
    rightLines: availableLines(
      rightLines,
      consumedRight,
    ),
    layer,
    supplierAliases,
    requireReference: true,
    requireAmount: false,
  }).filter(
    (pair) =>
      pair.supplier.deterministic &&
      !amountCompatibleForLayer(
        pair.left,
        pair.right,
        layer,
      ),
  );

  for (const pair of mutualUniquePairs(pairs)) {
    if (
      consumedLeft.has(pair.left.lineId) ||
      consumedRight.has(pair.right.lineId)
    ) {
      continue;
    }

    const match = createPairMatch({
      scope,
      layer,
      left: pair.left,
      right: pair.right,
      method:
        MATCH_METHOD.PARTIAL_SETTLEMENT_REFERENCE,
      supplierAliases,
    });

    consumeMatch(
      match,
      consumedLeft,
      consumedRight,
      matches,
    );

    const leftAmount = amountForLayer(
      pair.left,
      layer,
    );
    const rightAmount = amountForLayer(
      pair.right,
      layer,
    );
    const difference = leftAmount - rightAmount;

    exceptions.push(
      createException({
        scope,
        layer,
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.AMOUNT_MISMATCH,
        lines: [pair.left, pair.right],
        currency: pair.left.currency,
        amountMinor: absoluteMinor(difference),
        signedDifferenceMinor: difference,
        confidence:
          MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
        matchState: MATCH_STATE.PARTIALLY_MATCHED,
        relatedMatchId: match.matchId,
        valueState:
          RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
        calculation: {
          formula:
            'left_comparable_amount_minor - right_comparable_amount_minor',
          leftAmountMinor: leftAmount.toString(),
          rightAmountMinor: rightAmount.toString(),
          matchedAmountMinor:
            match.matchedAmount.amountMinor,
        },
        limitations: [
          'The difference is an exposure requiring review, not a proven recoverable amount.',
        ],
      }),
    );
  }
}

function correlatedCandidateScore({
  left,
  right,
  layer,
  supplierAliases,
  dateWindowDays,
}) {
  if (left.currency !== right.currency) {
    return null;
  }

  if (!legalEntityCompatible(left, right)) {
    return null;
  }

  if (!familiesCompatible(left, right, layer)) {
    return null;
  }

  if (
    !amountCompatibleForLayer(
      left,
      right,
      layer,
    )
  ) {
    return null;
  }

  const supplier = supplierCompatibility(
    left,
    right,
    supplierAliases,
  );

  if (!supplier.compatible) return null;

  const dayDifference = absoluteDaysBetween(
    left,
    right,
  );

  if (
    dayDifference !== null &&
    dayDifference > dateWindowDays
  ) {
    return null;
  }

  const commonReferences =
    referenceIntersection(left, right);
  let score = 0;
  const evidence = [];

  if (supplier.deterministic) {
    score += 40;
    evidence.push(
      'DETERMINISTIC_SUPPLIER_IDENTITY',
    );
  } else {
    score += 15;
    evidence.push('NORMALIZED_SUPPLIER_NAME');
  }

  score += 35;
  evidence.push('EXACT_CURRENCY_AMOUNT');

  if (commonReferences.length > 0) {
    score += 20;
    evidence.push('SHARED_REFERENCE');
  }

  if (dayDifference !== null) {
    score += Math.max(
      0,
      15 -
        Math.min(dayDifference, dateWindowDays),
    );
    evidence.push(
      `DATE_DISTANCE_${dayDifference}_DAYS`,
    );
  } else {
    evidence.push('DATE_EVIDENCE_MISSING');
  }

  return Object.freeze({
    score,
    evidence: Object.freeze(evidence),
    supplier,
    commonReferences,
    dayDifference,
  });
}

function runCandidateCorrelation({
  scope,
  layer,
  leftLines,
  rightLines,
  supplierAliases,
  options,
  dateWindowDays,
  consumedLeft,
  consumedRight,
  matches,
  exceptions,
}) {
  for (const left of availableLines(
    leftLines,
    consumedLeft,
  ).sort(compareIds)) {
    const candidates = availableLines(
      rightLines,
      consumedRight,
    )
      .map((right) => ({
        right,
        correlation: correlatedCandidateScore({
          left,
          right,
          layer,
          supplierAliases,
          dateWindowDays,
        }),
      }))
      .filter((item) => item.correlation)
      .sort(
        (first, second) =>
          second.correlation.score -
            first.correlation.score ||
          first.right.lineId.localeCompare(
            second.right.lineId,
          ),
      )
      .slice(
        0,
        options.maximumCandidateAlternatives,
      );

    if (candidates.length === 0) continue;

    const highestScore =
      candidates[0].correlation.score;
    const highestCandidates = candidates.filter(
      (item) =>
        item.correlation.score === highestScore,
    );

    if (highestCandidates.length === 1) {
      const candidate = highestCandidates[0];
      const match = createMatch({
        scope,
        layer,
        leftLines: [left],
        rightLines: [candidate.right],
        method:
          MATCH_METHOD.AMOUNT_DATE_SUPPLIER_CANDIDATE,
        confidence:
          MATCH_CONFIDENCE.MEDIUM_CORRELATED,
        state: MATCH_STATE.CANDIDATE,
        currency: left.currency,
        matchedAmountMinor: absoluteMinor(
          left.amountMinor,
        ),
        commonReferences:
          candidate.correlation.commonReferences,
        supplierIdentity:
          candidate.correlation.supplier,
        calculation: {
          formula:
            'candidate_score from supplier, amount, currency, reference and date evidence',
          candidateScore:
            candidate.correlation.score,
          evidence:
            candidate.correlation.evidence,
          dayDifference:
            candidate.correlation.dayDifference,
        },
        limitations: [
          'Candidate correlation is not a confirmed accounting allocation.',
          'A human decision is required before this candidate can suppress unmatched exceptions.',
        ],
      });

      consumeMatch(
        match,
        consumedLeft,
        consumedRight,
        matches,
      );

      exceptions.push(
        createException({
          scope,
          layer,
          exceptionClass:
            RECONCILIATION_EXCEPTION_CLASS.AMBIGUOUS_CANDIDATE,
          lines: [left, candidate.right],
          currency: left.currency,
          amountMinor: absoluteMinor(
            left.amountMinor,
          ),
          confidence:
            MATCH_CONFIDENCE.MEDIUM_CORRELATED,
          matchState: MATCH_STATE.CANDIDATE,
          relatedMatchId: match.matchId,
          calculation: {
            formula:
              'single highest-ranked non-deterministic candidate',
            candidateScore:
              candidate.correlation.score,
            evidence:
              candidate.correlation.evidence,
          },
        }),
      );

      continue;
    }

    const alternativeLines = highestCandidates.map(
      (item) => item.right,
    );

    const match = createMatch({
      scope,
      layer,
      leftLines: [left],
      rightLines: alternativeLines,
      method:
        MATCH_METHOD.AMOUNT_DATE_SUPPLIER_CANDIDATE,
      confidence:
        MATCH_CONFIDENCE.AMBIGUOUS_REQUIRES_REVIEW,
      state: MATCH_STATE.AMBIGUOUS,
      currency: left.currency,
      matchedAmountMinor: absoluteMinor(
        left.amountMinor,
      ),
      commonReferences: sortedUnique(
        alternativeLines.flatMap((right) =>
          referenceIntersection(left, right),
        ),
      ),
      supplierIdentity:
        highestCandidates[0].correlation.supplier,
      calculation: {
        formula:
          'multiple candidates share the highest correlation score',
        highestCandidateScore: highestScore,
        candidateCount:
          highestCandidates.length,
        candidateLineIds:
          alternativeLines.map(
            (line) => line.lineId,
          ),
      },
      limitations: [
        'No candidate was selected because multiple alternatives have equal evidential support.',
      ],
    });

    consumedLeft.add(left.lineId);
    matches.push(match);

    exceptions.push(
      createException({
        scope,
        layer,
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.AMBIGUOUS_CANDIDATE,
        lines: [left, ...alternativeLines],
        currency: left.currency,
        amountMinor: absoluteMinor(
          left.amountMinor,
        ),
        confidence:
          MATCH_CONFIDENCE.AMBIGUOUS_REQUIRES_REVIEW,
        matchState: MATCH_STATE.AMBIGUOUS,
        relatedMatchId: match.matchId,
        alternativeLineIds:
          alternativeLines.map(
            (line) => line.lineId,
          ),
        calculation: {
          formula:
            'multiple candidates share the highest correlation score',
          highestCandidateScore: highestScore,
          candidateCount:
            highestCandidates.length,
        },
      }),
    );
  }
}

function detectTimingCounterpart({
  line,
  opposingLines,
  layer,
  supplierAliases,
  dateWindowDays,
  timingDifferenceWindowDays,
}) {
  const candidates = opposingLines
    .map((opposing) => {
      if (
        !basePairCompatibility({
          left: line,
          right: opposing,
          layer,
          supplierAliases,
        })
      ) {
        return null;
      }

      if (
        !amountCompatibleForLayer(
          line,
          opposing,
          layer,
        )
      ) {
        return null;
      }

      const commonReferences =
        referenceIntersection(line, opposing);

      if (commonReferences.length === 0) {
        return null;
      }

      const dayDifference = absoluteDaysBetween(
        line,
        opposing,
      );

      if (
        dayDifference === null ||
        dayDifference <= dateWindowDays ||
        dayDifference >
          timingDifferenceWindowDays
      ) {
        return null;
      }

      return {
        opposing,
        commonReferences,
        dayDifference,
      };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        left.dayDifference -
          right.dayDifference ||
        left.opposing.lineId.localeCompare(
          right.opposing.lineId,
        ),
    );

  return candidates.length === 1
    ? candidates[0]
    : null;
}

function detectMismatchHint({
  line,
  opposingLines,
  layer,
  supplierAliases,
  dateWindowDays,
  timingDifferenceWindowDays,
}) {
  const timing = detectTimingCounterpart({
    line,
    opposingLines,
    layer,
    supplierAliases,
    dateWindowDays,
    timingDifferenceWindowDays,
  });

  if (timing) {
    return Object.freeze({
      exceptionClass:
        RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE,
      relatedLines: [line, timing.opposing],
      amountMinor: absoluteMinor(line.amountMinor),
      signedDifferenceMinor: null,
      confidence:
        MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
      matchState: MATCH_STATE.TIMING_DIFFERENCE,
      calculation: {
        formula:
          'exact supplier, currency, amount and reference outside normal date window but inside timing window',
        dayDifference: timing.dayDifference,
        dateWindowDays,
        timingDifferenceWindowDays,
        commonReferences:
          timing.commonReferences,
      },
    });
  }

  const references = lineReferences(line);

  if (references.length > 0) {
    const currencyMismatch = opposingLines.find(
      (opposing) => {
        const supplier = supplierCompatibility(
          line,
          opposing,
          supplierAliases,
        );

        return (
          supplier.compatible &&
          familiesCompatible(
            line,
            opposing,
            layer,
          ) &&
          referenceIntersection(
            line,
            opposing,
          ).length > 0 &&
          line.currency !== opposing.currency &&
          absoluteAmountsEqual(line, opposing)
        );
      },
    );

    if (currencyMismatch) {
      return Object.freeze({
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.CURRENCY_MISMATCH,
        relatedLines: [line, currencyMismatch],
        amountMinor: absoluteMinor(line.amountMinor),
        signedDifferenceMinor: null,
        confidence:
          MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
        matchState: MATCH_STATE.UNMATCHED,
        calculation: {
          formula:
            'shared supplier, reference and absolute amount with different currencies',
          leftCurrency: line.currency,
          rightCurrency:
            currencyMismatch.currency,
        },
      });
    }

    const supplierMismatch = opposingLines.find(
      (opposing) =>
        line.currency === opposing.currency &&
        familiesCompatible(
          line,
          opposing,
          layer,
        ) &&
        referenceIntersection(
          line,
          opposing,
        ).length > 0 &&
        amountCompatibleForLayer(
          line,
          opposing,
          layer,
        ) &&
        !supplierCompatibility(
          line,
          opposing,
          supplierAliases,
        ).compatible,
    );

    if (supplierMismatch) {
      return Object.freeze({
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.WRONG_SUPPLIER_OR_ENTITY_POSTING,
        relatedLines: [line, supplierMismatch],
        amountMinor: absoluteMinor(line.amountMinor),
        signedDifferenceMinor: null,
        confidence:
          MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
        matchState: MATCH_STATE.UNMATCHED,
        calculation: {
          formula:
            'shared currency, amount and reference with incompatible supplier identity',
          commonReferences:
            referenceIntersection(
              line,
              supplierMismatch,
            ),
        },
      });
    }

    const amountMismatch = opposingLines.find(
      (opposing) => {
        const supplier = supplierCompatibility(
          line,
          opposing,
          supplierAliases,
        );

        return (
          supplier.compatible &&
          line.currency === opposing.currency &&
          familiesCompatible(
            line,
            opposing,
            layer,
          ) &&
          referenceIntersection(
            line,
            opposing,
          ).length > 0 &&
          !amountCompatibleForLayer(
            line,
            opposing,
            layer,
          )
        );
      },
    );

    if (amountMismatch) {
      const leftAmount = amountForLayer(
        line,
        layer,
      );
      const rightAmount = amountForLayer(
        amountMismatch,
        layer,
      );

      return Object.freeze({
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.AMOUNT_MISMATCH,
        relatedLines: [line, amountMismatch],
        amountMinor: absoluteMinor(
          leftAmount - rightAmount,
        ),
        signedDifferenceMinor:
          leftAmount - rightAmount,
        confidence:
          MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
        matchState: MATCH_STATE.PARTIALLY_MATCHED,
        calculation: {
          formula:
            'left_comparable_amount_minor - right_comparable_amount_minor',
          leftAmountMinor: leftAmount.toString(),
          rightAmountMinor:
            rightAmount.toString(),
          commonReferences:
            referenceIntersection(
              line,
              amountMismatch,
            ),
        },
      });
    }
  }

  const referenceMismatch = opposingLines.find(
    (opposing) => {
      const supplier = supplierCompatibility(
        line,
        opposing,
        supplierAliases,
      );
      const dayDifference = absoluteDaysBetween(
        line,
        opposing,
      );

      return (
        supplier.compatible &&
        line.currency === opposing.currency &&
        familiesCompatible(
          line,
          opposing,
          layer,
        ) &&
        amountCompatibleForLayer(
          line,
          opposing,
          layer,
        ) &&
        referenceIntersection(
          line,
          opposing,
        ).length === 0 &&
        dayDifference !== null &&
        dayDifference <= dateWindowDays
      );
    },
  );

  if (referenceMismatch) {
    return Object.freeze({
      exceptionClass:
        RECONCILIATION_EXCEPTION_CLASS.REFERENCE_MISMATCH,
      relatedLines: [line, referenceMismatch],
      amountMinor: absoluteMinor(line.amountMinor),
      signedDifferenceMinor: null,
      confidence:
        MATCH_CONFIDENCE.MEDIUM_CORRELATED,
      matchState: MATCH_STATE.CANDIDATE,
      calculation: {
        formula:
          'same supplier, currency and amount inside date window with no shared reference',
        dayDifference: absoluteDaysBetween(
          line,
          referenceMismatch,
        ),
      },
    });
  }

  return null;
}

function defaultUnmatchedClass({
  line,
  side,
  layer,
}) {
  if (
    layer ===
    RECONCILIATION_LAYER.STATEMENT_TO_AP
  ) {
    if (side === 'LEFT') {
      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.INVOICE
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.STATEMENT_INVOICE_MISSING_FROM_AP;
      }

      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.CREDIT_NOTE
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS;
      }

      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.PAYMENT
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED;
      }
    }

    if (side === 'RIGHT') {
      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.INVOICE
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.AP_INVOICE_MISSING_FROM_STATEMENT;
      }

      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.CREDIT_NOTE
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.BUYER_CREDIT_MISSING_FROM_STATEMENT;
      }

      if (
        line.lineKind ===
        RECONCILIATION_LINE_KIND.PAYMENT
      ) {
        return RECONCILIATION_EXCEPTION_CLASS.BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER;
      }
    }
  }

  if (
    layer ===
    RECONCILIATION_LAYER.STATEMENT_PAYMENT_TO_BUYER_PAYMENT
  ) {
    return side === 'LEFT'
      ? RECONCILIATION_EXCEPTION_CLASS.SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED
      : RECONCILIATION_EXCEPTION_CLASS.BUYER_PAYMENT_NOT_REFLECTED_BY_SUPPLIER;
  }

  if (
    layer ===
    RECONCILIATION_LAYER.PAYMENT_TO_BANK
  ) {
    return side === 'LEFT'
      ? RECONCILIATION_EXCEPTION_CLASS.PAYMENT_NOT_SUPPORTED_BY_BANK
      : RECONCILIATION_EXCEPTION_CLASS.BANK_OUTFLOW_NOT_ALLOCATED;
  }

  if (
    line.lineKind ===
    RECONCILIATION_LINE_KIND.CREDIT_NOTE
  ) {
    return RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_CREDIT;
  }

  if (
    line.lineKind ===
    RECONCILIATION_LINE_KIND.PAYMENT
  ) {
    return RECONCILIATION_EXCEPTION_CLASS.UNALLOCATED_PAYMENT;
  }

  return RECONCILIATION_EXCEPTION_CLASS.REFERENCE_MISMATCH;
}

function createUnmatchedExceptions({
  scope,
  layer,
  side,
  lines,
  opposingLines,
  supplierAliases,
  options,
  dateWindowDays,
  consumed,
  exceptionedLineIds,
  asOfDate,
}) {
  const exceptions = [];

  for (const line of availableLines(
    lines,
    consumed,
  ).sort(compareIds)) {
    if (exceptionedLineIds.has(line.lineId)) {
      continue;
    }

    const hint = detectMismatchHint({
      line,
      opposingLines,
      layer,
      supplierAliases,
      dateWindowDays,
      timingDifferenceWindowDays:
        options.timingDifferenceWindowDays,
    });

    if (hint) {
      const exception = createException({
        scope,
        layer,
        exceptionClass: hint.exceptionClass,
        lines: hint.relatedLines,
        currency: line.currency,
        amountMinor: hint.amountMinor,
        signedDifferenceMinor:
          hint.signedDifferenceMinor,
        confidence: hint.confidence,
        matchState: hint.matchState,
        valueState:
          hint.exceptionClass ===
          RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE
            ? RECONCILIATION_VALUE_STATE.UNQUANTIFIED_EXCEPTION
            : RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
        calculation: hint.calculation,
        limitations:
          hint.exceptionClass ===
          RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE
            ? [
                'Timing differences are not counted as leakage or recoverable value.',
              ]
            : [
                'The exception amount is potential exposure, not verified recovery.',
              ],
      });

      exceptions.push(exception);

      for (const relatedLine of hint.relatedLines) {
        exceptionedLineIds.add(
          relatedLine.lineId,
        );
      }

      continue;
    }

    const exceptionClass =
      defaultUnmatchedClass({
        line,
        side,
        layer,
      });

    const exception = createException({
      scope,
      layer,
      exceptionClass,
      lines: [line],
      currency: line.currency,
      amountMinor: absoluteMinor(
        line.amountMinor,
      ),
      confidence:
        MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
      matchState: MATCH_STATE.UNMATCHED,
      valueState:
        RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
      calculation: {
        formula:
          'absolute(unmatched_line_amount_minor)',
        side,
        lineAmountMinor:
          BigInt(line.amountMinor).toString(),
      },
      limitations: [
        'An unmatched amount is potential exposure and does not establish recoverability.',
      ],
    });

    exceptions.push(exception);
    exceptionedLineIds.add(line.lineId);

    const ageDays =
      asOfDate && lineDate(line)
        ? daysBetweenIso(
            lineDate(line),
            asOfDate,
          )
        : null;

    if (
      ageDays !== null &&
      ageDays > options.staleItemDays &&
      exceptionClass !==
        RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE
    ) {
      exceptions.push(
        createException({
          scope,
          layer,
          exceptionClass:
            RECONCILIATION_EXCEPTION_CLASS.STALE_UNRESOLVED_ITEM,
          lines: [line],
          currency: line.currency,
          amountMinor: absoluteMinor(
            line.amountMinor,
          ),
          confidence:
            MATCH_CONFIDENCE.HIGH_DETERMINISTIC,
          matchState: MATCH_STATE.UNMATCHED,
          severity: EXCEPTION_SEVERITY.MEDIUM,
          valueState:
            RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
          calculation: {
            formula:
              'as_of_date - best_available_line_date',
            asOfDate,
            lineDate: lineDate(line),
            ageDays,
            staleItemDays:
              options.staleItemDays,
          },
          limitations: [
            'Age increases review priority but does not prove that the amount is owed or recoverable.',
          ],
        }),
      );
    }
  }

  return exceptions;
}

function filterLayerLines(
  lines,
  sourceKinds,
  lineKinds,
  duplicateLineIds,
) {
  const sources = new Set(sourceKinds);
  const kinds = new Set(lineKinds);

  return lines.filter(
    (line) =>
      sources.has(line.sourceKind) &&
      kinds.has(line.lineKind) &&
      !duplicateLineIds.has(line.lineId),
  );
}

function sourceKindsPresent(lines) {
  return new Set(
    lines.map((line) => line.sourceKind),
  );
}

function coverageForLayer({
  specification,
  allLines,
  leftLines,
  rightLines,
}) {
  const present = sourceKindsPresent(allLines);
  const availableLeftSources =
    specification.leftSourceKinds.filter(
      (kind) => present.has(kind),
    );
  const availableRightSources =
    specification.rightSourceKinds.filter(
      (kind) => present.has(kind),
    );

  if (
    availableLeftSources.length === 0 ||
    availableRightSources.length === 0
  ) {
    return Object.freeze({
      state:
        COVERAGE_STATE.NOT_PERFORMED_MISSING_SOURCE,
      availableLeftSources:
        Object.freeze(availableLeftSources),
      availableRightSources:
        Object.freeze(availableRightSources),
      requiredLeftSourceAlternatives:
        specification.leftSourceKinds,
      requiredRightSourceAlternatives:
        specification.rightSourceKinds,
      leftLineCount: leftLines.length,
      rightLineCount: rightLines.length,
      limitations: Object.freeze([
        'The reconciliation layer was not performed because at least one required source side is absent.',
      ]),
    });
  }

  if (
    leftLines.length === 0 ||
    rightLines.length === 0
  ) {
    return Object.freeze({
      state:
        COVERAGE_STATE.NOT_PERFORMED_INVALID_SOURCE,
      availableLeftSources:
        Object.freeze(availableLeftSources),
      availableRightSources:
        Object.freeze(availableRightSources),
      requiredLeftSourceAlternatives:
        specification.leftSourceKinds,
      requiredRightSourceAlternatives:
        specification.rightSourceKinds,
      leftLineCount: leftLines.length,
      rightLineCount: rightLines.length,
      limitations: Object.freeze([
        'Required source categories exist, but no eligible normalized lines were available for this layer.',
      ]),
    });
  }

  const incompleteEvidence = [
    ...leftLines,
    ...rightLines,
  ].some((line) => !line.evidence);

  return Object.freeze({
    state: incompleteEvidence
      ? COVERAGE_STATE.PARTIAL
      : COVERAGE_STATE.PERFORMED,
    availableLeftSources:
      Object.freeze(availableLeftSources),
    availableRightSources:
      Object.freeze(availableRightSources),
    requiredLeftSourceAlternatives:
      specification.leftSourceKinds,
    requiredRightSourceAlternatives:
      specification.rightSourceKinds,
    leftLineCount: leftLines.length,
    rightLineCount: rightLines.length,
    limitations: Object.freeze(
      incompleteEvidence
        ? [
            'One or more eligible lines lack source evidence pointers.',
          ]
        : [],
    ),
  });
}

function runLayer({
  scope,
  specification,
  lines,
  duplicateLineIds,
  supplierAliases,
  options,
  asOfDate,
}) {
  const leftLines = filterLayerLines(
    lines,
    specification.leftSourceKinds,
    specification.leftLineKinds,
    duplicateLineIds,
  );
  const rightLines = filterLayerLines(
    lines,
    specification.rightSourceKinds,
    specification.rightLineKinds,
    duplicateLineIds,
  );
  const coverage = coverageForLayer({
    specification,
    allLines: lines,
    leftLines,
    rightLines,
  });

  if (
    coverage.state ===
      COVERAGE_STATE.NOT_PERFORMED_MISSING_SOURCE ||
    coverage.state ===
      COVERAGE_STATE.NOT_PERFORMED_INVALID_SOURCE
  ) {
    return Object.freeze({
      layer: specification.layer,
      coverage,
      matches: Object.freeze([]),
      exceptions: Object.freeze([]),
      summary: Object.freeze({
        leftLineCount: leftLines.length,
        rightLineCount: rightLines.length,
        matchedCount: 0,
        candidateCount: 0,
        ambiguousCount: 0,
        exceptionCount: 0,
      }),
    });
  }

  const consumedLeft = new Set();
  const consumedRight = new Set();
  const matches = [];
  const exceptions = [];
  const dateWindowDays =
    options[specification.dateWindowOption];

  runExactOneToOne({
    scope,
    layer: specification.layer,
    leftLines,
    rightLines,
    supplierAliases,
    consumedLeft,
    consumedRight,
    matches,
  });

  runOneToMany({
    scope,
    layer: specification.layer,
    leftLines,
    rightLines,
    supplierAliases,
    options,
    consumedLeft,
    consumedRight,
    matches,
  });

  runManyToOne({
    scope,
    layer: specification.layer,
    leftLines,
    rightLines,
    supplierAliases,
    options,
    consumedLeft,
    consumedRight,
    matches,
  });

  runPartialReferenceMatches({
    scope,
    layer: specification.layer,
    leftLines,
    rightLines,
    supplierAliases,
    consumedLeft,
    consumedRight,
    matches,
    exceptions,
  });

  runCandidateCorrelation({
    scope,
    layer: specification.layer,
    leftLines,
    rightLines,
    supplierAliases,
    options,
    dateWindowDays,
    consumedLeft,
    consumedRight,
    matches,
    exceptions,
  });

  const exceptionedLineIds = new Set(
    exceptions.flatMap(
      (exception) => exception.relatedLineIds,
    ),
  );

  exceptions.push(
    ...createUnmatchedExceptions({
      scope,
      layer: specification.layer,
      side: 'LEFT',
      lines: leftLines,
      opposingLines: rightLines,
      supplierAliases,
      options,
      dateWindowDays,
      consumed: consumedLeft,
      exceptionedLineIds,
      asOfDate,
    }),
  );

  exceptions.push(
    ...createUnmatchedExceptions({
      scope,
      layer: specification.layer,
      side: 'RIGHT',
      lines: rightLines,
      opposingLines: leftLines,
      supplierAliases,
      options,
      dateWindowDays,
      consumed: consumedRight,
      exceptionedLineIds,
      asOfDate,
    }),
  );

  return Object.freeze({
    layer: specification.layer,
    coverage,
    matches: Object.freeze(matches),
    exceptions: Object.freeze(exceptions),
    summary: Object.freeze({
      leftLineCount: leftLines.length,
      rightLineCount: rightLines.length,
      matchedCount: matches.filter(
        (match) =>
          match.state === MATCH_STATE.MATCHED ||
          match.state ===
            MATCH_STATE.PARTIALLY_MATCHED,
      ).length,
      candidateCount: matches.filter(
        (match) =>
          match.state === MATCH_STATE.CANDIDATE,
      ).length,
      ambiguousCount: matches.filter(
        (match) =>
          match.state === MATCH_STATE.AMBIGUOUS,
      ).length,
      unmatchedLeftCount:
        leftLines.length - consumedLeft.size,
      unmatchedRightCount:
        rightLines.length - consumedRight.size,
      exceptionCount: exceptions.length,
    }),
  });
}

function summarizeByCurrency(
  matches,
  exceptions,
) {
  const currencies = new Map();

  function entry(currency) {
    if (!currencies.has(currency)) {
      currencies.set(currency, {
        currency,
        deterministicMatchedMinor: 0n,
        candidateMinor: 0n,
        ambiguousMinor: 0n,
        potentialExposureMinor: 0n,
        timingDifferenceMinor: 0n,
        exceptionCount: 0,
      });
    }

    return currencies.get(currency);
  }

  for (const match of matches) {
    const current = entry(match.currency);
    const amount = BigInt(
      match.matchedAmount.amountMinor,
    );

    if (
      match.state === MATCH_STATE.MATCHED ||
      match.state ===
        MATCH_STATE.PARTIALLY_MATCHED
    ) {
      current.deterministicMatchedMinor += amount;
    } else if (
      match.state === MATCH_STATE.CANDIDATE
    ) {
      current.candidateMinor += amount;
    } else if (
      match.state === MATCH_STATE.AMBIGUOUS
    ) {
      current.ambiguousMinor += amount;
    }
  }

  for (const exception of exceptions) {
    const current = entry(exception.currency);
    const amount = BigInt(
      exception.amount.amountMinor,
    );

    current.exceptionCount += 1;

    if (
      exception.exceptionClass ===
      RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE
    ) {
      current.timingDifferenceMinor += amount;
    } else if (
      exception.valueState ===
      RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE
    ) {
      current.potentialExposureMinor += amount;
    }
  }

  return Object.freeze(
    [...currencies.values()]
      .sort((left, right) =>
        left.currency.localeCompare(
          right.currency,
        ),
      )
      .map((item) =>
        Object.freeze({
          currency: item.currency,
          deterministicMatched: moneySnapshot(
            item.deterministicMatchedMinor,
            item.currency,
          ),
          candidate: moneySnapshot(
            item.candidateMinor,
            item.currency,
          ),
          ambiguous: moneySnapshot(
            item.ambiguousMinor,
            item.currency,
          ),
          potentialExposure: moneySnapshot(
            item.potentialExposureMinor,
            item.currency,
          ),
          timingDifference: moneySnapshot(
            item.timingDifferenceMinor,
            item.currency,
          ),
          exceptionCount: item.exceptionCount,
          warning:
            'Amounts in this summary are not combined across currencies. Potential exposure is not recovered cash.',
        }),
      ),
  );
}

function attachPriorDecisionReferences(
  records,
  priorDecisions,
) {
  if (!Array.isArray(priorDecisions)) {
    return records;
  }

  const bySubject = new Map();

  for (const decision of priorDecisions) {
    const subjectId = optionalText(
      decision.subjectId,
    );

    if (!subjectId) continue;

    if (!bySubject.has(subjectId)) {
      bySubject.set(subjectId, []);
    }

    bySubject.get(subjectId).push(decision);
  }

  return records.map((record) => {
    const recordId =
      record.matchId ||
      record.exceptionId ||
      record.rollForwardId;
    const decisions = bySubject.get(recordId) || [];

    return Object.freeze({
      ...record,
      priorDecisionReferences: Object.freeze(
        decisions.map((decision) =>
          Object.freeze({
            decisionId:
              optionalText(decision.decisionId),
            outcome: optionalText(
              decision.outcome,
            ),
            decidedAt: optionalText(
              decision.decidedAt,
            ),
            supersedesDecisionId:
              optionalText(
                decision.supersedesDecisionId,
              ),
          }),
        ),
      ),
    });
  });
}

export function reconcileFinancialSources({
  scope,
  lines = [],
  supplierAliases = {},
  options = {},
  asOfDate = null,
  priorDecisions = [],
  enabledLayers = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedOptions =
    validateOptions(options);
  validateLines(normalizedScope, lines);

  const aliases =
    normalizeSupplierAliases(supplierAliases);
  const selectedLayers = enabledLayers
    ? new Set(enabledLayers)
    : null;

  const duplicateAnalysis = detectDuplicates({
    scope: normalizedScope,
    lines,
    supplierAliases: aliases,
  });

  const layerResults = LAYER_SPECIFICATIONS
    .filter(
      (specification) =>
        !selectedLayers ||
        selectedLayers.has(
          specification.layer,
        ),
    )
    .map((specification) =>
      runLayer({
        scope: normalizedScope,
        specification,
        lines,
        duplicateLineIds:
          duplicateAnalysis.duplicateLineIds,
        supplierAliases: aliases,
        options: normalizedOptions,
        asOfDate,
      }),
    );

  const rollForwardAnalysis =
    analyseBalanceRollForwards({
      scope: normalizedScope,
      lines,
    });

  const rawMatches = layerResults.flatMap(
    (result) => result.matches,
  );
  const rawExceptions = [
    ...duplicateAnalysis.exceptions,
    ...layerResults.flatMap(
      (result) => result.exceptions,
    ),
    ...rollForwardAnalysis.exceptions,
  ];

  const matches = attachPriorDecisionReferences(
    rawMatches,
    priorDecisions,
  );
  const exceptions =
    attachPriorDecisionReferences(
      rawExceptions,
      priorDecisions,
    );
  const rollForwards =
    attachPriorDecisionReferences(
      rollForwardAnalysis.rollForwards,
      priorDecisions,
    );

  const sourceKinds = sortedUnique(
    lines.map((line) => line.sourceKind),
  );

  const reconciliationId = stableRecoveryId(
    'RRECON',
    {
      scope: normalizedScope,
      lineIds: lines
        .map((line) => line.lineId)
        .sort(),
      options: normalizedOptions,
      enabledLayers:
        layerResults.map(
          (result) => result.layer,
        ),
    },
  );

  return Object.freeze({
    reconciliationId,
    engineVersion:
      '1.0.0-supplier-reconciliation',
    scope: normalizedScope,
    asOfDate,
    sourceKinds: Object.freeze(sourceKinds),
    lineCount: lines.length,
    duplicateGroups:
      duplicateAnalysis.duplicateGroups,
    layerResults: Object.freeze(
      layerResults.map((result) =>
        Object.freeze({
          ...result,
          matches: undefined,
          exceptions: undefined,
        }),
      ),
    ),
    matches: Object.freeze(matches),
    exceptions: Object.freeze(exceptions),
    rollForwards: Object.freeze(rollForwards),
    currencySummaries: summarizeByCurrency(
      matches,
      exceptions,
    ),
    coverage: Object.freeze(
      layerResults.map((result) =>
        Object.freeze({
          layer: result.layer,
          ...result.coverage,
        }),
      ),
    ),
    limitations: Object.freeze(
      sortedUnique([
        'A statement-to-record match does not prove bank settlement.',
        'Candidate and ambiguous matches require human resolution.',
        'Potential exposure is not evidence-supported recoverable value, accepted supplier credit, prevented payment or recovered cash.',
        'No currency conversion or cross-currency aggregation was performed.',
        ...layerResults.flatMap(
          (result) =>
            result.coverage.limitations || [],
        ),
      ]),
    ),
    summary: Object.freeze({
      layerCount: layerResults.length,
      performedLayerCount:
        layerResults.filter(
          (result) =>
            result.coverage.state ===
              COVERAGE_STATE.PERFORMED ||
            result.coverage.state ===
              COVERAGE_STATE.PARTIAL,
        ).length,
      deterministicMatchCount:
        matches.filter(
          (match) =>
            match.state ===
              MATCH_STATE.MATCHED ||
            match.state ===
              MATCH_STATE.PARTIALLY_MATCHED,
        ).length,
      candidateMatchCount:
        matches.filter(
          (match) =>
            match.state ===
            MATCH_STATE.CANDIDATE,
        ).length,
      ambiguousMatchCount:
        matches.filter(
          (match) =>
            match.state ===
            MATCH_STATE.AMBIGUOUS,
        ).length,
      duplicateGroupCount:
        duplicateAnalysis.duplicateGroups.length,
      exceptionCount: exceptions.length,
      timingDifferenceCount:
        exceptions.filter(
          (exception) =>
            exception.exceptionClass ===
            RECONCILIATION_EXCEPTION_CLASS.TIMING_DIFFERENCE,
        ).length,
      rollForwardGroupCount:
        rollForwards.length,
      completeRollForwardCount:
        rollForwards.filter(
          (rollForward) =>
            rollForward.verificationComplete,
        ).length,
    }),
  });
}

export function findReconciliationRecord(
  reconciliation,
  recordId,
) {
  const target = optionalText(recordId);

  if (!target) {
    fail(
      'ERR_RECONCILIATION_RECORD_ID_REQUIRED',
    );
  }

  return (
    reconciliation.matches.find(
      (match) => match.matchId === target,
    ) ||
    reconciliation.exceptions.find(
      (exception) =>
        exception.exceptionId === target,
    ) ||
    reconciliation.rollForwards.find(
      (rollForward) =>
        rollForward.rollForwardId === target,
    ) ||
    null
  );
}

export function getEvidenceChainForRecord(
  reconciliation,
  recordId,
) {
  const record = findReconciliationRecord(
    reconciliation,
    recordId,
  );

  if (!record) {
    return null;
  }

  return Object.freeze({
    reconciliationId:
      reconciliation.reconciliationId,
    recordId,
    recordType: record.matchId
      ? 'RECONCILIATION_MATCH'
      : record.exceptionId
        ? 'RECONCILIATION_EXCEPTION'
        : 'BALANCE_ROLL_FORWARD',
    evidence: Object.freeze([
      ...(record.evidence || []),
    ]),
    calculation:
      record.calculation || null,
    limitations: Object.freeze([
      ...(record.limitations || []),
    ]),
    priorDecisionReferences:
      record.priorDecisionReferences ||
      Object.freeze([]),
  });
}
