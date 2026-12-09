// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Supplier-statement and AP balance roll-forward analysis.
//
// Opening and closing balances are checked independently for each
// supplier, supplier account, legal entity and currency. Cross-currency
// aggregation is never performed.

import {
  absoluteMinor,
  BALANCE_EFFECT,
  EXCEPTION_SEVERITY,
  MATCH_CONFIDENCE,
  moneySnapshot,
  normalizeScope,
  RECONCILIATION_EXCEPTION_CLASS,
  RECONCILIATION_LINE_KIND,
  RECONCILIATION_SOURCE_KIND,
  REVIEW_ACTION,
  stableRecoveryId,
  sumMinor,
} from './contracts.js';

function supplierPartition(line) {
  return (
    line.supplierAccountId ||
    line.supplierId ||
    line.supplierTaxId ||
    line.supplierName ||
    'UNRESOLVED_SUPPLIER'
  );
}

function accountPartition(line) {
  return (
    line.legalEntityAccountId ||
    'UNRESOLVED_LEGAL_ENTITY_ACCOUNT'
  );
}

function groupKey(line) {
  return [
    supplierPartition(line),
    accountPartition(line),
    line.currency,
  ].join('::');
}

function chooseBalanceValue(line, role) {
  if (role === 'OPENING') {
    if (line.openingBalanceMinor !== null) {
      return line.openingBalanceMinor;
    }

    if (
      line.lineKind ===
      RECONCILIATION_LINE_KIND.OPENING_BALANCE
    ) {
      if (line.runningBalanceMinor !== null) {
        return line.runningBalanceMinor;
      }

      return absoluteMinor(line.amountMinor);
    }
  }

  if (role === 'CLOSING') {
    if (line.closingBalanceMinor !== null) {
      return line.closingBalanceMinor;
    }

    if (
      line.lineKind ===
      RECONCILIATION_LINE_KIND.CLOSING_BALANCE
    ) {
      if (line.runningBalanceMinor !== null) {
        return line.runningBalanceMinor;
      }

      return absoluteMinor(line.amountMinor);
    }
  }

  return null;
}

function evidenceForLines(lines = []) {
  return lines
    .filter((line) => line.evidence)
    .map((line) => ({
      lineId: line.lineId,
      sourceId: line.evidence.sourceId,
      sourceSha256: line.evidence.sourceSha256,
      rowNumber: line.evidence.rowNumber,
      fieldReferences:
        line.evidence.fieldReferences,
      authenticityClaim:
        line.evidence.authenticityClaim,
    }));
}

function createRollForwardException({
  scope,
  exceptionClass,
  currency,
  difference,
  group,
  explanation,
  nextReviewAction,
  calculation,
  relatedLineIds,
  evidence,
  limitations,
}) {
  const amount = absoluteMinor(difference);

  return Object.freeze({
    exceptionId: stableRecoveryId('REX', {
      scope,
      exceptionClass,
      currency,
      groupKey: group.groupKey,
      differenceMinor: difference.toString(),
      relatedLineIds,
    }),
    scope,
    exceptionClass,
    severity:
      amount === 0n
        ? EXCEPTION_SEVERITY.INFORMATIONAL
        : EXCEPTION_SEVERITY.MEDIUM,
    confidence:
      group.openingBalance !== null &&
      group.closingBalance !== null
        ? MATCH_CONFIDENCE.HIGH_DETERMINISTIC
        : MATCH_CONFIDENCE.AMBIGUOUS_REQUIRES_REVIEW,
    matchState: 'UNMATCHED',
    supplierKey: group.supplierKey,
    legalEntityAccountKey:
      group.legalEntityAccountKey,
    currency,
    amount: moneySnapshot(amount, currency),
    signedDifference: moneySnapshot(
      difference,
      currency,
    ),
    valueState: 'UNQUANTIFIED_EXCEPTION',
    explanation,
    nextReviewAction,
    calculation,
    relatedLineIds: Object.freeze(
      [...relatedLineIds],
    ),
    evidence: Object.freeze([...evidence]),
    limitations: Object.freeze([
      ...new Set(limitations),
    ]),
  });
}

