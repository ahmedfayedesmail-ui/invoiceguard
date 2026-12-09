// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Evidence-backed recovery-opportunity discovery and economic deduplication.
//
// Financial truth invariants:
// - Potential exposure, evidence-supported recovery, supplier acceptance,
//   recovered cash, prevented payment and simulation remain separate states.
// - This engine never promotes an opportunity to supplier-accepted,
//   bank-recovered or verified-prevented status.
// - Bank-supported payment evidence is accepted only from a deterministic
//   PAYMENT_TO_BANK reconciliation match marked as proving settlement.
// - Cross-currency aggregation and inferred FX conversion are prohibited.
// - Aggregate balance discrepancies are never added to recoverable totals.
// - Overlapping detectors are grouped by stable economic-event identities.
// - Only one primary opportunity per overlap group can contribute to totals.
// - Source hashes demonstrate content integrity, not source authenticity.
// - Missing or ambiguous evidence lowers confidence or excludes the amount
//   from evidence-supported totals.
// - Every material output links to source rows, reconciliation records and
//   an explicit calculation basis.

import {
  absoluteMinor,
  assertScopeIsolation,
  daysBetweenIso,
  MATCH_CONFIDENCE,
  MATCH_STATE,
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

export const RECOVERY_OPPORTUNITY_TYPE = Object.freeze({
  SUPPLIER_CREDIT_NOT_RECORDED:
    'SUPPLIER_CREDIT_NOT_RECORDED',
  CREDIT_NOT_APPLIED: 'CREDIT_NOT_APPLIED',
  DUPLICATE_AP_OBLIGATION:
    'DUPLICATE_AP_OBLIGATION',
  DUPLICATE_OR_EXCESS_PAYMENT:
    'DUPLICATE_OR_EXCESS_PAYMENT',
  PAYMENT_EXCEEDS_OBLIGATION:
    'PAYMENT_EXCEEDS_OBLIGATION',
  PO_AMOUNT_OVERBILLING:
    'PO_AMOUNT_OVERBILLING',
  RECEIPT_AMOUNT_OVERBILLING:
    'RECEIPT_AMOUNT_OVERBILLING',
  RECEIPT_QUANTITY_OVERBILLING:
    'RECEIPT_QUANTITY_OVERBILLING',
  UNALLOCATED_BANK_SUPPORTED_PAYMENT:
    'UNALLOCATED_BANK_SUPPORTED_PAYMENT',
  UNRESOLVED_DEBIT_CREDIT_DIFFERENCE:
    'UNRESOLVED_DEBIT_CREDIT_DIFFERENCE',
  SUPPLIER_BALANCE_INCONSISTENCY:
    'SUPPLIER_BALANCE_INCONSISTENCY',
  MISSING_FINANCIAL_DOCUMENT:
    'MISSING_FINANCIAL_DOCUMENT',
  AGED_UNRESOLVED_BALANCE:
    'AGED_UNRESOLVED_BALANCE',
  EXTERNAL_EXISTING_FINDING:
    'EXTERNAL_EXISTING_FINDING',
});

export const RECOVERY_CONFIDENCE = Object.freeze({
  HIGH_EVIDENCE_SUPPORTED:
    'HIGH_EVIDENCE_SUPPORTED',
  MEDIUM_REVIEW_REQUIRED:
    'MEDIUM_REVIEW_REQUIRED',
  LOW_INCOMPLETE_EVIDENCE:
    'LOW_INCOMPLETE_EVIDENCE',
  AMBIGUOUS_QUARANTINED:
    'AMBIGUOUS_QUARANTINED',
});

export const RECOVERY_COUNTING_POLICY = Object.freeze({
  PRIMARY_ECONOMIC_CLAIM:
    'PRIMARY_ECONOMIC_CLAIM',
  SUPERSEDED_OVERLAP: 'SUPERSEDED_OVERLAP',
  AGGREGATE_CONTROL_DIFFERENCE:
    'AGGREGATE_CONTROL_DIFFERENCE',
  UNQUANTIFIED_CONTROL_ITEM:
    'UNQUANTIFIED_CONTROL_ITEM',
  AMBIGUOUS_EXCLUDED: 'AMBIGUOUS_EXCLUDED',
  EXTERNAL_ALREADY_COUNTED:
    'EXTERNAL_ALREADY_COUNTED',
});

export const RECOVERY_NEXT_ACTION = Object.freeze({
  POST_OR_APPLY_SUPPLIER_CREDIT:
    'POST_OR_APPLY_SUPPLIER_CREDIT',
  REQUEST_SUPPLIER_CREDIT:
    'REQUEST_SUPPLIER_CREDIT',
  REQUEST_PAYMENT_REFUND:
    'REQUEST_PAYMENT_REFUND',
  OFFSET_AGAINST_OPEN_PAYABLE:
    'OFFSET_AGAINST_OPEN_PAYABLE',
  VERIFY_DUPLICATE_OBLIGATION:
    'VERIFY_DUPLICATE_OBLIGATION',
  VERIFY_BANK_SETTLEMENT:
    'VERIFY_BANK_SETTLEMENT',
  REVIEW_PAYMENT_ALLOCATION:
    'REVIEW_PAYMENT_ALLOCATION',
  REVIEW_PO_VARIANCE:
    'REVIEW_PO_VARIANCE',
  REVIEW_RECEIPT_VARIANCE:
    'REVIEW_RECEIPT_VARIANCE',
  REQUEST_MISSING_DOCUMENT:
    'REQUEST_MISSING_DOCUMENT',
  RECONCILE_SUPPLIER_BALANCE:
    'RECONCILE_SUPPLIER_BALANCE',
  REVIEW_EXISTING_FINDING:
    'REVIEW_EXISTING_FINDING',
});

const DEFAULT_OPTIONS = Object.freeze({
  duplicatePaymentWindowDays: 14,
  agedUnresolvedDays: 90,
  maximumDuplicateGroupSize: 100,
  includeAggregateControlItems: true,
  includeMissingDocumentItems: true,
  requireBankSupportForPaymentRecovery: true,
});

const COUNTABLE_VALUE_STATES = new Set([
  RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
  RECONCILIATION_VALUE_STATE
    .EVIDENCE_SUPPORTED_RECOVERABLE,
]);

const VALUE_STATE_RANK = Object.freeze({
  [RECONCILIATION_VALUE_STATE.UNQUANTIFIED_EXCEPTION]:
    0,
  [RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE]:
    10,
  [RECONCILIATION_VALUE_STATE
    .EVIDENCE_SUPPORTED_RECOVERABLE]: 20,
  [RECONCILIATION_VALUE_STATE
    .FORMALLY_DISPUTED_OR_REQUESTED]: 30,
  [RECONCILIATION_VALUE_STATE
    .SUPPLIER_ACCEPTED_CREDIT]: 40,
  [RECONCILIATION_VALUE_STATE
    .VERIFIED_PAYMENT_PREVENTED]: 50,
  [RECONCILIATION_VALUE_STATE
    .CASH_RECOVERED_BANK_SUPPORTED]: 60,
  [RECONCILIATION_VALUE_STATE.SIMULATED_BENEFIT]:
    -10,
});

const TYPE_PRIORITY = Object.freeze({
  [RECOVERY_OPPORTUNITY_TYPE
    .DUPLICATE_OR_EXCESS_PAYMENT]: 100,
  [RECOVERY_OPPORTUNITY_TYPE
    .PAYMENT_EXCEEDS_OBLIGATION]: 95,
  [RECOVERY_OPPORTUNITY_TYPE
    .SUPPLIER_CREDIT_NOT_RECORDED]: 90,
  [RECOVERY_OPPORTUNITY_TYPE.CREDIT_NOT_APPLIED]:
    85,
  [RECOVERY_OPPORTUNITY_TYPE
    .RECEIPT_QUANTITY_OVERBILLING]: 80,
  [RECOVERY_OPPORTUNITY_TYPE
    .RECEIPT_AMOUNT_OVERBILLING]: 78,
  [RECOVERY_OPPORTUNITY_TYPE
    .PO_AMOUNT_OVERBILLING]: 75,
  [RECOVERY_OPPORTUNITY_TYPE
    .DUPLICATE_AP_OBLIGATION]: 70,
  [RECOVERY_OPPORTUNITY_TYPE
    .UNALLOCATED_BANK_SUPPORTED_PAYMENT]: 65,
  [RECOVERY_OPPORTUNITY_TYPE
    .UNRESOLVED_DEBIT_CREDIT_DIFFERENCE]: 50,
  [RECOVERY_OPPORTUNITY_TYPE
    .EXTERNAL_EXISTING_FINDING]: 45,
  [RECOVERY_OPPORTUNITY_TYPE
    .AGED_UNRESOLVED_BALANCE]: 20,
  [RECOVERY_OPPORTUNITY_TYPE
    .SUPPLIER_BALANCE_INCONSISTENCY]: 10,
  [RECOVERY_OPPORTUNITY_TYPE
    .MISSING_FINANCIAL_DOCUMENT]: 5,
});

const SOURCE_DOCUMENT_KINDS = new Set([
  RECONCILIATION_SOURCE_KIND.SUPPLIER_INVOICE,
  RECONCILIATION_SOURCE_KIND.CREDIT_NOTE,
  RECONCILIATION_SOURCE_KIND.SUPPLIER_STATEMENT,
]);

const SUPPLIER_CREDIT_EXCEPTION_CLASSES = new Set([
  RECONCILIATION_EXCEPTION_CLASS
    .STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS,
  RECONCILIATION_EXCEPTION_CLASS
    .BUYER_CREDIT_MISSING_FROM_STATEMENT,
  RECONCILIATION_EXCEPTION_CLASS.CREDIT_UNAPPLIED,
  RECONCILIATION_EXCEPTION_CLASS
    .UNALLOCATED_CREDIT,
]);

const DEBIT_CREDIT_DIFFERENCE_CLASSES = new Set([
  RECONCILIATION_EXCEPTION_CLASS.AMOUNT_MISMATCH,
  RECONCILIATION_EXCEPTION_CLASS
    .SUPPLIER_ACCOUNT_MISMATCH,
  RECONCILIATION_EXCEPTION_CLASS
    .WRONG_SUPPLIER_OR_ENTITY_POSTING,
]);

const MISSING_DOCUMENT_EXCEPTION_CLASSES = new Set([
  RECONCILIATION_EXCEPTION_CLASS
    .STATEMENT_INVOICE_MISSING_FROM_AP,
  RECONCILIATION_EXCEPTION_CLASS
    .AP_INVOICE_MISSING_FROM_STATEMENT,
  RECONCILIATION_EXCEPTION_CLASS
    .SUPPLIER_CLAIMED_PAYMENT_UNSUPPORTED,
  RECONCILIATION_EXCEPTION_CLASS
    .PAYMENT_NOT_SUPPORTED_BY_BANK,
]);

const AGGREGATE_BALANCE_EXCEPTION_CLASSES = new Set([
  RECONCILIATION_EXCEPTION_CLASS
    .OPENING_BALANCE_DISAGREEMENT,
  RECONCILIATION_EXCEPTION_CLASS
    .CLOSING_BALANCE_DISAGREEMENT,
  RECONCILIATION_EXCEPTION_CLASS
    .STATEMENT_ROLL_FORWARD_FAILURE,
  RECONCILIATION_EXCEPTION_CLASS
    .AP_ROLL_FORWARD_FAILURE,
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

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function lineDate(line) {
  if (
    line.sourceKind ===
      RECONCILIATION_SOURCE_KIND.BANK_STATEMENT
  ) {
    return line.valueDate || null;
  }

  return (
    line.valueDate ||
    line.postingDate ||
    line.documentDate ||
    line.dueDate ||
    null
  );
}

function normalizedName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function supplierKey(line) {
  if (line.supplierAccountId) {
    return `ACCOUNT:${line.supplierAccountId}`;
  }

  if (line.supplierId) {
    return `SUPPLIER:${line.supplierId}`;
  }

  if (line.supplierTaxId) {
    return `TAX:${line.supplierTaxId}`;
  }

  if (line.supplierIban) {
    return `IBAN:${line.supplierIban}`;
  }

  const name = normalizedName(line.supplierName);
  return name ? `NAME:${name}` : null;
}

function supplierKeysCompatible(left, right) {
  const leftKey = supplierKey(left);
  const rightKey = supplierKey(right);

  return Boolean(
    leftKey &&
      rightKey &&
      leftKey === rightKey,
  );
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

function sharedReferences(left, right) {
  const rightReferences = new Set(
    lineReferences(right),
  );

  return lineReferences(left).filter((reference) =>
    rightReferences.has(reference),
  );
}

function primaryEconomicReference(line) {
  return (
    line.normalizedReference ||
    line.allocationReferences?.[0] ||
    line.alternateReferences?.[0] ||
    line.purchaseOrderReference ||
    line.receiptReference ||
    line.sourceRecordId ||
    line.lineId
  );
}

function obligationEconomicKey(line) {
  return [
    'OBLIGATION',
    supplierKey(line) || 'UNRESOLVED_SUPPLIER',
    line.scope.legalEntityId ||
      'UNRESOLVED_LEGAL_ENTITY',
    line.currency,
    primaryEconomicReference(line),
  ].join('::');
}

function settlementEconomicKey(line) {
  return [
    'SETTLEMENT',
    supplierKey(line) || 'UNRESOLVED_SUPPLIER',
    line.scope.legalEntityId ||
      'UNRESOLVED_LEGAL_ENTITY',
    line.currency,
    primaryEconomicReference(line),
    absoluteMinor(line.amountMinor).toString(),
  ].join('::');
}

function creditEconomicKey(line) {
  return [
    'CREDIT',
    supplierKey(line) || 'UNRESOLVED_SUPPLIER',
    line.scope.legalEntityId ||
      'UNRESOLVED_LEGAL_ENTITY',
    line.currency,
    primaryEconomicReference(line),
  ].join('::');
}

function evidenceKey(evidence) {
  return [
    evidence.sourceId || '',
    evidence.sourceSha256 || '',
    evidence.rowNumber || '',
    evidence.lineId || '',
    evidence.sourceRecordId || '',
  ].join('::');
}

function deduplicateEvidence(evidence = []) {
  const seen = new Set();
  const result = [];

  for (const item of evidence) {
    if (!item) continue;

    const key = evidenceKey(item);
    if (seen.has(key)) continue;

    seen.add(key);
    result.push(Object.freeze({ ...item }));
  }

  return Object.freeze(result);
}

function evidenceForLine(line) {
  if (!line?.evidence) {
    return Object.freeze({
      lineId: line?.lineId || null,
      sourceKind: line?.sourceKind || null,
      sourceRecordId:
        line?.sourceRecordId || null,
      evidenceMissing: true,
      authenticityVerified: false,
      integrityHashPresent: false,
    });
  }

  return Object.freeze({
    lineId: line.lineId,
    sourceKind: line.sourceKind,
    sourceRecordId: line.sourceRecordId,
    sourceId: line.evidence.sourceId,
    sourceSha256:
      line.evidence.sourceSha256,
    filename: line.evidence.filename,
    rowNumber: line.evidence.rowNumber,
    fieldReferences:
      line.evidence.fieldReferences,
    authenticityClaim:
      line.evidence.authenticityClaim,
    authenticityVerified:
      Boolean(
        line.evidence.authenticityVerified,
      ),
    integrityHashPresent:
      Boolean(
        line.evidence.integrityHashPresent,
      ),
    limitations: Object.freeze([
      ...(line.evidence.limitations || []),
    ]),
  });
}

function evidenceForLines(lines = []) {
  return deduplicateEvidence(
    lines.map(evidenceForLine),
  );
}

function evidenceForException(exception) {
  return deduplicateEvidence([
    ...(exception?.evidence || []),
  ]);
}

function sourceDocumentEvidenceAvailable(lines) {
  return lines.some(
    (line) =>
      SOURCE_DOCUMENT_KINDS.has(
        line.sourceKind,
      ) &&
      line.evidence &&
      !line.evidence.evidenceMissing,
  );
}

function allMaterialLinesHaveEvidence(lines) {
  return (
    lines.length > 0 &&
    lines.every(
      (line) =>
        line.evidence &&
        !line.evidence.evidenceMissing,
    )
  );
}

function countVerifiedEvidence(evidence = []) {
  return evidence.filter(
    (item) =>
      item.authenticityVerified === true,
  ).length;
}

function countIntegrityEvidence(evidence = []) {
  return evidence.filter(
    (item) =>
      item.integrityHashPresent === true,
  ).length;
}

function validateOptions(options = {}) {
  const result = {
    ...DEFAULT_OPTIONS,
    ...(options || {}),
  };

  for (const field of [
    'duplicatePaymentWindowDays',
    'agedUnresolvedDays',
    'maximumDuplicateGroupSize',
  ]) {
    if (
      !Number.isSafeInteger(result[field]) ||
      result[field] < 0
    ) {
      fail(
        'ERR_INVALID_RECOVERY_OPPORTUNITY_OPTION',
        field,
      );
    }
  }

  if (result.maximumDuplicateGroupSize < 2) {
    fail(
      'ERR_RECOVERY_DUPLICATE_GROUP_LIMIT_TOO_LOW',
    );
  }

  return Object.freeze(result);
}

function validateInputs({
  scope,
  lines,
  reconciliation,
}) {
  if (!Array.isArray(lines)) {
    fail('ERR_RECOVERY_LINES_ARRAY_REQUIRED');
  }

  if (!reconciliation?.reconciliationId) {
    fail(
      'ERR_RECOVERY_RECONCILIATION_REQUIRED',
    );
  }

  assertScopeIsolation(
    scope,
    reconciliation.scope,
    `reconciliation ${reconciliation.reconciliationId}`,
  );

  const seenLineIds = new Set();

  for (const line of lines) {
    if (!line?.lineId) {
      fail('ERR_RECOVERY_LINE_ID_REQUIRED');
    }

    if (seenLineIds.has(line.lineId)) {
      fail(
        'ERR_DUPLICATE_RECOVERY_LINE_ID',
        line.lineId,
      );
    }

    seenLineIds.add(line.lineId);
    assertScopeIsolation(
      scope,
      line.scope,
      `recovery line ${line.lineId}`,
    );
  }
}

function buildIndexes(lines, reconciliation) {
  const lineById = new Map(
    lines.map((line) => [line.lineId, line]),
  );
  const matchById = new Map(
    safeArray(reconciliation.matches).map(
      (match) => [match.matchId, match],
    ),
  );
  const exceptionById = new Map(
    safeArray(reconciliation.exceptions).map(
      (exception) => [
        exception.exceptionId,
        exception,
      ],
    ),
  );

  const matchesByLineId = new Map();
  const exceptionsByLineId = new Map();

  for (const match of matchById.values()) {
    for (const lineId of [
      ...(match.leftLineIds || []),
      ...(match.rightLineIds || []),
    ]) {
      if (!matchesByLineId.has(lineId)) {
        matchesByLineId.set(lineId, []);
      }

      matchesByLineId.get(lineId).push(match);
    }
  }

  for (const exception of exceptionById.values()) {
    for (const lineId of [
      ...(exception.relatedLineIds || []),
      ...(exception.alternativeLineIds || []),
    ]) {
      if (!exceptionsByLineId.has(lineId)) {
        exceptionsByLineId.set(lineId, []);
      }

      exceptionsByLineId
        .get(lineId)
        .push(exception);
    }
  }

  const bankSupportedPaymentLineIds =
    new Set();

  for (const match of matchById.values()) {
    if (
      match.layer !==
        RECONCILIATION_LAYER.PAYMENT_TO_BANK ||
      match.state !== MATCH_STATE.MATCHED ||
      match.provesBankSettlement !== true
    ) {
      continue;
    }

    for (const lineId of match.leftLineIds || []) {
      const line = lineById.get(lineId);

      if (
        line?.sourceKind ===
          RECONCILIATION_SOURCE_KIND
            .PAYMENT_RECORD &&
        line.lineKind ===
          RECONCILIATION_LINE_KIND.PAYMENT
      ) {
        bankSupportedPaymentLineIds.add(lineId);
      }
    }
  }

  return Object.freeze({
    lineById,
    matchById,
    exceptionById,
    matchesByLineId,
    exceptionsByLineId,
    bankSupportedPaymentLineIds,
  });
}

function relatedLinesForException(
  exception,
  indexes,
) {
  return sortedUnique(
    exception.relatedLineIds || [],
  )
    .map((lineId) => indexes.lineById.get(lineId))
    .filter(Boolean);
}

function relatedMatchesForLines(
  lines,
  indexes,
) {
  const matches = [];

  for (const line of lines) {
    matches.push(
      ...(indexes.matchesByLineId.get(
        line.lineId,
      ) || []),
    );
  }

  const byId = new Map(
    matches.map((match) => [
      match.matchId,
      match,
    ]),
  );

  return [...byId.values()];
}

function createOpportunity({
  scope,
  type,
  supplier = null,
  currency,
  amountMinor,
  valueState,
  confidence,
  economicKey,
  overlapKeys = [],
  lineIds = [],
  exceptionIds = [],
  matchIds = [],
  externalFindingIds = [],
  explanation,
  calculation,
  nextAction,
  evidence = [],
  limitations = [],
  countingPolicy =
    RECOVERY_COUNTING_POLICY
      .PRIMARY_ECONOMIC_CLAIM,
  detectorId,
  ageDays = null,
  metadata = {},
}) {
  const amount = BigInt(amountMinor ?? 0n);

  if (amount < 0n) {
    fail(
      'ERR_RECOVERY_OPPORTUNITY_AMOUNT_NEGATIVE',
      type,
    );
  }

  const normalizedEconomicKey = optionalText(
    economicKey,
  );

  if (!normalizedEconomicKey) {
    fail(
      'ERR_RECOVERY_ECONOMIC_KEY_REQUIRED',
      type,
    );
  }

  const normalizedEvidence =
    deduplicateEvidence(evidence);
  const evidenceVerifiedCount =
    countVerifiedEvidence(normalizedEvidence);
  const evidenceIntegrityCount =
    countIntegrityEvidence(normalizedEvidence);

  const opportunityId = stableRecoveryId(
    'ROP',
    {
      scope,
      type,
      economicKey: normalizedEconomicKey,
      lineIds: sortedUnique(lineIds),
      exceptionIds:
        sortedUnique(exceptionIds),
      externalFindingIds:
        sortedUnique(externalFindingIds),
    },
  );

  return Object.freeze({
    opportunityId,
    scope,
    type,
    detectorId,
    supplierKey: supplier,
    currency,
    amount: moneySnapshot(amount, currency),
    valueState,
    confidence,
    economicKey: normalizedEconomicKey,
    overlapKeys: Object.freeze(
      sortedUnique([
        normalizedEconomicKey,
        ...overlapKeys,
      ]),
    ),
    relatedLineIds: Object.freeze(
      sortedUnique(lineIds),
    ),
    relatedExceptionIds: Object.freeze(
      sortedUnique(exceptionIds),
    ),
    relatedMatchIds: Object.freeze(
      sortedUnique(matchIds),
    ),
    relatedExternalFindingIds: Object.freeze(
      sortedUnique(externalFindingIds),
    ),
    explanation,
    calculation: Object.freeze({
      ...calculation,
      opportunityAmountMinor:
        amount.toString(),
    }),
    nextAction,
    evidence: normalizedEvidence,
    evidenceCoverage: Object.freeze({
      evidencePointerCount:
        normalizedEvidence.length,
      integrityHashCount:
        evidenceIntegrityCount,
      externallyAuthenticatedCount:
        evidenceVerifiedCount,
      hasCompleteLineEvidence:
        normalizedEvidence.length > 0 &&
        normalizedEvidence.every(
          (item) =>
            item.evidenceMissing !== true,
        ),
      warning:
        'A content hash proves integrity, not source authenticity.',
    }),
    limitations: Object.freeze(
      sortedUnique(limitations),
    ),
    countingPolicy,
    ageDays,
    metadata: Object.freeze({ ...metadata }),
    isPrimaryEconomicClaim:
      countingPolicy ===
      RECOVERY_COUNTING_POLICY
        .PRIMARY_ECONOMIC_CLAIM,
    includedInTotals: false,
    supersededByOpportunityId: null,
    overlapGroupId: null,
  });
}

function bankSupportForLines(lines, indexes) {
  const supported = [];
  const unsupported = [];

  for (const line of lines) {
    if (
      indexes.bankSupportedPaymentLineIds.has(
        line.lineId,
      )
    ) {
      supported.push(line);
    } else {
      unsupported.push(line);
    }
  }

  return Object.freeze({
    supported: Object.freeze(supported),
    unsupported: Object.freeze(unsupported),
    allSupported:
      lines.length > 0 &&
      unsupported.length === 0,
    anySupported: supported.length > 0,
  });
}

function supplierCreditOpportunities({
  scope,
  reconciliation,
  indexes,
}) {
  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      !SUPPLIER_CREDIT_EXCEPTION_CLASSES.has(
        exception.exceptionClass,
      )
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );
    const creditLines = lines.filter(
      (line) =>
        line.lineKind ===
        RECONCILIATION_LINE_KIND.CREDIT_NOTE,
    );

    if (creditLines.length === 0) continue;

    for (const creditLine of creditLines) {
      const hasSupplierEvidence =
        sourceDocumentEvidenceAvailable([
          creditLine,
        ]);
      const type =
        exception.exceptionClass ===
        RECONCILIATION_EXCEPTION_CLASS
          .STATEMENT_CREDIT_MISSING_FROM_BUYER_RECORDS
          ? RECOVERY_OPPORTUNITY_TYPE
              .SUPPLIER_CREDIT_NOT_RECORDED
          : RECOVERY_OPPORTUNITY_TYPE
              .CREDIT_NOT_APPLIED;

      const valueState = hasSupplierEvidence
        ? RECONCILIATION_VALUE_STATE
            .EVIDENCE_SUPPORTED_RECOVERABLE
        : RECONCILIATION_VALUE_STATE
            .POTENTIAL_EXPOSURE;

      const economicKey =
        creditEconomicKey(creditLine);
      const relatedMatches =
        relatedMatchesForLines(
          [creditLine],
          indexes,
        );

      opportunities.push(
        createOpportunity({
          scope,
          type,
          supplier: supplierKey(creditLine),
          currency: creditLine.currency,
          amountMinor: absoluteMinor(
            creditLine.amountMinor,
          ),
          valueState,
          confidence: hasSupplierEvidence
            ? RECOVERY_CONFIDENCE
                .HIGH_EVIDENCE_SUPPORTED
            : RECOVERY_CONFIDENCE
                .LOW_INCOMPLETE_EVIDENCE,
          economicKey,
          overlapKeys: [
            obligationEconomicKey(creditLine),
          ],
          lineIds: [creditLine.lineId],
          exceptionIds: [
            exception.exceptionId,
          ],
          matchIds: relatedMatches.map(
            (match) => match.matchId,
          ),
          explanation:
            type ===
            RECOVERY_OPPORTUNITY_TYPE
              .SUPPLIER_CREDIT_NOT_RECORDED
              ? 'A credit represented in supplier-side evidence is not reconciled to the buyer records.'
              : 'A recorded supplier credit remains unapplied or unresolved against payable obligations.',
          calculation: {
            formula:
              'absolute(credit_line_amount_minor)',
            creditLineAmountMinor:
              BigInt(
                creditLine.amountMinor,
              ).toString(),
            exceptionClass:
              exception.exceptionClass,
          },
          nextAction:
            type ===
            RECOVERY_OPPORTUNITY_TYPE
              .SUPPLIER_CREDIT_NOT_RECORDED
              ? RECOVERY_NEXT_ACTION
                  .POST_OR_APPLY_SUPPLIER_CREDIT
              : RECOVERY_NEXT_ACTION
                  .OFFSET_AGAINST_OPEN_PAYABLE,
          evidence: [
            ...evidenceForLines([creditLine]),
            ...evidenceForException(exception),
          ],
          limitations: [
            ...(hasSupplierEvidence
              ? []
              : [
                  'No supplier-side source evidence pointer supports the credit amount.',
                ]),
            'The opportunity is not a supplier-accepted claim, posted credit, cash recovery or prevented payment.',
          ],
          detectorId:
            'RECOVERY_SUPPLIER_CREDIT_V1',
        }),
      );
    }
  }

  return opportunities;
}

function duplicateObligationOpportunities({
  scope,
  reconciliation,
  indexes,
}) {
  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      exception.exceptionClass !==
      RECONCILIATION_EXCEPTION_CLASS
        .DUPLICATE_AP_OBLIGATION
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    ).filter(
      (line) =>
        line.sourceKind ===
          RECONCILIATION_SOURCE_KIND.AP_LEDGER &&
        line.lineKind ===
          RECONCILIATION_LINE_KIND.INVOICE,
    );

    if (lines.length < 2) continue;

    const retainedLineId =
      exception.calculation?.retainedLineId ||
      [...lines]
        .sort((left, right) =>
          left.lineId.localeCompare(
            right.lineId,
          ),
        )[0].lineId;
    const duplicateLines = lines.filter(
      (line) => line.lineId !== retainedLineId,
    );
    const amount = sumMinor(
      duplicateLines.map((line) =>
        absoluteMinor(line.amountMinor),
      ),
    );
    const representative =
      lines.find(
        (line) => line.lineId === retainedLineId,
      ) || lines[0];

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .DUPLICATE_AP_OBLIGATION,
        supplier: supplierKey(representative),
        currency: representative.currency,
        amountMinor: amount,
        valueState:
          RECONCILIATION_VALUE_STATE
            .POTENTIAL_EXPOSURE,
        confidence:
          RECOVERY_CONFIDENCE
            .MEDIUM_REVIEW_REQUIRED,
        economicKey:
          obligationEconomicKey(
            representative,
          ),
        overlapKeys: lines.map(
          obligationEconomicKey,
        ),
        lineIds: lines.map(
          (line) => line.lineId,
        ),
        exceptionIds: [
          exception.exceptionId,
        ],
        explanation:
          'Multiple AP obligations share the deterministic duplicate signature. The duplicate portion may be preventable or recoverable if payment evidence confirms settlement.',
        calculation: {
          formula:
            'sum(absolute(amount_minor) for duplicate obligations excluding retained obligation)',
          retainedLineId,
          duplicateLineIds:
            duplicateLines.map(
              (line) => line.lineId,
            ),
          duplicateAmountMinor:
            amount.toString(),
        },
        nextAction:
          RECOVERY_NEXT_ACTION
            .VERIFY_DUPLICATE_OBLIGATION,
        evidence: [
          ...evidenceForLines(lines),
          ...evidenceForException(exception),
        ],
        limitations: [
          'A duplicate AP obligation does not prove that duplicate cash was paid.',
          'No prevented-payment or recovered-cash value is recognized without external confirmation.',
        ],
        detectorId:
          'RECOVERY_DUPLICATE_AP_OBLIGATION_V1',
      }),
    );
  }

  return opportunities;
}

