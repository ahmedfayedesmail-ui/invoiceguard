// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Evidence-backed AP close readiness and period control.
//
// This capability identifies whether supplier reconciliation work is complete
// enough for human sign-off. It never certifies financial statements, posts a
// journal or closes a period in an ERP.

import {
  assertScopeIsolation,
  moneySnapshot,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';

export const CLOSE_READINESS_STATE =
  Object.freeze({
    NOT_READY: 'NOT_READY',
    READY_WITH_LIMITATIONS:
      'READY_WITH_LIMITATIONS',
    READY_FOR_HUMAN_SIGN_OFF:
      'READY_FOR_HUMAN_SIGN_OFF',
  });

export const CLOSE_BLOCKER_CLASS =
  Object.freeze({
    COVERAGE_GAP: 'COVERAGE_GAP',
    UNRECONCILED_BALANCE:
      'UNRECONCILED_BALANCE',
    HIGH_PRIORITY_EXCEPTION:
      'HIGH_PRIORITY_EXCEPTION',
    AMBIGUOUS_MATCH: 'AMBIGUOUS_MATCH',
    EVIDENCE_REQUEST_OPEN:
      'EVIDENCE_REQUEST_OPEN',
    MATERIAL_DECISION_CHANGED:
      'MATERIAL_DECISION_CHANGED',
    OPEN_RECOVERY_ACCOUNTING_ACTION:
      'OPEN_RECOVERY_ACCOUNTING_ACTION',
  });

function fail(code, detail = '') {
  const error = new Error(
    detail ? `${code}: ${detail}` : code,
  );
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function deepFreeze(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.isFrozen(value)
  ) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function blocker({
  scope,
  blockerClass,
  subjectType,
  subjectId,
  severity,
  description,
  amount = null,
  evidenceReferences = [],
  nextAction,
}) {
  return deepFreeze({
    blockerId: stableRecoveryId(
      'CLOSEBLOCKER',
      {
        scope,
        blockerClass,
        subjectType,
        subjectId,
      },
    ),
    scope,
    blockerClass,
    subjectType,
    subjectId,
    severity,
    description,
    amount,
    evidenceReferences:
      Object.freeze(evidenceReferences),
    nextAction,
  });
}

function rollForwardDifference(rollForward) {
  const stated =
    rollForward.closingBalance?.amountMinor;
  const calculated =
    rollForward.calculatedClosingBalance
      ?.amountMinor;

  if (
    stated === undefined ||
    stated === null ||
    calculated === undefined ||
    calculated === null
  ) {
    return null;
  }

  return (
    BigInt(stated) - BigInt(calculated)
  );
}

function accountingActionOpen(caseRecord) {
  const projection =
    caseRecord.currentProjection;
  const status = projection?.status;

  return (
    projection?.isOpen === true &&
    [
      'SUPPLIER_ACCEPTED',
      'PAYMENT_CORRECTION_PENDING',
      'CASH_RECOVERY_EVIDENCED',
    ].includes(status)
  );
}

export function assessApCloseReadiness({
  scope,
  session,
  cases = [],
  materialityByCurrency = {},
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!session?.sessionId) {
    fail(
      'ERR_CLOSE_READINESS_SESSION_REQUIRED',
    );
  }

  assertScopeIsolation(
    normalizedScope,
    session.scope,
    `session ${session.sessionId}`,
  );

  const blockers = [];
  const limitations = [
    ...safeArray(session.limitations),
  ];

  for (const coverage of safeArray(
    session.reconciliation?.coverage,
  )) {
    if (coverage.state === 'PERFORMED') {
      continue;
    }

    blockers.push(
      blocker({
        scope: normalizedScope,
        blockerClass:
          CLOSE_BLOCKER_CLASS.COVERAGE_GAP,
        subjectType:
          'RECONCILIATION_LAYER',
        subjectId: coverage.layer,
        severity:
          coverage.state ===
          'NOT_PERFORMED'
            ? 'HIGH'
            : 'MEDIUM',
        description:
          coverage.reason ||
          `Reconciliation layer ${coverage.layer} was not fully performed.`,
        nextAction:
          'Import and map the missing source or accept limited coverage in the human sign-off.',
      }),
    );
  }

  for (const rollForward of safeArray(
    session.reconciliation?.rollForwards,
  )) {
    const difference =
      rollForwardDifference(rollForward);

    if (
      difference === null ||
      difference === 0n
    ) {
      continue;
    }

    const currency =
      optionalText(rollForward.currency) ||
      optionalText(
        rollForward.closingBalance?.currency,
      );

    if (!currency) {
      limitations.push(
        `Roll-forward ${rollForward.rollForwardId} has no currency and could not be assessed against materiality.`,
      );
      continue;
    }

    const absolute =
      difference < 0n
        ? -difference
        : difference;
    const threshold = BigInt(
      materialityByCurrency[currency] ?? 0n,
    );

    if (absolute <= threshold) {
      continue;
    }

    blockers.push(
      blocker({
        scope: normalizedScope,
        blockerClass:
          CLOSE_BLOCKER_CLASS
            .UNRECONCILED_BALANCE,
        subjectType:
          'BALANCE_ROLL_FORWARD',
        subjectId:
          rollForward.rollForwardId,
        severity: 'HIGH',
        description:
          'Supplier stated closing balance does not agree with the calculated roll-forward above the configured materiality threshold.',
        amount: moneySnapshot(
          difference,
          currency,
        ),
        evidenceReferences:
          safeArray(rollForward.evidence),
        nextAction:
          'Investigate the opening balance, period lines and statement closing balance before sign-off.',
      }),
    );
  }

  for (const queueItem of safeArray(
    session.reviewQueue,
  )) {
    if (
      queueItem.priority === 'CRITICAL' ||
      queueItem.priority === 'HIGH'
    ) {
      blockers.push(
        blocker({
          scope: normalizedScope,
          blockerClass:
            queueItem.reviewState ===
            'AMBIGUOUS'
              ? CLOSE_BLOCKER_CLASS
                  .AMBIGUOUS_MATCH
              : CLOSE_BLOCKER_CLASS
                  .HIGH_PRIORITY_EXCEPTION,
          subjectType:
            queueItem.subject.subjectType,
          subjectId:
            queueItem.subject.subjectId,
          severity: queueItem.priority,
          description:
            queueItem.classification ||
            'High-priority review item remains open.',
          amount: queueItem.amount,
          evidenceReferences:
            queueItem.evidenceReferences,
          nextAction:
            queueItem.nextReviewAction ||
            'Complete human review and record an append-only decision.',
        }),
      );
    } else if (
      queueItem.reviewState ===
      'EVIDENCE_REQUESTED'
    ) {
      blockers.push(
        blocker({
          scope: normalizedScope,
          blockerClass:
            CLOSE_BLOCKER_CLASS
              .EVIDENCE_REQUEST_OPEN,
          subjectType:
            queueItem.subject.subjectType,
          subjectId:
            queueItem.subject.subjectId,
          severity: 'MEDIUM',
          description:
            'A material evidence request remains open.',
          amount: queueItem.amount,
          evidenceReferences:
            queueItem.evidenceReferences,
          nextAction:
            'Provide the requested evidence or explicitly accept the resulting coverage limitation.',
        }),
      );
    }
  }

  for (const carryForward of safeArray(
    session.stages?.find(
      (stage) =>
        stage.stage === 'INVESTIGATE',
    )?.output?.carryForward,
  )) {
    if (
      carryForward.state !==
      'MATERIAL_CHANGE_REQUIRES_REVIEW'
    ) {
      continue;
    }

    blockers.push(
      blocker({
        scope: normalizedScope,
        blockerClass:
          CLOSE_BLOCKER_CLASS
            .MATERIAL_DECISION_CHANGED,
        subjectType:
          carryForward.subject.subjectType,
        subjectId:
          carryForward.subject.subjectId,
        severity: 'HIGH',
        description:
          carryForward.reason,
        nextAction:
          'Review the changed amount, classification, line membership or evidence and record a new decision.',
      }),
    );
  }

  for (const caseRecord of safeArray(cases)) {
    assertScopeIsolation(
      normalizedScope,
      caseRecord.scope,
      `recovery case ${caseRecord.caseId}`,
    );

    if (!accountingActionOpen(caseRecord)) {
      continue;
    }

    blockers.push(
      blocker({
        scope: normalizedScope,
        blockerClass:
          CLOSE_BLOCKER_CLASS
            .OPEN_RECOVERY_ACCOUNTING_ACTION,
        subjectType:
          'FINANCIAL_RECOVERY_CASE',
        subjectId: caseRecord.caseId,
        severity: 'MEDIUM',
        description:
          'A supplier-accepted credit, payment correction or bank-supported recovery still requires accounting treatment or explicit close-period disposition.',
        amount:
          caseRecord.opportunity?.amount ||
          null,
        evidenceReferences:
          safeArray(
            caseRecord.opportunity?.evidence,
          ),
        nextAction:
          'Confirm the accounting treatment or carry-forward decision without representing the case status as an ERP posting.',
      }),
    );
  }

  const highBlockers = blockers.filter(
    (item) =>
      item.severity === 'CRITICAL' ||
      item.severity === 'HIGH',
  );
  const coverageGaps = blockers.filter(
    (item) =>
      item.blockerClass ===
      CLOSE_BLOCKER_CLASS.COVERAGE_GAP,
  );
  const readinessState =
    highBlockers.length > 0
      ? CLOSE_READINESS_STATE.NOT_READY
      : blockers.length > 0 ||
          coverageGaps.length > 0 ||
          limitations.length > 0
        ? CLOSE_READINESS_STATE
            .READY_WITH_LIMITATIONS
        : CLOSE_READINESS_STATE
            .READY_FOR_HUMAN_SIGN_OFF;

  return deepFreeze({
    closeReadinessId:
      stableRecoveryId(
        'CLOSEREADINESS',
        {
          scope: normalizedScope,
          sessionId: session.sessionId,
          blockerIds: blockers
            .map((item) => item.blockerId)
            .sort(),
        },
      ),
    scope: normalizedScope,
    sessionId: session.sessionId,
    periodId: session.periodId,
    asOfDate: session.asOfDate,
    readinessState,
    eligibleForUnqualifiedHumanSignOff:
      readinessState ===
      CLOSE_READINESS_STATE
        .READY_FOR_HUMAN_SIGN_OFF,
    eligibleForLimitedCoverageHumanSignOff:
      highBlockers.length === 0,
    blockerCount: blockers.length,
    highPriorityBlockerCount:
      highBlockers.length,
    blockers: Object.freeze(
      blockers.sort((left, right) => {
        const severityOrder = {
          CRITICAL: 4,
          HIGH: 3,
          MEDIUM: 2,
          LOW: 1,
        };

        return (
          (severityOrder[right.severity] ||
            0) -
            (severityOrder[left.severity] ||
              0) ||
          left.blockerId.localeCompare(
            right.blockerId,
          )
        );
      }),
    ),
    limitations: Object.freeze([
      ...new Set(limitations),
      'Readiness is decision support for human sign-off and is not a financial-statement certification.',
      'This assessment does not post journals, close an ERP period or authenticate source documents.',
    ]),
  });
}