function analyseGroup(scope, group) {
  const exceptions = [];
  const limitations = [];

  if (group.openingCandidates.length > 1) {
    limitations.push(
      'Multiple opening-balance rows exist for this supplier/account/currency partition.',
    );
  }

  if (group.closingCandidates.length > 1) {
    limitations.push(
      'Multiple closing-balance rows exist for this supplier/account/currency partition.',
    );
  }

  const openingValues = group.openingCandidates
    .map((line) => chooseBalanceValue(line, 'OPENING'))
    .filter((value) => value !== null);

  const closingValues = group.closingCandidates
    .map((line) => chooseBalanceValue(line, 'CLOSING'))
    .filter((value) => value !== null);

  const uniqueOpening = [
    ...new Set(
      openingValues.map((value) => value.toString()),
    ),
  ].map(BigInt);

  const uniqueClosing = [
    ...new Set(
      closingValues.map((value) => value.toString()),
    ),
  ].map(BigInt);

  if (uniqueOpening.length > 1) {
    const maximum = uniqueOpening.reduce(
      (result, value) =>
        value > result ? value : result,
    );
    const minimum = uniqueOpening.reduce(
      (result, value) =>
        value < result ? value : result,
    );

    exceptions.push(
      createRollForwardException({
        scope,
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.OPENING_BALANCE_DISAGREEMENT,
        currency: group.currency,
        difference: maximum - minimum,
        group,
        explanation:
          'The source contains conflicting opening balances for the same supplier, account and currency.',
        nextReviewAction:
          REVIEW_ACTION.REVIEW_OPENING_BALANCE,
        calculation: Object.freeze({
          formula:
            'maximum_opening_balance_minor - minimum_opening_balance_minor',
          openingBalanceCandidates:
            uniqueOpening.map(String),
        }),
        relatedLineIds:
          group.openingCandidates.map(
            (line) => line.lineId,
          ),
        evidence: evidenceForLines(
          group.openingCandidates,
        ),
        limitations,
      }),
    );
  }

  if (uniqueClosing.length > 1) {
    const maximum = uniqueClosing.reduce(
      (result, value) =>
        value > result ? value : result,
    );
    const minimum = uniqueClosing.reduce(
      (result, value) =>
        value < result ? value : result,
    );

    exceptions.push(
      createRollForwardException({
        scope,
        exceptionClass:
          RECONCILIATION_EXCEPTION_CLASS.CLOSING_BALANCE_DISAGREEMENT,
        currency: group.currency,
        difference: maximum - minimum,
        group,
        explanation:
          'The source contains conflicting closing balances for the same supplier, account and currency.',
        nextReviewAction:
          REVIEW_ACTION.REVIEW_CLOSING_BALANCE,
        calculation: Object.freeze({
          formula:
            'maximum_closing_balance_minor - minimum_closing_balance_minor',
          closingBalanceCandidates:
            uniqueClosing.map(String),
        }),
        relatedLineIds:
          group.closingCandidates.map(
            (line) => line.lineId,
          ),
        evidence: evidenceForLines(
          group.closingCandidates,
        ),
        limitations,
      }),
    );
  }

  const openingBalance =
    uniqueOpening.length === 1
      ? uniqueOpening[0]
      : null;
  const closingBalance =
    uniqueClosing.length === 1
      ? uniqueClosing[0]
      : null;

  const movementLines = group.lines.filter(
    (line) =>
      line.lineKind !==
        RECONCILIATION_LINE_KIND.OPENING_BALANCE &&
      line.lineKind !==
        RECONCILIATION_LINE_KIND.CLOSING_BALANCE &&
      line.balanceEffect !==
        BALANCE_EFFECT.NO_PAYABLE_EFFECT,
  );

  const movementsMinor = sumMinor(
    movementLines.map((line) => line.amountMinor),
  );

  const calculatedClosing =
    openingBalance === null
      ? null
      : openingBalance + movementsMinor;

  const rollForwardDifference =
    calculatedClosing === null ||
    closingBalance === null
      ? null
      : calculatedClosing - closingBalance;

  if (
    rollForwardDifference !== null &&
    rollForwardDifference !== 0n
  ) {
    exceptions.push(
      createRollForwardException({
        scope,
        exceptionClass:
          group.sourceKind ===
          RECONCILIATION_SOURCE_KIND.AP_LEDGER
            ? RECONCILIATION_EXCEPTION_CLASS.AP_ROLL_FORWARD_FAILURE
            : RECONCILIATION_EXCEPTION_CLASS.STATEMENT_ROLL_FORWARD_FAILURE,
        currency: group.currency,
        difference: rollForwardDifference,
        group,
        explanation:
          'Opening balance plus recorded period movements does not equal the supplied closing balance.',
        nextReviewAction:
          REVIEW_ACTION.REVIEW_CLOSING_BALANCE,
        calculation: Object.freeze({
          formula:
            'opening_balance_minor + period_movements_minor - supplied_closing_balance_minor',
          openingBalanceMinor:
            openingBalance.toString(),
          periodMovementsMinor:
            movementsMinor.toString(),
          calculatedClosingMinor:
            calculatedClosing.toString(),
          suppliedClosingMinor:
            closingBalance.toString(),
          differenceMinor:
            rollForwardDifference.toString(),
        }),
        relatedLineIds: [
          ...group.openingCandidates.map(
            (line) => line.lineId,
          ),
          ...movementLines.map(
            (line) => line.lineId,
          ),
          ...group.closingCandidates.map(
            (line) => line.lineId,
          ),
        ],
        evidence: evidenceForLines(group.lines),
        limitations,
      }),
    );
  }

  if (openingBalance === null) {
    limitations.push(
      'No unique opening balance was available; complete roll-forward verification was not possible.',
    );
  }

  if (closingBalance === null) {
    limitations.push(
      'No unique closing balance was available; complete roll-forward verification was not possible.',
    );
  }

  const runningBalanceChecks = [];
  let priorRunningBalance = openingBalance;

  for (const line of [...group.lines].sort(
    compareChronologically,
  )) {
    if (
      line.lineKind ===
        RECONCILIATION_LINE_KIND.OPENING_BALANCE ||
      line.lineKind ===
        RECONCILIATION_LINE_KIND.CLOSING_BALANCE ||
      line.runningBalanceMinor === null ||
      priorRunningBalance === null
    ) {
      if (line.runningBalanceMinor !== null) {
        priorRunningBalance =
          line.runningBalanceMinor;
      }
      continue;
    }

    const expected =
      priorRunningBalance + line.amountMinor;
    const difference =
      expected - line.runningBalanceMinor;

    runningBalanceChecks.push(
      Object.freeze({
        lineId: line.lineId,
        priorRunningBalanceMinor:
          priorRunningBalance.toString(),
        movementMinor: line.amountMinor.toString(),
        expectedRunningBalanceMinor:
          expected.toString(),
        suppliedRunningBalanceMinor:
          line.runningBalanceMinor.toString(),
        differenceMinor: difference.toString(),
        reconciled: difference === 0n,
      }),
    );

    priorRunningBalance =
      line.runningBalanceMinor;
  }

  return Object.freeze({
    rollForwardId: stableRecoveryId('ROLL', {
      scope,
      groupKey: group.groupKey,
      sourceKind: group.sourceKind,
      currency: group.currency,
      lineIds: group.lines
        .map((line) => line.lineId)
        .sort(),
    }),
    scope,
    sourceKind: group.sourceKind,
    supplierKey: group.supplierKey,
    legalEntityAccountKey:
      group.legalEntityAccountKey,
    currency: group.currency,
    openingBalance:
      openingBalance === null
        ? null
        : moneySnapshot(
            openingBalance,
            group.currency,
          ),
    movements: moneySnapshot(
      movementsMinor,
      group.currency,
    ),
    calculatedClosing:
      calculatedClosing === null
        ? null
        : moneySnapshot(
            calculatedClosing,
            group.currency,
          ),
    suppliedClosing:
      closingBalance === null
        ? null
        : moneySnapshot(
            closingBalance,
            group.currency,
          ),
    difference:
      rollForwardDifference === null
        ? null
        : moneySnapshot(
            rollForwardDifference,
            group.currency,
          ),
    reconciled:
      rollForwardDifference !== null &&
      rollForwardDifference === 0n,
    verificationComplete:
      openingBalance !== null &&
      closingBalance !== null,
    runningBalanceChecks: Object.freeze(
      runningBalanceChecks,
    ),
    lineIds: Object.freeze(
      group.lines.map((line) => line.lineId),
    ),
    limitations: Object.freeze([
      ...new Set(limitations),
    ]),
    exceptions: Object.freeze(exceptions),
  });
}