function paymentDuplicateSignature(line) {
  return [
    supplierKey(line) || 'UNRESOLVED_SUPPLIER',
    line.scope.legalEntityId ||
      'UNRESOLVED_LEGAL_ENTITY',
    line.currency,
    absoluteMinor(line.amountMinor).toString(),
    primaryEconomicReference(line),
  ].join('::');
}

function paymentLinesArePlausibleDuplicates(
  left,
  right,
  options,
) {
  if (!supplierKeysCompatible(left, right)) {
    return false;
  }

  if (left.currency !== right.currency) {
    return false;
  }

  if (
    absoluteMinor(left.amountMinor) !==
    absoluteMinor(right.amountMinor)
  ) {
    return false;
  }

  const references = sharedReferences(left, right);

  if (references.length === 0) {
    return false;
  }

  const leftDate = lineDate(left);
  const rightDate = lineDate(right);

  if (!leftDate || !rightDate) {
    return false;
  }

  const difference = Math.abs(
    daysBetweenIso(leftDate, rightDate),
  );

  return (
    difference <=
    options.duplicatePaymentWindowDays
  );
}

function buildDuplicatePaymentGroups(
  paymentLines,
  options,
) {
  const parent = new Map(
    paymentLines.map((line) => [
      line.lineId,
      line.lineId,
    ]),
  );

  function find(lineId) {
    let current = parent.get(lineId);

    while (current !== parent.get(current)) {
      current = parent.get(current);
    }

    let cursor = lineId;

    while (parent.get(cursor) !== current) {
      const next = parent.get(cursor);
      parent.set(cursor, current);
      cursor = next;
    }

    return current;
  }

  function union(leftId, rightId) {
    const leftRoot = find(leftId);
    const rightRoot = find(rightId);

    if (leftRoot === rightRoot) return;

    const first =
      leftRoot.localeCompare(rightRoot) <= 0
        ? leftRoot
        : rightRoot;
    const second =
      first === leftRoot
        ? rightRoot
        : leftRoot;

    parent.set(second, first);
  }

  for (
    let leftIndex = 0;
    leftIndex < paymentLines.length;
    leftIndex += 1
  ) {
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < paymentLines.length;
      rightIndex += 1
    ) {
      const left = paymentLines[leftIndex];
      const right = paymentLines[rightIndex];

      if (
        paymentLinesArePlausibleDuplicates(
          left,
          right,
          options,
        )
      ) {
        union(left.lineId, right.lineId);
      }
    }
  }

  const groups = new Map();

  for (const line of paymentLines) {
    const root = find(line.lineId);

    if (!groups.has(root)) {
      groups.set(root, []);
    }

    groups.get(root).push(line);
  }

  return [...groups.values()].filter(
    (group) => group.length > 1,
  );
}

function duplicatePaymentOpportunities({
  scope,
  lines,
  indexes,
  options,
}) {
  const paymentLines = lines.filter(
    (line) =>
      line.sourceKind ===
        RECONCILIATION_SOURCE_KIND
          .PAYMENT_RECORD &&
      line.lineKind ===
        RECONCILIATION_LINE_KIND.PAYMENT,
  );
  const opportunities = [];
  const groups = buildDuplicatePaymentGroups(
    paymentLines,
    options,
  );

  for (const rawGroup of groups) {
    const group = [...rawGroup]
      .sort((left, right) => {
        const dateOrder = String(
          lineDate(left) || '',
        ).localeCompare(
          String(lineDate(right) || ''),
        );

        return dateOrder !== 0
          ? dateOrder
          : left.lineId.localeCompare(
              right.lineId,
            );
      })
      .slice(
        0,
        options.maximumDuplicateGroupSize,
      );

    const retained = group[0];
    const possibleDuplicates = group.slice(1);
    const bankSupport = bankSupportForLines(
      possibleDuplicates,
      indexes,
    );

    if (
      options.requireBankSupportForPaymentRecovery &&
      !bankSupport.anySupported
    ) {
      opportunities.push(
        createOpportunity({
          scope,
          type:
            RECOVERY_OPPORTUNITY_TYPE
              .DUPLICATE_OR_EXCESS_PAYMENT,
          supplier: supplierKey(retained),
          currency: retained.currency,
          amountMinor: sumMinor(
            possibleDuplicates.map((line) =>
              absoluteMinor(line.amountMinor),
            ),
          ),
          valueState:
            RECONCILIATION_VALUE_STATE
              .POTENTIAL_EXPOSURE,
          confidence:
            RECOVERY_CONFIDENCE
              .LOW_INCOMPLETE_EVIDENCE,
          economicKey:
            settlementEconomicKey(retained),
          overlapKeys: group.map(
            settlementEconomicKey,
          ),
          lineIds: group.map(
            (line) => line.lineId,
          ),
          matchIds: relatedMatchesForLines(
            group,
            indexes,
          ).map((match) => match.matchId),
          explanation:
            'Multiple payment records share supplier, currency, amount, reference and a close payment date, but duplicate bank settlement is not supported.',
          calculation: {
            formula:
              'sum(absolute(amount_minor) for possible duplicate payment records excluding earliest retained record)',
            retainedLineId: retained.lineId,
            possibleDuplicateLineIds:
              possibleDuplicates.map(
                (line) => line.lineId,
              ),
            bankSupportedDuplicateLineIds:
              bankSupport.supported.map(
                (line) => line.lineId,
              ),
          },
          nextAction:
            RECOVERY_NEXT_ACTION
              .VERIFY_BANK_SETTLEMENT,
          evidence: evidenceForLines(group),
          limitations: [
            'The opportunity remains potential exposure because duplicate bank settlement is not evidenced.',
            'Similar payment records may represent legitimate repeated settlements and require human review.',
          ],
          detectorId:
            'RECOVERY_DUPLICATE_PAYMENT_V1',
        }),
      );

      continue;
    }

    const recoverableLines =
      bankSupport.supported;
    const amount = sumMinor(
      recoverableLines.map((line) =>
        absoluteMinor(line.amountMinor),
      ),
    );

    if (amount === 0n) continue;

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .DUPLICATE_OR_EXCESS_PAYMENT,
        supplier: supplierKey(retained),
        currency: retained.currency,
        amountMinor: amount,
        valueState:
          RECONCILIATION_VALUE_STATE
            .EVIDENCE_SUPPORTED_RECOVERABLE,
        confidence:
          RECOVERY_CONFIDENCE
            .HIGH_EVIDENCE_SUPPORTED,
        economicKey:
          settlementEconomicKey(retained),
        overlapKeys: group.map(
          settlementEconomicKey,
        ),
        lineIds: group.map(
          (line) => line.lineId,
        ),
        matchIds: relatedMatchesForLines(
          group,
          indexes,
        ).map((match) => match.matchId),
        explanation:
          'Repeated payment records share deterministic payment evidence, and one or more duplicate candidates have matched bank transactions.',
        calculation: {
          formula:
            'sum(absolute(amount_minor) for bank-supported duplicate payment candidates)',
          retainedLineId: retained.lineId,
          bankSupportedDuplicateLineIds:
            recoverableLines.map(
              (line) => line.lineId,
            ),
          unsupportedDuplicateLineIds:
            bankSupport.unsupported.map(
              (line) => line.lineId,
            ),
          evidenceSupportedAmountMinor:
            amount.toString(),
        },
        nextAction:
          RECOVERY_NEXT_ACTION
            .REQUEST_PAYMENT_REFUND,
        evidence: evidenceForLines(group),
        limitations: [
          'Bank evidence supports settlement but does not establish supplier acceptance, refund entitlement or recovered cash.',
          'Contractual set-off and refund rights require human review.',
        ],
        detectorId:
          'RECOVERY_DUPLICATE_PAYMENT_V1',
      }),
    );
  }

  return opportunities;
}