function compareChronologically(left, right) {
  const leftDate =
    left.valueDate ||
    left.postingDate ||
    left.documentDate ||
    left.statementPeriodStart ||
    '9999-12-31';

  const rightDate =
    right.valueDate ||
    right.postingDate ||
    right.documentDate ||
    right.statementPeriodStart ||
    '9999-12-31';

  const dateOrder = leftDate.localeCompare(rightDate);
  if (dateOrder !== 0) return dateOrder;

  const leftRow = left.evidence?.rowNumber ?? 0;
  const rightRow = right.evidence?.rowNumber ?? 0;

  if (leftRow !== rightRow) {
    return leftRow - rightRow;
  }

  return left.lineId.localeCompare(right.lineId);
}

export function analyseBalanceRollForwards({
  scope,
  lines = [],
  sourceKinds = [
    RECONCILIATION_SOURCE_KIND.SUPPLIER_STATEMENT,
    RECONCILIATION_SOURCE_KIND.AP_LEDGER,
  ],
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const includedSourceKinds = new Set(sourceKinds);
  const groups = new Map();

  for (const line of lines) {
    if (!includedSourceKinds.has(line.sourceKind)) {
      continue;
    }

    const key = [
      line.sourceKind,
      groupKey(line),
    ].join('::');

    if (!groups.has(key)) {
      groups.set(key, {
        groupKey: key,
        sourceKind: line.sourceKind,
        supplierKey: supplierPartition(line),
        legalEntityAccountKey:
          accountPartition(line),
        currency: line.currency,
        lines: [],
        openingCandidates: [],
        closingCandidates: [],
      });
    }

    const group = groups.get(key);
    group.lines.push(line);

    if (
      line.lineKind ===
        RECONCILIATION_LINE_KIND.OPENING_BALANCE ||
      line.openingBalanceMinor !== null
    ) {
      group.openingCandidates.push(line);
    }

    if (
      line.lineKind ===
        RECONCILIATION_LINE_KIND.CLOSING_BALANCE ||
      line.closingBalanceMinor !== null
    ) {
      group.closingCandidates.push(line);
    }
  }

  const rollForwards = [...groups.values()]
    .map((group) =>
      analyseGroup(normalizedScope, group),
    )
    .sort((left, right) => {
      const sourceOrder =
        left.sourceKind.localeCompare(
          right.sourceKind,
        );

      if (sourceOrder !== 0) return sourceOrder;

      const supplierOrder =
        left.supplierKey.localeCompare(
          right.supplierKey,
        );

      if (supplierOrder !== 0) return supplierOrder;

      return left.currency.localeCompare(
        right.currency,
      );
    });

  return Object.freeze({
    rollForwards: Object.freeze(rollForwards),
    exceptions: Object.freeze(
      rollForwards.flatMap(
        (item) => item.exceptions,
      ),
    ),
    summary: Object.freeze({
      groupCount: rollForwards.length,
      verificationCompleteCount:
        rollForwards.filter(
          (item) => item.verificationComplete,
        ).length,
      reconciledCount: rollForwards.filter(
        (item) => item.reconciled,
      ).length,
      exceptionCount: rollForwards.reduce(
        (total, item) =>
          total + item.exceptions.length,
        0,
      ),
    }),
  });
}