function referenceIndex(lines) {
  const index = new Map();

  for (const line of lines) {
    for (const reference of lineReferences(line)) {
      if (!index.has(reference)) {
        index.set(reference, []);
      }

      index.get(reference).push(line);
    }
  }

  return index;
}

function linkedLines(
  sourceLine,
  index,
  predicate,
) {
  const results = new Map();

  for (const reference of lineReferences(sourceLine)) {
    for (const candidate of index.get(reference) || []) {
      if (
        candidate.lineId !== sourceLine.lineId &&
        predicate(candidate)
      ) {
        results.set(candidate.lineId, candidate);
      }
    }
  }

  return [...results.values()];
}

function paymentExceedsObligationOpportunities({
  scope,
  lines,
  indexes,
}) {
  const invoices = lines.filter(
    (line) =>
      line.lineKind ===
        RECONCILIATION_LINE_KIND.INVOICE &&
      (line.sourceKind ===
        RECONCILIATION_SOURCE_KIND.AP_LEDGER ||
        line.sourceKind ===
          RECONCILIATION_SOURCE_KIND
            .SUPPLIER_INVOICE),
  );
  const payments = lines.filter(
    (line) =>
      line.lineKind ===
        RECONCILIATION_LINE_KIND.PAYMENT &&
      line.sourceKind ===
        RECONCILIATION_SOURCE_KIND
          .PAYMENT_RECORD,
  );
  const paymentReferenceIndex =
    referenceIndex(payments);
  const opportunities = [];

  for (const invoice of invoices) {
    const relatedPayments = linkedLines(
      invoice,
      paymentReferenceIndex,
      (payment) =>
        payment.currency === invoice.currency &&
        supplierKeysCompatible(
          payment,
          invoice,
        ),
    );

    if (relatedPayments.length === 0) continue;

    const bankSupported = relatedPayments.filter(
      (payment) =>
        indexes.bankSupportedPaymentLineIds.has(
          payment.lineId,
        ),
    );

    if (bankSupported.length === 0) continue;

    const invoiceAmount = absoluteMinor(
      invoice.amountMinor,
    );
    const supportedPaymentAmount = sumMinor(
      bankSupported.map((payment) =>
        absoluteMinor(payment.amountMinor),
      ),
    );

    if (
      supportedPaymentAmount <= invoiceAmount
    ) {
      continue;
    }

    const excess =
      supportedPaymentAmount - invoiceAmount;

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .PAYMENT_EXCEEDS_OBLIGATION,
        supplier: supplierKey(invoice),
        currency: invoice.currency,
        amountMinor: excess,
        valueState:
          RECONCILIATION_VALUE_STATE
            .EVIDENCE_SUPPORTED_RECOVERABLE,
        confidence:
          RECOVERY_CONFIDENCE
            .HIGH_EVIDENCE_SUPPORTED,
        economicKey:
          obligationEconomicKey(invoice),
        overlapKeys: [
          ...bankSupported.map(
            settlementEconomicKey,
          ),
        ],
        lineIds: [
          invoice.lineId,
          ...bankSupported.map(
            (payment) => payment.lineId,
          ),
        ],
        matchIds: relatedMatchesForLines(
          [invoice, ...bankSupported],
          indexes,
        ).map((match) => match.matchId),
        explanation:
          'Bank-supported payments allocated by shared references exceed the recorded obligation amount.',
        calculation: {
          formula:
            'sum(bank_supported_payment_amount_minor) - obligation_amount_minor',
          obligationAmountMinor:
            invoiceAmount.toString(),
          bankSupportedPaymentAmountMinor:
            supportedPaymentAmount.toString(),
          excessAmountMinor:
            excess.toString(),
          paymentLineIds:
            bankSupported.map(
              (payment) => payment.lineId,
            ),
        },
        nextAction:
          RECOVERY_NEXT_ACTION
            .REQUEST_PAYMENT_REFUND,
        evidence: evidenceForLines([
          invoice,
          ...bankSupported,
        ]),
        limitations: [
          'Shared references support allocation but should be confirmed against remittance detail.',
          'The excess is not supplier-accepted or recovered cash.',
        ],
        detectorId:
          'RECOVERY_PAYMENT_EXCEEDS_OBLIGATION_V1',
      }),
    );
  }

  return opportunities;
}

function multiplyQuantityByUnitPrice(
  quantityMicro,
  unitPriceMinor,
) {
  const numerator =
    BigInt(quantityMicro) *
    BigInt(unitPriceMinor);
  const denominator = 1_000_000n;
  const negative = numerator < 0n;
  const absolute = negative
    ? -numerator
    : numerator;
  const rounded =
    (absolute + denominator / 2n) /
    denominator;

  return negative ? -rounded : rounded;
}

function selectConservativePositiveDifference(
  differences,
) {
  const positive = differences
    .filter(
      (item) => BigInt(item.amountMinor) > 0n,
    )
    .sort((left, right) => {
      const leftAmount = BigInt(
        left.amountMinor,
      );
      const rightAmount = BigInt(
        right.amountMinor,
      );

      if (leftAmount < rightAmount) return -1;
      if (leftAmount > rightAmount) return 1;

      return left.basis.localeCompare(
        right.basis,
      );
    });

  return positive[0] || null;
}

function overbillingOpportunities({
  scope,
  lines,
}) {
  const invoices = lines.filter(
    (line) =>
      line.lineKind ===
        RECONCILIATION_LINE_KIND.INVOICE &&
      (line.sourceKind ===
        RECONCILIATION_SOURCE_KIND.AP_LEDGER ||
        line.sourceKind ===
          RECONCILIATION_SOURCE_KIND
            .SUPPLIER_INVOICE),
  );
  const purchaseOrders = lines.filter(
    (line) =>
      line.sourceKind ===
        RECONCILIATION_SOURCE_KIND
          .PURCHASE_ORDER ||
      line.lineKind ===
        RECONCILIATION_LINE_KIND
          .PURCHASE_ORDER,
  );
  const receipts = lines.filter(
    (line) =>
      line.sourceKind ===
        RECONCILIATION_SOURCE_KIND.RECEIPT ||
      line.lineKind ===
        RECONCILIATION_LINE_KIND.RECEIPT,
  );

  const poIndex = referenceIndex(purchaseOrders);
  const receiptIndex = referenceIndex(receipts);
  const opportunities = [];

  for (const invoice of invoices) {
    const linkedPurchaseOrders = linkedLines(
      invoice,
      poIndex,
      (line) =>
        line.currency === invoice.currency &&
        supplierKeysCompatible(line, invoice),
    );
    const linkedReceipts = linkedLines(
      invoice,
      receiptIndex,
      (line) =>
        line.currency === invoice.currency &&
        supplierKeysCompatible(line, invoice),
    );

    const invoiceAmount = absoluteMinor(
      invoice.amountMinor,
    );
    const supportedDifferences = [];

    if (linkedPurchaseOrders.length > 0) {
      const poAmount = sumMinor(
        linkedPurchaseOrders.map((line) =>
          absoluteMinor(line.amountMinor),
        ),
      );

      if (invoiceAmount > poAmount) {
        supportedDifferences.push({
          basis: 'PURCHASE_ORDER_AMOUNT',
          type:
            RECOVERY_OPPORTUNITY_TYPE
              .PO_AMOUNT_OVERBILLING,
          amountMinor: invoiceAmount - poAmount,
          supportedAmountMinor: poAmount,
          lines: linkedPurchaseOrders,
          nextAction:
            RECOVERY_NEXT_ACTION
              .REVIEW_PO_VARIANCE,
        });
      }
    }

    const receiptsWithAmount =
      linkedReceipts.filter(
        (line) =>
          absoluteMinor(line.amountMinor) > 0n,
      );

    if (receiptsWithAmount.length > 0) {
      const receiptAmount = sumMinor(
        receiptsWithAmount.map((line) =>
          absoluteMinor(line.amountMinor),
        ),
      );

      if (invoiceAmount > receiptAmount) {
        supportedDifferences.push({
          basis: 'ACCEPTED_RECEIPT_AMOUNT',
          type:
            RECOVERY_OPPORTUNITY_TYPE
              .RECEIPT_AMOUNT_OVERBILLING,
          amountMinor:
            invoiceAmount - receiptAmount,
          supportedAmountMinor: receiptAmount,
          lines: receiptsWithAmount,
          nextAction:
            RECOVERY_NEXT_ACTION
              .REVIEW_RECEIPT_VARIANCE,
        });
      }
    }

    const receiptsWithQuantity =
      linkedReceipts.filter(
        (line) =>
          line.quantityMicro !== null,
      );

    if (
      invoice.quantityMicro !== null &&
      invoice.unitPriceMinor !== null &&
      receiptsWithQuantity.length > 0
    ) {
      const receivedQuantity = sumMinor(
        receiptsWithQuantity.map(
          (line) => line.quantityMicro,
        ),
      );

      if (
        invoice.quantityMicro >
        receivedQuantity
      ) {
        const excessQuantity =
          invoice.quantityMicro -
          receivedQuantity;
        const quantityExcessAmount =
          multiplyQuantityByUnitPrice(
            excessQuantity,
            invoice.unitPriceMinor,
          );

        if (quantityExcessAmount > 0n) {
          supportedDifferences.push({
            basis:
              'ACCEPTED_RECEIPT_QUANTITY_AT_INVOICE_UNIT_PRICE',
            type:
              RECOVERY_OPPORTUNITY_TYPE
                .RECEIPT_QUANTITY_OVERBILLING,
            amountMinor:
              quantityExcessAmount,
            supportedAmountMinor:
              invoiceAmount -
              quantityExcessAmount,
            lines: receiptsWithQuantity,
            nextAction:
              RECOVERY_NEXT_ACTION
                .REVIEW_RECEIPT_VARIANCE,
            quantityCalculation: {
              invoiceQuantityMicro:
                invoice.quantityMicro.toString(),
              receivedQuantityMicro:
                receivedQuantity.toString(),
              excessQuantityMicro:
                excessQuantity.toString(),
              invoiceUnitPriceMinor:
                invoice.unitPriceMinor.toString(),
              quantityScale: '1000000',
              rounding: 'HALF_UP_MINOR_UNIT',
            },
          });
        }
      }
    }

    const selected =
      selectConservativePositiveDifference(
        supportedDifferences,
      );

    if (!selected) continue;

    const evidenceLines = [
      invoice,
      ...selected.lines,
    ];
    const completeEvidence =
      allMaterialLinesHaveEvidence(
        evidenceLines,
      );

    opportunities.push(
      createOpportunity({
        scope,
        type: selected.type,
        supplier: supplierKey(invoice),
        currency: invoice.currency,
        amountMinor: selected.amountMinor,
        valueState: completeEvidence
          ? RECONCILIATION_VALUE_STATE
              .EVIDENCE_SUPPORTED_RECOVERABLE
          : RECONCILIATION_VALUE_STATE
              .POTENTIAL_EXPOSURE,
        confidence: completeEvidence
          ? RECOVERY_CONFIDENCE
              .HIGH_EVIDENCE_SUPPORTED
          : RECOVERY_CONFIDENCE
              .LOW_INCOMPLETE_EVIDENCE,
        economicKey:
          obligationEconomicKey(invoice),
        overlapKeys: [
          ...selected.lines.map(
            obligationEconomicKey,
          ),
        ],
        lineIds: evidenceLines.map(
          (line) => line.lineId,
        ),
        explanation:
          selected.basis ===
          'PURCHASE_ORDER_AMOUNT'
            ? 'The invoiced amount exceeds linked purchase-order value supported by source rows.'
            : selected.basis ===
                'ACCEPTED_RECEIPT_AMOUNT'
              ? 'The invoiced amount exceeds linked accepted-receipt value supported by source rows.'
              : 'The invoiced quantity exceeds linked accepted-receipt quantity, valued at the invoice unit price.',
        calculation: {
          formula:
            selected.basis ===
            'ACCEPTED_RECEIPT_QUANTITY_AT_INVOICE_UNIT_PRICE'
              ? '(invoice_quantity_micro - received_quantity_micro) * invoice_unit_price_minor / 1000000'
              : 'invoice_amount_minor - supported_amount_minor',
          basis: selected.basis,
          invoiceAmountMinor:
            invoiceAmount.toString(),
          supportedAmountMinor:
            BigInt(
              selected.supportedAmountMinor,
            ).toString(),
          selectedConservativeAmountMinor:
            BigInt(
              selected.amountMinor,
            ).toString(),
          alternativePositiveDifferences:
            supportedDifferences.map(
              (difference) => ({
                basis: difference.basis,
                amountMinor: BigInt(
                  difference.amountMinor,
                ).toString(),
              }),
            ),
          ...(selected.quantityCalculation || {}),
        },
        nextAction: selected.nextAction,
        evidence:
          evidenceForLines(evidenceLines),
        limitations: [
          ...(completeEvidence
            ? []
            : [
                'One or more invoice, purchase-order or receipt lines lack source evidence.',
              ]),
          'When multiple controls identified a positive variance, the smallest supported positive difference was selected to avoid double-counting or overstating the claim.',
          'The calculation does not establish contractual liability, supplier acceptance or recovered cash.',
        ],
        detectorId:
          'RECOVERY_OVERBILLING_V1',
      }),
    );
  }

  return opportunities;
}

function unallocatedBankPaymentOpportunities({
  scope,
  reconciliation,
  indexes,
}) {
  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      exception.exceptionClass !==
        RECONCILIATION_EXCEPTION_CLASS
          .UNALLOCATED_PAYMENT &&
      exception.exceptionClass !==
        RECONCILIATION_EXCEPTION_CLASS
          .BANK_OUTFLOW_NOT_ALLOCATED
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );
    const paymentLines = lines.filter(
      (line) =>
        line.lineKind ===
        RECONCILIATION_LINE_KIND.PAYMENT,
    );

    for (const payment of paymentLines) {
      const bankSupported =
        payment.sourceKind ===
          RECONCILIATION_SOURCE_KIND
            .BANK_STATEMENT ||
        indexes.bankSupportedPaymentLineIds.has(
          payment.lineId,
        );

      if (!bankSupported) continue;

      opportunities.push(
        createOpportunity({
          scope,
          type:
            RECOVERY_OPPORTUNITY_TYPE
              .UNALLOCATED_BANK_SUPPORTED_PAYMENT,
          supplier: supplierKey(payment),
          currency: payment.currency,
          amountMinor: absoluteMinor(
            payment.amountMinor,
          ),
          valueState:
            RECONCILIATION_VALUE_STATE
              .POTENTIAL_EXPOSURE,
          confidence:
            RECOVERY_CONFIDENCE
              .MEDIUM_REVIEW_REQUIRED,
          economicKey:
            settlementEconomicKey(payment),
          lineIds: [payment.lineId],
          exceptionIds: [
            exception.exceptionId,
          ],
          matchIds: relatedMatchesForLines(
            [payment],
            indexes,
          ).map((match) => match.matchId),
          explanation:
            'A bank-supported outflow or payment remains unallocated to a confirmed payable obligation.',
          calculation: {
            formula:
              'absolute(unallocated_bank_supported_payment_amount_minor)',
            paymentAmountMinor:
              BigInt(
                payment.amountMinor,
              ).toString(),
          },
          nextAction:
            RECOVERY_NEXT_ACTION
              .REVIEW_PAYMENT_ALLOCATION,
          evidence: [
            ...evidenceForLines([payment]),
            ...evidenceForException(exception),
          ],
          limitations: [
            'An unallocated payment is not automatically an overpayment or recoverable claim.',
            'Allocation, remittance and supplier-account evidence require review.',
          ],
          detectorId:
            'RECOVERY_UNALLOCATED_BANK_PAYMENT_V1',
        }),
      );
    }
  }

  return opportunities;
}

function differenceOpportunities({
  scope,
  reconciliation,
  indexes,
}) {
  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      !DEBIT_CREDIT_DIFFERENCE_CLASSES.has(
        exception.exceptionClass,
      )
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );

    if (lines.length === 0) continue;

    const representative = lines[0];
    const amount = BigInt(
      exception.amount?.amountMinor || 0n,
    );

    if (amount <= 0n) continue;

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .UNRESOLVED_DEBIT_CREDIT_DIFFERENCE,
        supplier: supplierKey(representative),
        currency: exception.currency,
        amountMinor: amount,
        valueState:
          RECONCILIATION_VALUE_STATE
            .POTENTIAL_EXPOSURE,
        confidence:
          exception.confidence ===
          MATCH_CONFIDENCE
            .AMBIGUOUS_REQUIRES_REVIEW
            ? RECOVERY_CONFIDENCE
                .AMBIGUOUS_QUARANTINED
            : RECOVERY_CONFIDENCE
                .MEDIUM_REVIEW_REQUIRED,
        economicKey:
          obligationEconomicKey(representative),
        overlapKeys: lines.map(
          obligationEconomicKey,
        ),
        lineIds: lines.map(
          (line) => line.lineId,
        ),
        exceptionIds: [
          exception.exceptionId,
        ],
        matchIds: exception.relatedMatchId
          ? [exception.relatedMatchId]
          : [],
        explanation:
          'Correlated supplier and buyer records contain an unresolved monetary or posting difference.',
        calculation: {
          formula:
            exception.calculation?.formula ||
            'absolute(reconciliation_exception_difference_minor)',
          reconciliationCalculation:
            exception.calculation || {},
        },
        nextAction:
          exception.nextReviewAction ||
          REVIEW_ACTION.REVIEW_AP_POSTING,
        evidence: [
          ...evidenceForLines(lines),
          ...evidenceForException(exception),
        ],
        limitations: [
          'The amount is potential exposure until the underlying commercial and accounting basis is verified.',
          'This detector does not infer fraud, liability or supplier acceptance.',
        ],
        detectorId:
          'RECOVERY_DEBIT_CREDIT_DIFFERENCE_V1',
      }),
    );
  }

  return opportunities;
}

function aggregateBalanceOpportunities({
  scope,
  reconciliation,
  indexes,
  options,
}) {
  if (!options.includeAggregateControlItems) {
    return [];
  }

  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      !AGGREGATE_BALANCE_EXCEPTION_CLASSES.has(
        exception.exceptionClass,
      )
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );
    const amount = BigInt(
      exception.amount?.amountMinor || 0n,
    );
    const representative = lines[0] || null;

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .SUPPLIER_BALANCE_INCONSISTENCY,
        supplier: representative
          ? supplierKey(representative)
          : null,
        currency: exception.currency,
        amountMinor: amount,
        valueState:
          RECONCILIATION_VALUE_STATE
            .UNQUANTIFIED_EXCEPTION,
        confidence:
          RECOVERY_CONFIDENCE
            .MEDIUM_REVIEW_REQUIRED,
        economicKey: [
          'BALANCE_CONTROL',
          representative
            ? supplierKey(representative) ||
              'UNRESOLVED_SUPPLIER'
            : 'UNRESOLVED_SUPPLIER',
          exception.currency,
          exception.exceptionId,
        ].join('::'),
        overlapKeys: lines.map(
          obligationEconomicKey,
        ),
        lineIds: lines.map(
          (line) => line.lineId,
        ),
        exceptionIds: [
          exception.exceptionId,
        ],
        explanation:
          'The supplier or AP balance roll-forward contains an unexplained aggregate difference.',
        calculation:
          exception.calculation || {
            formula:
              'reconciliation_control_difference',
          },
        nextAction:
          RECOVERY_NEXT_ACTION
            .RECONCILE_SUPPLIER_BALANCE,
        evidence: [
          ...evidenceForLines(lines),
          ...evidenceForException(exception),
        ],
        limitations: [
          'This is an aggregate control difference and is excluded from recovery totals because underlying transaction-level opportunities may overlap.',
          'The difference is not classified as recoverable value without transaction-level evidence.',
        ],
        countingPolicy:
          RECOVERY_COUNTING_POLICY
            .AGGREGATE_CONTROL_DIFFERENCE,
        detectorId:
          'RECOVERY_BALANCE_CONTROL_V1',
      }),
    );
  }

  return opportunities;
}

function missingDocumentOpportunities({
  scope,
  reconciliation,
  indexes,
  options,
}) {
  if (!options.includeMissingDocumentItems) {
    return [];
  }

  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      !MISSING_DOCUMENT_EXCEPTION_CLASSES.has(
        exception.exceptionClass,
      )
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );

    if (lines.length === 0) continue;

    const representative = lines[0];

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .MISSING_FINANCIAL_DOCUMENT,
        supplier: supplierKey(representative),
        currency: exception.currency,
        amountMinor: BigInt(
          exception.amount?.amountMinor || 0n,
        ),
        valueState:
          RECONCILIATION_VALUE_STATE
            .UNQUANTIFIED_EXCEPTION,
        confidence:
          RECOVERY_CONFIDENCE
            .LOW_INCOMPLETE_EVIDENCE,
        economicKey:
          obligationEconomicKey(representative),
        lineIds: lines.map(
          (line) => line.lineId,
        ),
        exceptionIds: [
          exception.exceptionId,
        ],
        explanation:
          'A source document or independent settlement record needed to resolve the financial position is missing.',
        calculation: {
          formula:
            'displayed_amount_is_context_only_not_counted_as_recovery',
          contextualAmountMinor:
            String(
              exception.amount?.amountMinor ||
                '0',
            ),
          missingEvidenceClass:
            exception.exceptionClass,
        },
        nextAction:
          exception.exceptionClass ===
          RECONCILIATION_EXCEPTION_CLASS
            .PAYMENT_NOT_SUPPORTED_BY_BANK
            ? RECOVERY_NEXT_ACTION
                .VERIFY_BANK_SETTLEMENT
            : RECOVERY_NEXT_ACTION
                .REQUEST_MISSING_DOCUMENT,
        evidence: [
          ...evidenceForLines(lines),
          ...evidenceForException(exception),
        ],
        limitations: [
          'The displayed amount provides review context and is excluded from recovery totals.',
          'Missing evidence cannot be converted into a financial claim.',
        ],
        countingPolicy:
          RECOVERY_COUNTING_POLICY
            .UNQUANTIFIED_CONTROL_ITEM,
        detectorId:
          'RECOVERY_MISSING_DOCUMENT_V1',
      }),
    );
  }

  return opportunities;
}

function agedUnresolvedOpportunities({
  scope,
  reconciliation,
  indexes,
  asOfDate,
  options,
}) {
  if (!asOfDate) return [];

  const opportunities = [];

  for (const exception of safeArray(
    reconciliation.exceptions,
  )) {
    if (
      exception.exceptionClass ===
        RECONCILIATION_EXCEPTION_CLASS
          .TIMING_DIFFERENCE ||
      exception.matchState ===
        MATCH_STATE.MATCHED
    ) {
      continue;
    }

    const lines = relatedLinesForException(
      exception,
      indexes,
    );
    const datedLines = lines
      .map((line) => ({
        line,
        date: lineDate(line),
      }))
      .filter((item) => item.date);

    if (datedLines.length === 0) continue;

    const oldest = datedLines.sort(
      (left, right) =>
        left.date.localeCompare(right.date),
    )[0];
    const ageDays = daysBetweenIso(
      oldest.date,
      asOfDate,
    );

    if (
      ageDays === null ||
      ageDays <= options.agedUnresolvedDays
    ) {
      continue;
    }

    const representative = oldest.line;

    opportunities.push(
      createOpportunity({
        scope,
        type:
          RECOVERY_OPPORTUNITY_TYPE
            .AGED_UNRESOLVED_BALANCE,
        supplier: supplierKey(representative),
        currency: exception.currency,
        amountMinor: BigInt(
          exception.amount?.amountMinor || 0n,
        ),
        valueState:
          RECONCILIATION_VALUE_STATE
            .UNQUANTIFIED_EXCEPTION,
        confidence:
          RECOVERY_CONFIDENCE
            .MEDIUM_REVIEW_REQUIRED,
        economicKey:
          obligationEconomicKey(representative),
        overlapKeys: lines.map(
          obligationEconomicKey,
        ),
        lineIds: lines.map(
          (line) => line.lineId,
        ),
        exceptionIds: [
          exception.exceptionId,
        ],
        explanation:
          'An unresolved reconciliation item has remained open beyond the configured aging threshold.',
        calculation: {
          formula:
            'as_of_date - oldest_relevant_source_date',
          asOfDate,
          oldestSourceDate: oldest.date,
          ageDays,
          thresholdDays:
            options.agedUnresolvedDays,
        },
        nextAction:
          RECOVERY_NEXT_ACTION
            .RECONCILE_SUPPLIER_BALANCE,
        evidence: [
          ...evidenceForLines(lines),
          ...evidenceForException(exception),
        ],
        limitations: [
          'Age changes review priority but does not prove recoverability.',
          'This control item overlaps the underlying exception and is excluded from recovery totals.',
        ],
        countingPolicy:
          RECOVERY_COUNTING_POLICY
            .UNQUANTIFIED_CONTROL_ITEM,
        detectorId:
          'RECOVERY_AGED_UNRESOLVED_V1',
        ageDays,
      }),
    );
  }

  return opportunities;
}

function normalizeExternalFinding({
  scope,
  finding,
  indexes,
}) {
  const findingId = optionalText(
    finding.findingId || finding.id,
  );

  if (!findingId) {
    fail(
      'ERR_EXTERNAL_RECOVERY_FINDING_ID_REQUIRED',
    );
  }

  if (finding.scope) {
    assertScopeIsolation(
      scope,
      finding.scope,
      `external finding ${findingId}`,
    );
  }

  const currency = optionalText(
    finding.currency,
  );

  if (!currency) {
    fail(
      'ERR_EXTERNAL_RECOVERY_FINDING_CURRENCY_REQUIRED',
      findingId,
    );
  }

  const amountMinor = BigInt(
    finding.amountMinor ??
      finding.amount?.amountMinor ??
      0n,
  );

  if (amountMinor < 0n) {
    fail(
      'ERR_EXTERNAL_RECOVERY_FINDING_AMOUNT_NEGATIVE',
      findingId,
    );
  }

  const relatedLineIds = sortedUnique(
    finding.relatedLineIds || [],
  );
  const relatedLines = relatedLineIds
    .map((lineId) => indexes.lineById.get(lineId))
    .filter(Boolean);
  const representative = relatedLines[0];
  const economicKey =
    optionalText(finding.economicKey) ||
    (representative
      ? obligationEconomicKey(representative)
      : [
          'EXTERNAL_FINDING',
          findingId,
          currency,
        ].join('::'));

  const incomingState =
    finding.valueState ||
    RECONCILIATION_VALUE_STATE
      .POTENTIAL_EXPOSURE;

  if (
    incomingState ===
      RECONCILIATION_VALUE_STATE
        .CASH_RECOVERED_BANK_SUPPORTED ||
    incomingState ===
      RECONCILIATION_VALUE_STATE
        .VERIFIED_PAYMENT_PREVENTED ||
    incomingState ===
      RECONCILIATION_VALUE_STATE
        .SUPPLIER_ACCEPTED_CREDIT
  ) {
    fail(
      'ERR_EXTERNAL_RECOVERY_VERIFIED_STATE_REQUIRES_VALUE_LEDGER_ADAPTER',
      findingId,
    );
  }

  return createOpportunity({
    scope,
    type:
      finding.opportunityType ||
      RECOVERY_OPPORTUNITY_TYPE
        .EXTERNAL_EXISTING_FINDING,
    supplier:
      optionalText(finding.supplierKey) ||
      (representative
        ? supplierKey(representative)
        : null),
    currency,
    amountMinor,
    valueState: incomingState,
    confidence:
      finding.confidence ||
      RECOVERY_CONFIDENCE
        .MEDIUM_REVIEW_REQUIRED,
    economicKey,
    overlapKeys:
      finding.overlapKeys || [],
    lineIds: relatedLineIds,
    exceptionIds:
      finding.relatedExceptionIds || [],
    matchIds:
      finding.relatedMatchIds || [],
    externalFindingIds: [findingId],
    explanation:
      optionalText(finding.explanation) ||
      'An existing financial-truth finding has been projected into recovery analysis.',
    calculation:
      finding.calculation || {
        formula:
          'amount supplied by existing finding adapter',
      },
    nextAction:
      finding.nextAction ||
      RECOVERY_NEXT_ACTION
        .REVIEW_EXISTING_FINDING,
    evidence: deduplicateEvidence([
      ...(finding.evidence || []),
      ...evidenceForLines(relatedLines),
    ]),
    limitations: [
      ...(finding.limitations || []),
      'The external finding adapter must preserve the originating detector and evidence semantics.',
    ],
    countingPolicy:
      finding.alreadyCounted === true
        ? RECOVERY_COUNTING_POLICY
            .EXTERNAL_ALREADY_COUNTED
        : RECOVERY_COUNTING_POLICY
            .PRIMARY_ECONOMIC_CLAIM,
    detectorId:
      optionalText(finding.detectorId) ||
      'EXTERNAL_FINANCIAL_TRUTH_FINDING',
    metadata: {
      externalFindingType:
        optionalText(finding.findingType),
    },
  });
}

function externalFindingOpportunities({
  scope,
  existingFindings,
  indexes,
}) {
  return safeArray(existingFindings).map(
    (finding) =>
      normalizeExternalFinding({
        scope,
        finding,
        indexes,
      }),
  );
}

function compareOpportunityPriority(
  left,
  right,
) {
  const leftCountable =
    left.countingPolicy ===
    RECOVERY_COUNTING_POLICY
      .PRIMARY_ECONOMIC_CLAIM
      ? 1
      : 0;
  const rightCountable =
    right.countingPolicy ===
    RECOVERY_COUNTING_POLICY
      .PRIMARY_ECONOMIC_CLAIM
      ? 1
      : 0;

  if (leftCountable !== rightCountable) {
    return rightCountable - leftCountable;
  }

  const leftValueRank =
    VALUE_STATE_RANK[left.valueState] ?? -100;
  const rightValueRank =
    VALUE_STATE_RANK[right.valueState] ?? -100;

  if (leftValueRank !== rightValueRank) {
    return rightValueRank - leftValueRank;
  }

  const leftTypePriority =
    TYPE_PRIORITY[left.type] ?? 0;
  const rightTypePriority =
    TYPE_PRIORITY[right.type] ?? 0;

  if (leftTypePriority !== rightTypePriority) {
    return (
      rightTypePriority - leftTypePriority
    );
  }

  const leftEvidence =
    left.evidenceCoverage
      .evidencePointerCount;
  const rightEvidence =
    right.evidenceCoverage
      .evidencePointerCount;

  if (leftEvidence !== rightEvidence) {
    return rightEvidence - leftEvidence;
  }

  const leftAmount = BigInt(
    left.amount.amountMinor,
  );
  const rightAmount = BigInt(
    right.amount.amountMinor,
  );

  if (leftAmount > rightAmount) return -1;
  if (leftAmount < rightAmount) return 1;

  return left.opportunityId.localeCompare(
    right.opportunityId,
  );
}

function buildOverlapGroups(opportunities) {
  const parent = new Map(
    opportunities.map((opportunity) => [
      opportunity.opportunityId,
      opportunity.opportunityId,
    ]),
  );

  function find(id) {
    let root = parent.get(id);

    while (root !== parent.get(root)) {
      root = parent.get(root);
    }

    let cursor = id;

    while (parent.get(cursor) !== root) {
      const next = parent.get(cursor);
      parent.set(cursor, root);
      cursor = next;
    }

    return root;
  }

  function union(leftId, rightId) {
    const leftRoot = find(leftId);
    const rightRoot = find(rightId);

    if (leftRoot === rightRoot) return;

    const retained =
      leftRoot.localeCompare(rightRoot) <= 0
        ? leftRoot
        : rightRoot;
    const moved =
      retained === leftRoot
        ? rightRoot
        : leftRoot;

    parent.set(moved, retained);
  }

  const firstByOverlapKey = new Map();

  for (const opportunity of opportunities) {
    for (const overlapKey of opportunity.overlapKeys) {
      const composite = [
        opportunity.currency,
        overlapKey,
      ].join('::');

      if (firstByOverlapKey.has(composite)) {
        union(
          opportunity.opportunityId,
          firstByOverlapKey.get(composite),
        );
      } else {
        firstByOverlapKey.set(
          composite,
          opportunity.opportunityId,
        );
      }
    }
  }

  const groups = new Map();

  for (const opportunity of opportunities) {
    const root = find(
      opportunity.opportunityId,
    );

    if (!groups.has(root)) {
      groups.set(root, []);
    }

    groups.get(root).push(opportunity);
  }

  return [...groups.values()];
}

function resolveOverlapGroups(opportunities) {
  const groups = buildOverlapGroups(
    opportunities,
  );
  const resolved = [];
  const overlapSummaries = [];

  for (const group of groups) {
    const sorted = [...group].sort(
      compareOpportunityPriority,
    );
    const eligible = sorted.filter(
      (opportunity) =>
        opportunity.countingPolicy ===
          RECOVERY_COUNTING_POLICY
            .PRIMARY_ECONOMIC_CLAIM &&
        COUNTABLE_VALUE_STATES.has(
          opportunity.valueState,
        ) &&
        BigInt(
          opportunity.amount.amountMinor,
        ) > 0n &&
        opportunity.confidence !==
          RECOVERY_CONFIDENCE
            .AMBIGUOUS_QUARANTINED,
    );
    const primary = eligible[0] || null;
    const overlapGroupId = stableRecoveryId(
      'ROVERLAP',
      {
        currency: sorted[0].currency,
        opportunityIds: sorted
          .map(
            (opportunity) =>
              opportunity.opportunityId,
          )
          .sort(),
      },
    );

    for (const opportunity of sorted) {
      const isPrimary =
        primary?.opportunityId ===
        opportunity.opportunityId;
      let countingPolicy =
        opportunity.countingPolicy;

      if (
        primary &&
        !isPrimary &&
        countingPolicy ===
          RECOVERY_COUNTING_POLICY
            .PRIMARY_ECONOMIC_CLAIM
      ) {
        countingPolicy =
          RECOVERY_COUNTING_POLICY
            .SUPERSEDED_OVERLAP;
      }

      resolved.push(
        Object.freeze({
          ...opportunity,
          countingPolicy,
          isPrimaryEconomicClaim: isPrimary,
          includedInTotals: isPrimary,
          supersededByOpportunityId:
            primary && !isPrimary
              ? primary.opportunityId
              : null,
          overlapGroupId,
        }),
      );
    }

    overlapSummaries.push(
      Object.freeze({
        overlapGroupId,
        currency: sorted[0].currency,
        primaryOpportunityId:
          primary?.opportunityId || null,
        opportunityIds: Object.freeze(
          sorted.map(
            (opportunity) =>
              opportunity.opportunityId,
          ),
        ),
        excludedOpportunityIds:
          Object.freeze(
            sorted
              .filter(
                (opportunity) =>
                  opportunity.opportunityId !==
                  primary?.opportunityId,
              )
              .map(
                (opportunity) =>
                  opportunity.opportunityId,
              ),
          ),
        limitation:
          primary && sorted.length > 1
            ? 'Only the primary economic claim contributes to totals. Overlapping detectors remain visible for review.'
            : 'No overlapping countable claim was selected.',
      }),
    );
  }

  return Object.freeze({
    opportunities: Object.freeze(
      resolved.sort((left, right) => {
        if (
          left.includedInTotals !==
          right.includedInTotals
        ) {
          return left.includedInTotals
            ? -1
            : 1;
        }

        return compareOpportunityPriority(
          left,
          right,
        );
      }),
    ),
    overlapGroups: Object.freeze(
      overlapSummaries,
    ),
  });
}

function attachPriorOpportunityReferences(
  opportunities,
  priorOpportunities,
) {
  const priorById = new Map();

  for (const prior of safeArray(
    priorOpportunities,
  )) {
    if (!prior?.opportunityId) continue;

    if (!priorById.has(prior.opportunityId)) {
      priorById.set(
        prior.opportunityId,
        [],
      );
    }

    priorById
      .get(prior.opportunityId)
      .push(prior);
  }

  return opportunities.map((opportunity) => {
    const prior = priorById.get(
      opportunity.opportunityId,
    ) || [];

    return Object.freeze({
      ...opportunity,
      priorOpportunityReferences:
        Object.freeze(
          prior.map((item) =>
            Object.freeze({
              opportunityId:
                item.opportunityId,
              amountMinor:
                String(
                  item.amount?.amountMinor ??
                    item.amountMinor ??
                    '0',
                ),
              valueState:
                item.valueState || null,
              snapshotId:
                item.snapshotId || null,
              createdAt:
                item.createdAt || null,
            }),
          ),
        ),
      changedSincePriorSnapshot:
        prior.length > 0 &&
        prior.some(
          (item) =>
            String(
              item.amount?.amountMinor ??
                item.amountMinor ??
                '0',
            ) !==
              opportunity.amount.amountMinor ||
            item.valueState !==
              opportunity.valueState,
        ),
    });
  });
}

function summarizeByCurrency(opportunities) {
  const summaries = new Map();

  function entry(currency) {
    if (!summaries.has(currency)) {
      summaries.set(currency, {
        currency,
        potentialExposureMinor: 0n,
        evidenceSupportedRecoverableMinor: 0n,
        excludedOverlapMinor: 0n,
        contextualControlMinor: 0n,
        includedOpportunityCount: 0,
        excludedOpportunityCount: 0,
      });
    }

    return summaries.get(currency);
  }

  for (const opportunity of opportunities) {
    const current = entry(
      opportunity.currency,
    );
    const amount = BigInt(
      opportunity.amount.amountMinor,
    );

    if (opportunity.includedInTotals) {
      current.includedOpportunityCount += 1;

      if (
        opportunity.valueState ===
        RECONCILIATION_VALUE_STATE
          .EVIDENCE_SUPPORTED_RECOVERABLE
      ) {
        current
          .evidenceSupportedRecoverableMinor +=
          amount;
      } else if (
        opportunity.valueState ===
        RECONCILIATION_VALUE_STATE
          .POTENTIAL_EXPOSURE
      ) {
        current.potentialExposureMinor +=
          amount;
      }
    } else {
      current.excludedOpportunityCount += 1;

      if (
        opportunity.countingPolicy ===
        RECOVERY_COUNTING_POLICY
          .SUPERSEDED_OVERLAP
      ) {
        current.excludedOverlapMinor += amount;
      } else {
        current.contextualControlMinor +=
          amount;
      }
    }
  }

  return Object.freeze(
    [...summaries.values()]
      .sort((left, right) =>
        left.currency.localeCompare(
          right.currency,
        ),
      )
      .map((summary) =>
        Object.freeze({
          currency: summary.currency,
          potentialExposure: moneySnapshot(
            summary.potentialExposureMinor,
            summary.currency,
          ),
          evidenceSupportedRecoverable:
            moneySnapshot(
              summary
                .evidenceSupportedRecoverableMinor,
              summary.currency,
            ),
          excludedOverlap: moneySnapshot(
            summary.excludedOverlapMinor,
            summary.currency,
          ),
          contextualControlAmount:
            moneySnapshot(
              summary.contextualControlMinor,
              summary.currency,
            ),
          includedOpportunityCount:
            summary.includedOpportunityCount,
          excludedOpportunityCount:
            summary.excludedOpportunityCount,
          warning:
            'Evidence-supported recoverable value is not supplier acceptance, recovered cash, realized savings or verified prevented payment.',
        }),
      ),
  );
}

function summarizeBySupplier(opportunities) {
  const summaries = new Map();

  for (const opportunity of opportunities) {
    const supplier =
      opportunity.supplierKey ||
      'UNRESOLVED_SUPPLIER';
    const key = [
      supplier,
      opportunity.currency,
    ].join('::');

    if (!summaries.has(key)) {
      summaries.set(key, {
        supplierKey: supplier,
        currency: opportunity.currency,
        includedAmountMinor: 0n,
        opportunityCount: 0,
        highEvidenceCount: 0,
        types: new Set(),
      });
    }

    const summary = summaries.get(key);
    summary.opportunityCount += 1;
    summary.types.add(opportunity.type);

    if (opportunity.includedInTotals) {
      summary.includedAmountMinor += BigInt(
        opportunity.amount.amountMinor,
      );
    }

    if (
      opportunity.confidence ===
      RECOVERY_CONFIDENCE
        .HIGH_EVIDENCE_SUPPORTED
    ) {
      summary.highEvidenceCount += 1;
    }
  }

  return Object.freeze(
    [...summaries.values()]
      .map((summary) =>
        Object.freeze({
          supplierKey:
            summary.supplierKey,
          currency: summary.currency,
          includedAmount: moneySnapshot(
            summary.includedAmountMinor,
            summary.currency,
          ),
          opportunityCount:
            summary.opportunityCount,
          highEvidenceCount:
            summary.highEvidenceCount,
          opportunityTypes: Object.freeze(
            [...summary.types].sort(),
          ),
        }),
      )
      .sort((left, right) => {
        const supplierOrder =
          left.supplierKey.localeCompare(
            right.supplierKey,
          );

        return supplierOrder !== 0
          ? supplierOrder
          : left.currency.localeCompare(
              right.currency,
            );
      }),
  );
}

export function discoverRecoveryOpportunities({
  scope,
  lines = [],
  reconciliation,
  existingFindings = [],
  priorOpportunities = [],
  asOfDate = null,
  options = {},
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedOptions =
    validateOptions(options);

  validateInputs({
    scope: normalizedScope,
    lines,
    reconciliation,
  });

  const indexes = buildIndexes(
    lines,
    reconciliation,
  );
  const candidates = [
    ...supplierCreditOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
    }),
    ...duplicateObligationOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
    }),
    ...duplicatePaymentOpportunities({
      scope: normalizedScope,
      lines,
      indexes,
      options: normalizedOptions,
    }),
    ...paymentExceedsObligationOpportunities({
      scope: normalizedScope,
      lines,
      indexes,
    }),
    ...overbillingOpportunities({
      scope: normalizedScope,
      lines,
    }),
    ...unallocatedBankPaymentOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
    }),
    ...differenceOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
    }),
    ...aggregateBalanceOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
      options: normalizedOptions,
    }),
    ...missingDocumentOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
      options: normalizedOptions,
    }),
    ...agedUnresolvedOpportunities({
      scope: normalizedScope,
      reconciliation,
      indexes,
      asOfDate,
      options: normalizedOptions,
    }),
    ...externalFindingOpportunities({
      scope: normalizedScope,
      existingFindings,
      indexes,
    }),
  ];

  const resolved =
    resolveOverlapGroups(candidates);
  const opportunities =
    attachPriorOpportunityReferences(
      resolved.opportunities,
      priorOpportunities,
    );
  const recoveryAnalysisId =
    stableRecoveryId('RANALYSIS', {
      scope: normalizedScope,
      reconciliationId:
        reconciliation.reconciliationId,
      opportunityIds: opportunities
        .map(
          (opportunity) =>
            opportunity.opportunityId,
        )
        .sort(),
      asOfDate,
    });

  return Object.freeze({
    recoveryAnalysisId,
    engineVersion:
      '1.0.0-financial-recovery-opportunities',
    scope: normalizedScope,
    reconciliationId:
      reconciliation.reconciliationId,
    asOfDate,
    opportunities: Object.freeze(
      opportunities,
    ),
    overlapGroups: resolved.overlapGroups,
    currencySummaries:
      summarizeByCurrency(opportunities),
    supplierSummaries:
      summarizeBySupplier(opportunities),
    limitations: Object.freeze([
      'Potential exposure is not evidence-supported recoverable value.',
      'Evidence-supported recoverable value is not a supplier-accepted credit, recovered cash, realized savings or verified prevented payment.',
      'No output is promoted to supplier-accepted, recovered-cash or prevented-payment state by this detector.',
      'Cross-currency aggregation and inferred foreign-exchange conversion were not performed.',
      'Aggregate balance controls, missing-document items, aged controls and overlapping secondary detectors are excluded from totals.',
      'Contractual entitlement, legal set-off rights and supplier liability require human review.',
      'A content hash demonstrates integrity, not source authenticity.',
    ]),
    summary: Object.freeze({
      candidateCount: candidates.length,
      opportunityCount:
        opportunities.length,
      includedInTotalsCount:
        opportunities.filter(
          (opportunity) =>
            opportunity.includedInTotals,
        ).length,
      evidenceSupportedCount:
        opportunities.filter(
          (opportunity) =>
            opportunity.includedInTotals &&
            opportunity.valueState ===
              RECONCILIATION_VALUE_STATE
                .EVIDENCE_SUPPORTED_RECOVERABLE,
        ).length,
      potentialExposureCount:
        opportunities.filter(
          (opportunity) =>
            opportunity.includedInTotals &&
            opportunity.valueState ===
              RECONCILIATION_VALUE_STATE
                .POTENTIAL_EXPOSURE,
        ).length,
      excludedOverlapCount:
        opportunities.filter(
          (opportunity) =>
            opportunity.countingPolicy ===
            RECOVERY_COUNTING_POLICY
              .SUPERSEDED_OVERLAP,
        ).length,
      aggregateControlCount:
        opportunities.filter(
          (opportunity) =>
            opportunity.countingPolicy ===
              RECOVERY_COUNTING_POLICY
                .AGGREGATE_CONTROL_DIFFERENCE ||
            opportunity.countingPolicy ===
              RECOVERY_COUNTING_POLICY
                .UNQUANTIFIED_CONTROL_ITEM,
        ).length,
      overlapGroupCount:
        resolved.overlapGroups.length,
    }),
  });
}

export function findRecoveryOpportunity(
  recoveryAnalysis,
  opportunityId,
) {
  const target = optionalText(opportunityId);

  if (!target) {
    fail(
      'ERR_RECOVERY_OPPORTUNITY_ID_REQUIRED',
    );
  }

  return (
    safeArray(
      recoveryAnalysis?.opportunities,
    ).find(
      (opportunity) =>
        opportunity.opportunityId === target,
    ) || null
  );
}

export function getRecoveryEvidenceChain(
  recoveryAnalysis,
  opportunityId,
) {
  const opportunity =
    findRecoveryOpportunity(
      recoveryAnalysis,
      opportunityId,
    );

  if (!opportunity) return null;

  return Object.freeze({
    recoveryAnalysisId:
      recoveryAnalysis.recoveryAnalysisId,
    reconciliationId:
      recoveryAnalysis.reconciliationId,
    opportunityId:
      opportunity.opportunityId,
    type: opportunity.type,
    valueState: opportunity.valueState,
    amount: opportunity.amount,
    countingPolicy:
      opportunity.countingPolicy,
    includedInTotals:
      opportunity.includedInTotals,
    supersededByOpportunityId:
      opportunity.supersededByOpportunityId,
    relatedLineIds:
      opportunity.relatedLineIds,
    relatedExceptionIds:
      opportunity.relatedExceptionIds,
    relatedMatchIds:
      opportunity.relatedMatchIds,
    relatedExternalFindingIds:
      opportunity.relatedExternalFindingIds,
    calculation:
      opportunity.calculation,
    evidence:
      opportunity.evidence,
    evidenceCoverage:
      opportunity.evidenceCoverage,
    limitations:
      opportunity.limitations,
  });
}

export function selectRecoveryQueue({
  recoveryAnalysis,
  supplierKey: requestedSupplierKey = null,
  currency = null,
  valueStates = null,
  types = null,
  includedInTotals = null,
  minimumAgeDays = null,
} = {}) {
  const allowedStates = valueStates
    ? new Set(valueStates)
    : null;
  const allowedTypes = types
    ? new Set(types)
    : null;

  return Object.freeze(
    safeArray(
      recoveryAnalysis?.opportunities,
    ).filter((opportunity) => {
      if (
        requestedSupplierKey &&
        opportunity.supplierKey !==
          requestedSupplierKey
      ) {
        return false;
      }

      if (
        currency &&
        opportunity.currency !== currency
      ) {
        return false;
      }

      if (
        allowedStates &&
        !allowedStates.has(
          opportunity.valueState,
        )
      ) {
        return false;
      }

      if (
        allowedTypes &&
        !allowedTypes.has(opportunity.type)
      ) {
        return false;
      }

      if (
        includedInTotals !== null &&
        opportunity.includedInTotals !==
          Boolean(includedInTotals)
      ) {
        return false;
      }

      if (
        minimumAgeDays !== null &&
        (opportunity.ageDays === null ||
          opportunity.ageDays <
            minimumAgeDays)
      ) {
        return false;
      }

      return true;
    }),
  );
}
