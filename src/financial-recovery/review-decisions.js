// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Append-only human review decisions, ambiguity resolution and review queues.
//
// Financial truth and governance invariants:
// - Review decisions never erase, rewrite or mutate prior decisions.
// - A reviewer decision is not bank evidence, supplier acceptance, payment
//   prevention, recovered cash, source authenticity or realized savings.
// - Candidate matches remain unconfirmed until an explicit human decision.
// - Ambiguous alternatives cannot be silently selected.
// - Protected value states must be established by their dedicated evidence
//   lifecycle, not by this module.
// - Every decision retains subject, actor, rationale and evidence references.
// - Scope, tenant, client and legal-entity boundaries are checked on every
//   append and projection.
// - Caller-provided identity metadata is recorded as an audit reference only.
//   It is not treated as trusted authentication or financial authority.
// - Existing server-side ActionCenter authorization remains authoritative.
// - Reruns can carry decisions forward only when the stable subject identity
//   and material evidence signature remain compatible.

import {
  assertScopeIsolation,
  MATCH_STATE,
  normalizeScope,
  optionalText,
  RECONCILIATION_VALUE_STATE,
  stableRecoveryId,
} from './contracts.js';

export const REVIEW_SUBJECT_TYPE = Object.freeze({
  RECONCILIATION_MATCH:
    'RECONCILIATION_MATCH',
  RECONCILIATION_EXCEPTION:
    'RECONCILIATION_EXCEPTION',
  BALANCE_ROLL_FORWARD:
    'BALANCE_ROLL_FORWARD',
  RECOVERY_OPPORTUNITY:
    'RECOVERY_OPPORTUNITY',
  PAYMENT_SCENARIO:
    'PAYMENT_SCENARIO',
  PERIOD_CLOSE: 'PERIOD_CLOSE',
  SUPPLIER_PROFILE: 'SUPPLIER_PROFILE',
});

export const REVIEW_DECISION_ACTION = Object.freeze({
  CONFIRM_MATCH: 'CONFIRM_MATCH',
  REJECT_MATCH: 'REJECT_MATCH',
  CHOOSE_CANDIDATE: 'CHOOSE_CANDIDATE',
  KEEP_AMBIGUOUS: 'KEEP_AMBIGUOUS',
  ACCEPT_EXCEPTION: 'ACCEPT_EXCEPTION',
  REJECT_EXCEPTION: 'REJECT_EXCEPTION',
  RECLASSIFY_EXCEPTION:
    'RECLASSIFY_EXCEPTION',
  CLASSIFY_TIMING_DIFFERENCE:
    'CLASSIFY_TIMING_DIFFERENCE',
  ACKNOWLEDGE_BALANCE_CONTROL:
    'ACKNOWLEDGE_BALANCE_CONTROL',
  APPROVE_RECOVERY_ACTION:
    'APPROVE_RECOVERY_ACTION',
  REJECT_RECOVERY_ACTION:
    'REJECT_RECOVERY_ACTION',
  REQUEST_EVIDENCE: 'REQUEST_EVIDENCE',
  REQUEST_INTERNAL_REVIEW:
    'REQUEST_INTERNAL_REVIEW',
  DEFER_DECISION: 'DEFER_DECISION',
  RESOLVE_NO_FINANCIAL_IMPACT:
    'RESOLVE_NO_FINANCIAL_IMPACT',
  APPROVE_SCENARIO_FOR_CONSIDERATION:
    'APPROVE_SCENARIO_FOR_CONSIDERATION',
  REJECT_SCENARIO: 'REJECT_SCENARIO',
  SIGN_OFF_PERIOD: 'SIGN_OFF_PERIOD',
  REOPEN_REVIEW: 'REOPEN_REVIEW',
  SUPERSEDE_DECISION: 'SUPERSEDE_DECISION',
});

export const REVIEW_DECISION_OUTCOME = Object.freeze({
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  DEFERRED: 'DEFERRED',
  EVIDENCE_REQUESTED: 'EVIDENCE_REQUESTED',
  INTERNAL_REVIEW_REQUESTED:
    'INTERNAL_REVIEW_REQUESTED',
  NO_FINANCIAL_IMPACT:
    'NO_FINANCIAL_IMPACT',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  REOPENED: 'REOPENED',
  SUPERSEDED: 'SUPERSEDED',
});

export const REVIEW_STATE = Object.freeze({
  UNREVIEWED: 'UNREVIEWED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  EVIDENCE_REQUESTED: 'EVIDENCE_REQUESTED',
  INTERNAL_REVIEW_REQUIRED:
    'INTERNAL_REVIEW_REQUIRED',
  DEFERRED: 'DEFERRED',
  CONFIRMED: 'CONFIRMED',
  REJECTED: 'REJECTED',
  AMBIGUOUS: 'AMBIGUOUS',
  ACTION_APPROVED: 'ACTION_APPROVED',
  NO_FINANCIAL_IMPACT:
    'NO_FINANCIAL_IMPACT',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  SIGNED_OFF: 'SIGNED_OFF',
  REOPENED: 'REOPENED',
});

export const REVIEW_PRIORITY = Object.freeze({
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
  INFORMATIONAL: 'INFORMATIONAL',
});

export const DECISION_CARRY_FORWARD_STATE =
  Object.freeze({
    CARRIED_FORWARD: 'CARRIED_FORWARD',
    MATERIAL_CHANGE_REQUIRES_REVIEW:
      'MATERIAL_CHANGE_REQUIRES_REVIEW',
    SUBJECT_NOT_PRESENT:
      'SUBJECT_NOT_PRESENT',
    NO_PRIOR_DECISION:
      'NO_PRIOR_DECISION',
  });

const SUBJECT_TYPES = new Set(
  Object.values(REVIEW_SUBJECT_TYPE),
);
const ACTIONS = new Set(
  Object.values(REVIEW_DECISION_ACTION),
);
const OUTCOMES = new Set(
  Object.values(REVIEW_DECISION_OUTCOME),
);

const PROTECTED_VALUE_STATES = new Set([
  RECONCILIATION_VALUE_STATE
    .SUPPLIER_ACCEPTED_CREDIT,
  RECONCILIATION_VALUE_STATE
    .VERIFIED_PAYMENT_PREVENTED,
  RECONCILIATION_VALUE_STATE
    .CASH_RECOVERED_BANK_SUPPORTED,
]);

const TERMINAL_REVIEW_STATES = new Set([
  REVIEW_STATE.CONFIRMED,
  REVIEW_STATE.REJECTED,
  REVIEW_STATE.NO_FINANCIAL_IMPACT,
  REVIEW_STATE.ACKNOWLEDGED,
  REVIEW_STATE.SIGNED_OFF,
]);

const ACTION_SUBJECT_TYPES = Object.freeze({
  [REVIEW_DECISION_ACTION.CONFIRM_MATCH]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_MATCH,
    ]),
  [REVIEW_DECISION_ACTION.REJECT_MATCH]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_MATCH,
    ]),
  [REVIEW_DECISION_ACTION.CHOOSE_CANDIDATE]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_MATCH,
    ]),
  [REVIEW_DECISION_ACTION.KEEP_AMBIGUOUS]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_MATCH,
    ]),
  [REVIEW_DECISION_ACTION.ACCEPT_EXCEPTION]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_EXCEPTION,
    ]),
  [REVIEW_DECISION_ACTION.REJECT_EXCEPTION]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_EXCEPTION,
    ]),
  [REVIEW_DECISION_ACTION
    .RECLASSIFY_EXCEPTION]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_EXCEPTION,
    ]),
  [REVIEW_DECISION_ACTION
    .CLASSIFY_TIMING_DIFFERENCE]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_EXCEPTION,
    ]),
  [REVIEW_DECISION_ACTION
    .ACKNOWLEDGE_BALANCE_CONTROL]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .BALANCE_ROLL_FORWARD,
      REVIEW_SUBJECT_TYPE
        .RECONCILIATION_EXCEPTION,
    ]),
  [REVIEW_DECISION_ACTION
    .APPROVE_RECOVERY_ACTION]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECOVERY_OPPORTUNITY,
    ]),
  [REVIEW_DECISION_ACTION
    .REJECT_RECOVERY_ACTION]:
    new Set([
      REVIEW_SUBJECT_TYPE
        .RECOVERY_OPPORTUNITY,
    ]),
  [REVIEW_DECISION_ACTION
    .APPROVE_SCENARIO_FOR_CONSIDERATION]:
    new Set([
      REVIEW_SUBJECT_TYPE.PAYMENT_SCENARIO,
    ]),
  [REVIEW_DECISION_ACTION.REJECT_SCENARIO]:
    new Set([
      REVIEW_SUBJECT_TYPE.PAYMENT_SCENARIO,
    ]),
  [REVIEW_DECISION_ACTION.SIGN_OFF_PERIOD]:
    new Set([
      REVIEW_SUBJECT_TYPE.PERIOD_CLOSE,
    ]),
});

const EXPECTED_OUTCOME_BY_ACTION = Object.freeze({
  [REVIEW_DECISION_ACTION.CONFIRM_MATCH]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION.REJECT_MATCH]:
    REVIEW_DECISION_OUTCOME.REJECTED,
  [REVIEW_DECISION_ACTION.CHOOSE_CANDIDATE]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION.KEEP_AMBIGUOUS]:
    REVIEW_DECISION_OUTCOME.DEFERRED,
  [REVIEW_DECISION_ACTION.ACCEPT_EXCEPTION]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION.REJECT_EXCEPTION]:
    REVIEW_DECISION_OUTCOME.REJECTED,
  [REVIEW_DECISION_ACTION
    .RECLASSIFY_EXCEPTION]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION
    .CLASSIFY_TIMING_DIFFERENCE]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION
    .ACKNOWLEDGE_BALANCE_CONTROL]:
    REVIEW_DECISION_OUTCOME.ACKNOWLEDGED,
  [REVIEW_DECISION_ACTION
    .APPROVE_RECOVERY_ACTION]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION
    .REJECT_RECOVERY_ACTION]:
    REVIEW_DECISION_OUTCOME.REJECTED,
  [REVIEW_DECISION_ACTION.REQUEST_EVIDENCE]:
    REVIEW_DECISION_OUTCOME
      .EVIDENCE_REQUESTED,
  [REVIEW_DECISION_ACTION
    .REQUEST_INTERNAL_REVIEW]:
    REVIEW_DECISION_OUTCOME
      .INTERNAL_REVIEW_REQUESTED,
  [REVIEW_DECISION_ACTION.DEFER_DECISION]:
    REVIEW_DECISION_OUTCOME.DEFERRED,
  [REVIEW_DECISION_ACTION
    .RESOLVE_NO_FINANCIAL_IMPACT]:
    REVIEW_DECISION_OUTCOME
      .NO_FINANCIAL_IMPACT,
  [REVIEW_DECISION_ACTION
    .APPROVE_SCENARIO_FOR_CONSIDERATION]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION.REJECT_SCENARIO]:
    REVIEW_DECISION_OUTCOME.REJECTED,
  [REVIEW_DECISION_ACTION.SIGN_OFF_PERIOD]:
    REVIEW_DECISION_OUTCOME.ACCEPTED,
  [REVIEW_DECISION_ACTION.REOPEN_REVIEW]:
    REVIEW_DECISION_OUTCOME.REOPENED,
  [REVIEW_DECISION_ACTION
    .SUPERSEDE_DECISION]:
    REVIEW_DECISION_OUTCOME.SUPERSEDED,
});

const SEVERITY_PRIORITY = Object.freeze({
  CRITICAL: 500,
  HIGH: 400,
  MEDIUM: 300,
  LOW: 200,
  INFORMATIONAL: 100,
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

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function sortedUnique(values) {
  return unique(values).sort();
}

function requiredText(value, code) {
  const normalized = optionalText(value);

  if (!normalized) {
    fail(code);
  }

  return normalized;
}

function normalizeIsoInstant(value, code) {
  const text = requiredText(value, code);
  const timestamp = Date.parse(text);

  if (!Number.isFinite(timestamp)) {
    fail(code, text);
  }

  return new Date(timestamp).toISOString();
}

function normalizeOptionalIsoInstant(value, code) {
  if (value === null || value === undefined) {
    return null;
  }

  return normalizeIsoInstant(value, code);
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

function normalizeSubject(subject) {
  if (!subject || typeof subject !== 'object') {
    fail('ERR_REVIEW_SUBJECT_REQUIRED');
  }

  const subjectType = requiredText(
    subject.subjectType,
    'ERR_REVIEW_SUBJECT_TYPE_REQUIRED',
  );

  if (!SUBJECT_TYPES.has(subjectType)) {
    fail(
      'ERR_REVIEW_SUBJECT_TYPE_INVALID',
      subjectType,
    );
  }

  const subjectId = requiredText(
    subject.subjectId,
    'ERR_REVIEW_SUBJECT_ID_REQUIRED',
  );

  return Object.freeze({
    subjectType,
    subjectId,
    reconciliationId:
      optionalText(subject.reconciliationId),
    recoveryAnalysisId:
      optionalText(subject.recoveryAnalysisId),
    scenarioAnalysisId:
      optionalText(subject.scenarioAnalysisId),
    periodId: optionalText(subject.periodId),
    supplierKey:
      optionalText(subject.supplierKey),
  });
}

function subjectKey(subject) {
  return [
    subject.subjectType,
    subject.subjectId,
  ].join('::');
}

function normalizeActor(actor) {
  if (!actor || typeof actor !== 'object') {
    fail('ERR_REVIEW_ACTOR_REQUIRED');
  }

  const principalId = requiredText(
    actor.principalId || actor.actorId,
    'ERR_REVIEW_ACTOR_PRINCIPAL_ID_REQUIRED',
  );

  return Object.freeze({
    principalId,
    displayName:
      optionalText(actor.displayName),
    role: optionalText(actor.role),
    authenticationContextId:
      optionalText(
        actor.authenticationContextId,
      ),
    authorizationDecisionId:
      optionalText(
        actor.authorizationDecisionId,
      ),
    actionCenterAssignmentId:
      optionalText(
        actor.actionCenterAssignmentId,
      ),
    tenantMembershipId:
      optionalText(actor.tenantMembershipId),
    identityTrust:
      'RECORDED_REFERENCE_NOT_AUTHORITY_PROOF',
  });
}

function normalizeEvidenceReference(reference) {
  if (
    !reference ||
    typeof reference !== 'object'
  ) {
    fail(
      'ERR_REVIEW_EVIDENCE_REFERENCE_INVALID',
    );
  }

  const sourceId = optionalText(
    reference.sourceId,
  );
  const sourceSha256 = optionalText(
    reference.sourceSha256,
  );
  const lineId = optionalText(
    reference.lineId,
  );
  const sourceRecordId = optionalText(
    reference.sourceRecordId,
  );
  const evidenceId = optionalText(
    reference.evidenceId,
  );
  const matchId = optionalText(
    reference.matchId,
  );
  const exceptionId = optionalText(
    reference.exceptionId,
  );
  const opportunityId = optionalText(
    reference.opportunityId,
  );

  if (
    !sourceId &&
    !lineId &&
    !sourceRecordId &&
    !evidenceId &&
    !matchId &&
    !exceptionId &&
    !opportunityId
  ) {
    fail(
      'ERR_REVIEW_EVIDENCE_REFERENCE_ID_REQUIRED',
    );
  }

  return Object.freeze({
    evidenceId,
    sourceId,
    sourceSha256,
    filename: optionalText(
      reference.filename,
    ),
    rowNumber:
      reference.rowNumber ?? null,
    fieldReferences: Object.freeze(
      sortedUnique(
        reference.fieldReferences || [],
      ),
    ),
    lineId,
    sourceRecordId,
    matchId,
    exceptionId,
    opportunityId,
    authenticityVerified:
      reference.authenticityVerified === true,
    integrityHashPresent:
      reference.integrityHashPresent === true ||
      Boolean(sourceSha256),
    limitation:
      optionalText(reference.limitation),
  });
}

function evidenceReferenceKey(reference) {
  return [
    reference.evidenceId || '',
    reference.sourceId || '',
    reference.sourceSha256 || '',
    reference.rowNumber ?? '',
    reference.lineId || '',
    reference.sourceRecordId || '',
    reference.matchId || '',
    reference.exceptionId || '',
    reference.opportunityId || '',
  ].join('::');
}

function normalizeEvidenceReferences(
  references = [],
) {
  const seen = new Set();
  const result = [];

  for (const rawReference of safeArray(
    references,
  )) {
    const reference =
      normalizeEvidenceReference(rawReference);
    const key = evidenceReferenceKey(reference);

    if (seen.has(key)) continue;

    seen.add(key);
    result.push(reference);
  }

  return Object.freeze(result);
}

function normalizeDecisionData(data = {}) {
  if (!data || typeof data !== 'object') {
    fail('ERR_REVIEW_DECISION_DATA_INVALID');
  }

  const requestedValueState = optionalText(
    data.requestedValueState,
  );

  if (
    requestedValueState &&
    PROTECTED_VALUE_STATES.has(
      requestedValueState,
    )
  ) {
    fail(
      'ERR_REVIEW_DECISION_CANNOT_SET_PROTECTED_VALUE_STATE',
      requestedValueState,
    );
  }

  return deepFreeze({
    selectedLeftLineIds: sortedUnique(
      data.selectedLeftLineIds || [],
    ),
    selectedRightLineIds: sortedUnique(
      data.selectedRightLineIds || [],
    ),
    rejectedAlternativeLineIds:
      sortedUnique(
        data.rejectedAlternativeLineIds || [],
      ),
    reclassifiedExceptionClass:
      optionalText(
        data.reclassifiedExceptionClass,
      ),
    requestedValueState,
    proposedAction:
      optionalText(data.proposedAction),
    classification:
      optionalText(data.classification),
    dueForReviewAt:
      normalizeOptionalIsoInstant(
        data.dueForReviewAt,
        'ERR_REVIEW_DUE_DATE_INVALID',
      ),
    assignedReviewerPrincipalId:
      optionalText(
        data.assignedReviewerPrincipalId,
      ),
    externalReference:
      optionalText(data.externalReference),
    communicationDraftId:
      optionalText(data.communicationDraftId),
    caseId: optionalText(data.caseId),
    notes: optionalText(data.notes),
    custom: deepFreeze({
      ...(data.custom || {}),
    }),
  });
}

function materialSubjectSignature(
  subjectRecord,
) {
  if (!subjectRecord) return null;

  if (subjectRecord.matchId) {
    return stableRecoveryId(
      'REVIEW_MATERIAL',
      {
        recordType: 'MATCH',
        matchId: subjectRecord.matchId,
        layer: subjectRecord.layer,
        state: subjectRecord.state,
        method: subjectRecord.method,
        currency: subjectRecord.currency,
        matchedAmountMinor:
          subjectRecord.matchedAmount
            ?.amountMinor || null,
        leftLineIds: sortedUnique(
          subjectRecord.leftLineIds || [],
        ),
        rightLineIds: sortedUnique(
          subjectRecord.rightLineIds || [],
        ),
        evidence: safeArray(
          subjectRecord.evidence,
        ).map(evidenceReferenceKey),
      },
    );
  }

  if (subjectRecord.exceptionId) {
    return stableRecoveryId(
      'REVIEW_MATERIAL',
      {
        recordType: 'EXCEPTION',
        exceptionId:
          subjectRecord.exceptionId,
        exceptionClass:
          subjectRecord.exceptionClass,
        currency: subjectRecord.currency,
        amountMinor:
          subjectRecord.amount?.amountMinor ||
          null,
        signedDifferenceMinor:
          subjectRecord.signedDifference
            ?.amountMinor || null,
        relatedLineIds: sortedUnique(
          subjectRecord.relatedLineIds || [],
        ),
        alternativeLineIds: sortedUnique(
          subjectRecord
            .alternativeLineIds || [],
        ),
        evidence: safeArray(
          subjectRecord.evidence,
        ).map(evidenceReferenceKey),
      },
    );
  }

  if (subjectRecord.opportunityId) {
    return stableRecoveryId(
      'REVIEW_MATERIAL',
      {
        recordType: 'OPPORTUNITY',
        opportunityId:
          subjectRecord.opportunityId,
        type: subjectRecord.type,
        currency: subjectRecord.currency,
        amountMinor:
          subjectRecord.amount?.amountMinor ||
          null,
        valueState:
          subjectRecord.valueState,
        economicKey:
          subjectRecord.economicKey,
        includedInTotals:
          subjectRecord.includedInTotals,
        relatedLineIds: sortedUnique(
          subjectRecord.relatedLineIds || [],
        ),
        evidence: safeArray(
          subjectRecord.evidence,
        ).map(evidenceReferenceKey),
      },
    );
  }

  if (subjectRecord.rollForwardId) {
    return stableRecoveryId(
      'REVIEW_MATERIAL',
      {
        recordType: 'ROLL_FORWARD',
        rollForwardId:
          subjectRecord.rollForwardId,
        currency: subjectRecord.currency,
        openingBalanceMinor:
          subjectRecord.openingBalance
            ?.amountMinor || null,
        closingBalanceMinor:
          subjectRecord.closingBalance
            ?.amountMinor || null,
        calculatedClosingBalanceMinor:
          subjectRecord.calculatedClosingBalance
            ?.amountMinor || null,
        verificationComplete:
          subjectRecord.verificationComplete,
        relatedLineIds: sortedUnique(
          subjectRecord.relatedLineIds || [],
        ),
      },
    );
  }

  if (subjectRecord.scenarioId) {
    return stableRecoveryId(
      'REVIEW_MATERIAL',
      {
        recordType: 'SCENARIO',
        scenarioId: subjectRecord.scenarioId,
        currency: subjectRecord.currency,
        scenarioType:
          subjectRecord.scenarioType,
        assumptions:
          subjectRecord.assumptions || {},
        cashEffects:
          subjectRecord.cashEffects || [],
      },
    );
  }

  return stableRecoveryId(
    'REVIEW_MATERIAL',
    {
      recordType: 'GENERIC',
      subjectRecord,
    },
  );
}

function expectedOutcome(action) {
  const outcome =
    EXPECTED_OUTCOME_BY_ACTION[action];

  if (!outcome) {
    fail(
      'ERR_REVIEW_ACTION_OUTCOME_NOT_DEFINED',
      action,
    );
  }

  return outcome;
}

function validateActionForSubject(
  action,
  subjectType,
) {
  const allowedSubjectTypes =
    ACTION_SUBJECT_TYPES[action];

  if (
    allowedSubjectTypes &&
    !allowedSubjectTypes.has(subjectType)
  ) {
    fail(
      'ERR_REVIEW_ACTION_NOT_ALLOWED_FOR_SUBJECT',
      `${action}:${subjectType}`,
    );
  }
}

function validateMatchDecision({
  action,
  subjectRecord,
  decisionData,
}) {
  if (
    action !==
      REVIEW_DECISION_ACTION.CONFIRM_MATCH &&
    action !==
      REVIEW_DECISION_ACTION.REJECT_MATCH &&
    action !==
      REVIEW_DECISION_ACTION.CHOOSE_CANDIDATE &&
    action !==
      REVIEW_DECISION_ACTION.KEEP_AMBIGUOUS
  ) {
    return;
  }

  if (!subjectRecord?.matchId) {
    fail(
      'ERR_REVIEW_MATCH_RECORD_REQUIRED',
    );
  }

  if (
    action ===
    REVIEW_DECISION_ACTION.CONFIRM_MATCH
  ) {
    if (
      subjectRecord.state !==
        MATCH_STATE.CANDIDATE &&
      subjectRecord.state !==
        MATCH_STATE.AMBIGUOUS &&
      subjectRecord.state !==
        MATCH_STATE.PARTIALLY_MATCHED &&
      subjectRecord.state !==
        MATCH_STATE.MATCHED
    ) {
      fail(
        'ERR_REVIEW_MATCH_STATE_NOT_CONFIRMABLE',
        subjectRecord.state,
      );
    }

    if (
      subjectRecord.state ===
        MATCH_STATE.AMBIGUOUS &&
      (subjectRecord.rightLineIds || [])
        .length > 1
    ) {
      fail(
        'ERR_AMBIGUOUS_MATCH_REQUIRES_CANDIDATE_SELECTION',
      );
    }
  }

  if (
    action ===
    REVIEW_DECISION_ACTION.CHOOSE_CANDIDATE
  ) {
    if (
      subjectRecord.state !==
        MATCH_STATE.AMBIGUOUS &&
      subjectRecord.state !==
        MATCH_STATE.CANDIDATE
    ) {
      fail(
        'ERR_REVIEW_MATCH_NOT_CANDIDATE_OR_AMBIGUOUS',
      );
    }

    const availableLeft = new Set(
      subjectRecord.leftLineIds || [],
    );
    const availableRight = new Set(
      subjectRecord.rightLineIds || [],
    );
    const selectedLeft =
      decisionData.selectedLeftLineIds;
    const selectedRight =
      decisionData.selectedRightLineIds;

    if (
      selectedLeft.length === 0 ||
      selectedRight.length === 0
    ) {
      fail(
        'ERR_REVIEW_CANDIDATE_SELECTION_REQUIRED',
      );
    }

    if (
      selectedLeft.some(
        (lineId) =>
          !availableLeft.has(lineId),
      ) ||
      selectedRight.some(
        (lineId) =>
          !availableRight.has(lineId),
      )
    ) {
      fail(
        'ERR_REVIEW_SELECTED_LINE_NOT_IN_CANDIDATE_SET',
      );
    }

    if (
      selectedLeft.length ===
        availableLeft.size &&
      selectedRight.length ===
        availableRight.size &&
      subjectRecord.state ===
        MATCH_STATE.AMBIGUOUS &&
      availableRight.size > 1
    ) {
      fail(
        'ERR_REVIEW_AMBIGUOUS_SELECTION_MUST_NARROW_ALTERNATIVES',
      );
    }
  }
}

function validateExceptionDecision({
  action,
  subjectRecord,
  decisionData,
}) {
  if (
    action !==
      REVIEW_DECISION_ACTION
        .RECLASSIFY_EXCEPTION &&
    action !==
      REVIEW_DECISION_ACTION
        .CLASSIFY_TIMING_DIFFERENCE
  ) {
    return;
  }

  if (!subjectRecord?.exceptionId) {
    fail(
      'ERR_REVIEW_EXCEPTION_RECORD_REQUIRED',
    );
  }

  if (
    action ===
      REVIEW_DECISION_ACTION
        .RECLASSIFY_EXCEPTION &&
    !decisionData.reclassifiedExceptionClass
  ) {
    fail(
      'ERR_REVIEW_RECLASSIFIED_EXCEPTION_CLASS_REQUIRED',
    );
  }

  if (
    action ===
      REVIEW_DECISION_ACTION
        .CLASSIFY_TIMING_DIFFERENCE &&
    subjectRecord.valueState ===
      RECONCILIATION_VALUE_STATE
        .CASH_RECOVERED_BANK_SUPPORTED
  ) {
    fail(
      'ERR_REVIEW_CANNOT_RECLASSIFY_RECOVERED_CASH_AS_TIMING',
    );
  }
}

function validateRecoveryDecision({
  action,
  subjectRecord,
}) {
  if (
    action !==
      REVIEW_DECISION_ACTION
        .APPROVE_RECOVERY_ACTION &&
    action !==
      REVIEW_DECISION_ACTION
        .REJECT_RECOVERY_ACTION
  ) {
    return;
  }

  if (!subjectRecord?.opportunityId) {
    fail(
      'ERR_REVIEW_RECOVERY_OPPORTUNITY_REQUIRED',
    );
  }

  if (
    action ===
      REVIEW_DECISION_ACTION
        .APPROVE_RECOVERY_ACTION &&
    subjectRecord.valueState ===
      RECONCILIATION_VALUE_STATE
        .UNQUANTIFIED_EXCEPTION
  ) {
    fail(
      'ERR_UNQUANTIFIED_ITEM_CANNOT_APPROVE_RECOVERY_ACTION',
    );
  }

  if (
    action ===
      REVIEW_DECISION_ACTION
        .APPROVE_RECOVERY_ACTION &&
    subjectRecord.supersededByOpportunityId
  ) {
    fail(
      'ERR_SUPERSEDED_RECOVERY_OPPORTUNITY_CANNOT_BE_APPROVED',
      subjectRecord.supersededByOpportunityId,
    );
  }
}

function validatePeriodSignOff({
  action,
  subjectRecord,
  decisionData,
}) {
  if (
    action !==
    REVIEW_DECISION_ACTION.SIGN_OFF_PERIOD
  ) {
    return;
  }

  if (!subjectRecord) {
    fail(
      'ERR_PERIOD_CLOSE_RECORD_REQUIRED',
    );
  }

  const blockingItems = safeArray(
    subjectRecord.blockingItems,
  );

  if (blockingItems.length > 0) {
    fail(
      'ERR_PERIOD_SIGN_OFF_HAS_BLOCKING_ITEMS',
      String(blockingItems.length),
    );
  }

  if (
    subjectRecord.coverageComplete !== true &&
    decisionData.classification !==
      'LIMITED_COVERAGE_ACCEPTED'
  ) {
    fail(
      'ERR_PERIOD_SIGN_OFF_INCOMPLETE_COVERAGE_NOT_ACKNOWLEDGED',
    );
  }
}

function validateSubjectRecordScope(
  scope,
  subjectRecord,
) {
  if (!subjectRecord?.scope) return;

  assertScopeIsolation(
    scope,
    subjectRecord.scope,
    'review subject record',
  );
}

function validateDecisionAgainstSubject({
  scope,
  subject,
  action,
  subjectRecord,
  decisionData,
}) {
  validateSubjectRecordScope(
    scope,
    subjectRecord,
  );

  validateActionForSubject(
    action,
    subject.subjectType,
  );

  if (subjectRecord) {
    const recordId =
      subjectRecord.matchId ||
      subjectRecord.exceptionId ||
      subjectRecord.rollForwardId ||
      subjectRecord.opportunityId ||
      subjectRecord.scenarioId ||
      subjectRecord.periodId ||
      subjectRecord.supplierProfileId ||
      null;

    if (
      recordId &&
      recordId !== subject.subjectId
    ) {
      fail(
        'ERR_REVIEW_SUBJECT_RECORD_ID_MISMATCH',
        `${subject.subjectId}:${recordId}`,
      );
    }
  }

  validateMatchDecision({
    action,
    subjectRecord,
    decisionData,
  });
  validateExceptionDecision({
    action,
    subjectRecord,
    decisionData,
  });
  validateRecoveryDecision({
    action,
    subjectRecord,
  });
  validatePeriodSignOff({
    action,
    subjectRecord,
    decisionData,
  });
}

function decisionStateForEvent(event) {
  switch (event.action) {
    case REVIEW_DECISION_ACTION.CONFIRM_MATCH:
    case REVIEW_DECISION_ACTION
      .CHOOSE_CANDIDATE:
    case REVIEW_DECISION_ACTION
      .ACCEPT_EXCEPTION:
      return REVIEW_STATE.CONFIRMED;

    case REVIEW_DECISION_ACTION.REJECT_MATCH:
    case REVIEW_DECISION_ACTION
      .REJECT_EXCEPTION:
    case REVIEW_DECISION_ACTION
      .REJECT_RECOVERY_ACTION:
    case REVIEW_DECISION_ACTION.REJECT_SCENARIO:
      return REVIEW_STATE.REJECTED;

    case REVIEW_DECISION_ACTION
      .KEEP_AMBIGUOUS:
      return REVIEW_STATE.AMBIGUOUS;

    case REVIEW_DECISION_ACTION
      .RECLASSIFY_EXCEPTION:
    case REVIEW_DECISION_ACTION
      .CLASSIFY_TIMING_DIFFERENCE:
      return REVIEW_STATE.CONFIRMED;

    case REVIEW_DECISION_ACTION
      .ACKNOWLEDGE_BALANCE_CONTROL:
      return REVIEW_STATE.ACKNOWLEDGED;

    case REVIEW_DECISION_ACTION
      .APPROVE_RECOVERY_ACTION:
    case REVIEW_DECISION_ACTION
      .APPROVE_SCENARIO_FOR_CONSIDERATION:
      return REVIEW_STATE.ACTION_APPROVED;

    case REVIEW_DECISION_ACTION.REQUEST_EVIDENCE:
      return REVIEW_STATE.EVIDENCE_REQUESTED;

    case REVIEW_DECISION_ACTION
      .REQUEST_INTERNAL_REVIEW:
      return REVIEW_STATE
        .INTERNAL_REVIEW_REQUIRED;

    case REVIEW_DECISION_ACTION.DEFER_DECISION:
      return REVIEW_STATE.DEFERRED;

    case REVIEW_DECISION_ACTION
      .RESOLVE_NO_FINANCIAL_IMPACT:
      return REVIEW_STATE.NO_FINANCIAL_IMPACT;

    case REVIEW_DECISION_ACTION.SIGN_OFF_PERIOD:
      return REVIEW_STATE.SIGNED_OFF;

    case REVIEW_DECISION_ACTION.REOPEN_REVIEW:
      return REVIEW_STATE.REOPENED;

    case REVIEW_DECISION_ACTION
      .SUPERSEDE_DECISION:
      return REVIEW_STATE.UNDER_REVIEW;

    default:
      return REVIEW_STATE.UNDER_REVIEW;
  }
}

function validateHistory(scope, history) {
  if (!Array.isArray(history)) {
    fail(
      'ERR_REVIEW_DECISION_HISTORY_ARRAY_REQUIRED',
    );
  }

  const decisionIds = new Set();
  const eventSequences = new Set();

  for (const event of history) {
    if (!event?.decisionId) {
      fail(
        'ERR_REVIEW_HISTORY_DECISION_ID_REQUIRED',
      );
    }

    if (decisionIds.has(event.decisionId)) {
      fail(
        'ERR_REVIEW_HISTORY_DUPLICATE_DECISION_ID',
        event.decisionId,
      );
    }

    decisionIds.add(event.decisionId);
    assertScopeIsolation(
      scope,
      event.scope,
      `review decision ${event.decisionId}`,
    );

    if (
      !Number.isSafeInteger(event.eventSequence) ||
      event.eventSequence < 1
    ) {
      fail(
        'ERR_REVIEW_EVENT_SEQUENCE_INVALID',
        event.decisionId,
      );
    }

    if (
      eventSequences.has(event.eventSequence)
    ) {
      fail(
        'ERR_REVIEW_EVENT_SEQUENCE_DUPLICATE',
        String(event.eventSequence),
      );
    }

    eventSequences.add(event.eventSequence);
  }

  const sorted = [...history].sort(
    (left, right) =>
      left.eventSequence -
      right.eventSequence,
  );

  for (
    let index = 0;
    index < sorted.length;
    index += 1
  ) {
    if (
      sorted[index].eventSequence !==
      index + 1
    ) {
      fail(
        'ERR_REVIEW_EVENT_SEQUENCE_GAP',
        String(sorted[index].eventSequence),
      );
    }
  }

  return sorted;
}

function decisionsForSubject(
  history,
  subject,
) {
  const key = subjectKey(subject);

  return history.filter(
    (event) =>
      subjectKey(event.subject) === key,
  );
}

function latestDecisionForSubject(
  history,
  subject,
) {
  const decisions = decisionsForSubject(
    history,
    subject,
  );

  return decisions.length > 0
    ? decisions[decisions.length - 1]
    : null;
}

function validateSupersession({
  history,
  subject,
  action,
  supersedesDecisionId,
}) {
  if (!supersedesDecisionId) {
    if (
      action ===
      REVIEW_DECISION_ACTION
        .SUPERSEDE_DECISION
    ) {
      fail(
        'ERR_REVIEW_SUPERSEDED_DECISION_ID_REQUIRED',
      );
    }

    return;
  }

  const superseded = history.find(
    (event) =>
      event.decisionId ===
      supersedesDecisionId,
  );

  if (!superseded) {
    fail(
      'ERR_REVIEW_SUPERSEDED_DECISION_NOT_FOUND',
      supersedesDecisionId,
    );
  }

  if (
    subjectKey(superseded.subject) !==
    subjectKey(subject)
  ) {
    fail(
      'ERR_REVIEW_CROSS_SUBJECT_SUPERSESSION_FORBIDDEN',
    );
  }

  const alreadySuperseded = history.some(
    (event) =>
      event.supersedesDecisionId ===
      supersedesDecisionId,
  );

  if (alreadySuperseded) {
    fail(
      'ERR_REVIEW_DECISION_ALREADY_SUPERSEDED',
      supersedesDecisionId,
    );
  }
}

function validateTerminalTransition({
  currentProjection,
  action,
  supersedesDecisionId,
}) {
  if (
    !currentProjection ||
    !TERMINAL_REVIEW_STATES.has(
      currentProjection.state,
    )
  ) {
    return;
  }

  if (
    action ===
      REVIEW_DECISION_ACTION.REOPEN_REVIEW ||
    action ===
      REVIEW_DECISION_ACTION
        .SUPERSEDE_DECISION
  ) {
    return;
  }

  if (!supersedesDecisionId) {
    fail(
      'ERR_REVIEW_TERMINAL_DECISION_REQUIRES_REOPEN_OR_SUPERSESSION',
      currentProjection.state,
    );
  }
}

function normalizeAction(action) {
  const normalized = requiredText(
    action,
    'ERR_REVIEW_ACTION_REQUIRED',
  );

  if (!ACTIONS.has(normalized)) {
    fail(
      'ERR_REVIEW_ACTION_INVALID',
      normalized,
    );
  }

  return normalized;
}

function normalizeOutcome(action, outcome) {
  const expected = expectedOutcome(action);
  const normalized = outcome
    ? requiredText(
        outcome,
        'ERR_REVIEW_OUTCOME_REQUIRED',
      )
    : expected;

  if (!OUTCOMES.has(normalized)) {
    fail(
      'ERR_REVIEW_OUTCOME_INVALID',
      normalized,
    );
  }

  if (normalized !== expected) {
    fail(
      'ERR_REVIEW_OUTCOME_INCONSISTENT_WITH_ACTION',
      `${action}:${normalized}:${expected}`,
    );
  }

  return normalized;
}

function createDecisionEvent({
  scope,
  subject,
  action,
  outcome,
  rationale,
  actor,
  evidenceReferences,
  decisionData,
  occurredAt,
  eventSequence,
  subjectRevision,
  previousDecisionId,
  supersedesDecisionId,
  subjectMaterialSignature,
  metadata,
}) {
  const decisionId = stableRecoveryId(
    'RDECISION',
    {
      scope,
      subject,
      action,
      outcome,
      occurredAt,
      eventSequence,
      subjectRevision,
      actorPrincipalId:
        actor.principalId,
      previousDecisionId,
      supersedesDecisionId,
      subjectMaterialSignature,
      decisionData,
    },
  );

  return deepFreeze({
    decisionId,
    eventType:
      'FINANCIAL_RECOVERY_REVIEW_DECISION',
    schemaVersion: '1.0.0',
    scope,
    subject,
    action,
    outcome,
    reviewState: decisionStateForEvent({
      action,
      outcome,
    }),
    rationale,
    actor,
    evidenceReferences,
    evidenceCoverage: {
      referenceCount:
        evidenceReferences.length,
      integrityHashCount:
        evidenceReferences.filter(
          (reference) =>
            reference.integrityHashPresent,
        ).length,
      authenticatedSourceCount:
        evidenceReferences.filter(
          (reference) =>
            reference.authenticityVerified,
        ).length,
      warning:
        'Evidence references and hashes do not independently prove source authenticity.',
    },
    decisionData,
    occurredAt,
    eventSequence,
    subjectRevision,
    previousDecisionId,
    supersedesDecisionId,
    subjectMaterialSignature,
    metadata: deepFreeze({
      ...(metadata || {}),
    }),
    authorityEffect:
      'HUMAN_REVIEW_DECISION_ONLY',
    financialTruthLimitations: Object.freeze([
      'This decision does not prove supplier acceptance.',
      'This decision does not prove bank settlement or recovered cash.',
      'This decision does not prove that a payment was prevented.',
      'This decision does not mutate an ERP, bank or supplier system.',
      'Actor identity fields are audit references; existing server-side authorization remains authoritative.',
    ]),
  });
}

export function appendReviewDecision({
  scope,
  history = [],
  subject,
  subjectRecord = null,
  action,
  outcome = null,
  rationale,
  actor,
  evidenceReferences = [],
  decisionData = {},
  occurredAt,
  expectedSubjectRevision = null,
  supersedesDecisionId = null,
  metadata = {},
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const normalizedSubject =
    normalizeSubject(subject);
  const normalizedAction =
    normalizeAction(action);
  const normalizedOutcome =
    normalizeOutcome(
      normalizedAction,
      outcome,
    );
  const normalizedActor =
    normalizeActor(actor);
  const normalizedRationale =
    requiredText(
      rationale,
      'ERR_REVIEW_RATIONALE_REQUIRED',
    );
  const normalizedOccurredAt =
    normalizeIsoInstant(
      occurredAt,
      'ERR_REVIEW_OCCURRED_AT_REQUIRED_OR_INVALID',
    );
  const normalizedEvidence =
    normalizeEvidenceReferences(
      evidenceReferences,
    );
  const normalizedDecisionData =
    normalizeDecisionData(decisionData);
  const normalizedSupersedesId =
    optionalText(supersedesDecisionId);

  const subjectHistory =
    decisionsForSubject(
      normalizedHistory,
      normalizedSubject,
    );
  const currentRevision =
    subjectHistory.length;
  const nextRevision = currentRevision + 1;

  if (
    expectedSubjectRevision !== null &&
    expectedSubjectRevision !==
      currentRevision
  ) {
    fail(
      'ERR_REVIEW_CONCURRENT_MODIFICATION',
      `expected ${expectedSubjectRevision}, actual ${currentRevision}`,
    );
  }

  const currentProjection =
    projectSubjectReviewState({
      scope: normalizedScope,
      history: normalizedHistory,
      subject: normalizedSubject,
    });

  validateSupersession({
    history: normalizedHistory,
    subject: normalizedSubject,
    action: normalizedAction,
    supersedesDecisionId:
      normalizedSupersedesId,
  });

  validateTerminalTransition({
    currentProjection,
    action: normalizedAction,
    supersedesDecisionId:
      normalizedSupersedesId,
  });

  validateDecisionAgainstSubject({
    scope: normalizedScope,
    subject: normalizedSubject,
    action: normalizedAction,
    subjectRecord,
    decisionData: normalizedDecisionData,
  });

  const previousDecision =
    latestDecisionForSubject(
      normalizedHistory,
      normalizedSubject,
    );
  const subjectMaterialSignature =
    materialSubjectSignature(subjectRecord);

  const event = createDecisionEvent({
    scope: normalizedScope,
    subject: normalizedSubject,
    action: normalizedAction,
    outcome: normalizedOutcome,
    rationale: normalizedRationale,
    actor: normalizedActor,
    evidenceReferences:
      normalizedEvidence,
    decisionData:
      normalizedDecisionData,
    occurredAt:
      normalizedOccurredAt,
    eventSequence:
      normalizedHistory.length + 1,
    subjectRevision: nextRevision,
    previousDecisionId:
      previousDecision?.decisionId || null,
    supersedesDecisionId:
      normalizedSupersedesId,
    subjectMaterialSignature,
    metadata,
  });

  return Object.freeze({
    event,
    history: Object.freeze([
      ...normalizedHistory,
      event,
    ]),
    projection:
      projectSubjectReviewState({
        scope: normalizedScope,
        history: [
          ...normalizedHistory,
          event,
        ],
        subject: normalizedSubject,
      }),
  });
}

function effectiveSubjectEvents(
  subjectEvents,
) {
  const supersededIds = new Set(
    subjectEvents
      .map(
        (event) =>
          event.supersedesDecisionId,
      )
      .filter(Boolean),
  );

  return subjectEvents.filter(
    (event) =>
      !supersededIds.has(event.decisionId),
  );
}

function selectedCandidateProjection(event) {
  if (
    event.action !==
    REVIEW_DECISION_ACTION.CHOOSE_CANDIDATE
  ) {
    return null;
  }

  return Object.freeze({
    selectedLeftLineIds:
      event.decisionData.selectedLeftLineIds,
    selectedRightLineIds:
      event.decisionData.selectedRightLineIds,
    rejectedAlternativeLineIds:
      event.decisionData
        .rejectedAlternativeLineIds,
  });
}

export function projectSubjectReviewState({
  scope,
  history = [],
  subject,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const normalizedSubject =
    normalizeSubject(subject);
  const subjectEvents =
    decisionsForSubject(
      normalizedHistory,
      normalizedSubject,
    );

  if (subjectEvents.length === 0) {
    return Object.freeze({
      scope: normalizedScope,
      subject: normalizedSubject,
      state: REVIEW_STATE.UNREVIEWED,
      subjectRevision: 0,
      latestDecisionId: null,
      latestDecisionAt: null,
      selectedCandidate: null,
      reclassifiedExceptionClass: null,
      requestedValueState: null,
      dueForReviewAt: null,
      assignedReviewerPrincipalId: null,
      decisionIds: Object.freeze([]),
      effectiveDecisionIds: Object.freeze([]),
      reopened: false,
    });
  }

  const effectiveEvents =
    effectiveSubjectEvents(subjectEvents);
  const latest =
    effectiveEvents[
      effectiveEvents.length - 1
    ] ||
    subjectEvents[subjectEvents.length - 1];

  const latestCandidateSelection =
    [...effectiveEvents]
      .reverse()
      .map(selectedCandidateProjection)
      .find(Boolean) || null;
  const latestReclassification =
    [...effectiveEvents]
      .reverse()
      .find(
        (event) =>
          event.decisionData
            .reclassifiedExceptionClass,
      );
  const latestRequestedValueState =
    [...effectiveEvents]
      .reverse()
      .find(
        (event) =>
          event.decisionData
            .requestedValueState,
      );
  const latestAssignment =
    [...effectiveEvents]
      .reverse()
      .find(
        (event) =>
          event.decisionData
            .assignedReviewerPrincipalId,
      );
  const latestDueDate =
    [...effectiveEvents]
      .reverse()
      .find(
        (event) =>
          event.decisionData.dueForReviewAt,
      );

  return Object.freeze({
    scope: normalizedScope,
    subject: normalizedSubject,
    state: decisionStateForEvent(latest),
    subjectRevision:
      subjectEvents.length,
    latestDecisionId:
      latest.decisionId,
    latestDecisionAt:
      latest.occurredAt,
    latestAction: latest.action,
    latestOutcome: latest.outcome,
    selectedCandidate:
      latestCandidateSelection,
    reclassifiedExceptionClass:
      latestReclassification
        ?.decisionData
        .reclassifiedExceptionClass ||
      null,
    requestedValueState:
      latestRequestedValueState
        ?.decisionData.requestedValueState ||
      null,
    dueForReviewAt:
      latestDueDate?.decisionData
        .dueForReviewAt || null,
    assignedReviewerPrincipalId:
      latestAssignment?.decisionData
        .assignedReviewerPrincipalId ||
      null,
    decisionIds: Object.freeze(
      subjectEvents.map(
        (event) => event.decisionId,
      ),
    ),
    effectiveDecisionIds: Object.freeze(
      effectiveEvents.map(
        (event) => event.decisionId,
      ),
    ),
    supersededDecisionIds: Object.freeze(
      subjectEvents
        .map(
          (event) =>
            event.supersedesDecisionId,
        )
        .filter(Boolean),
    ),
    reopened:
      latest.action ===
      REVIEW_DECISION_ACTION.REOPEN_REVIEW,
    financialTruthEffect:
      'REVIEW_STATE_ONLY',
  });
}

export function projectAllReviewStates({
  scope,
  history = [],
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const subjects = new Map();

  for (const event of normalizedHistory) {
    subjects.set(
      subjectKey(event.subject),
      event.subject,
    );
  }

  return Object.freeze(
    [...subjects.values()]
      .map((subject) =>
        projectSubjectReviewState({
          scope: normalizedScope,
          history: normalizedHistory,
          subject,
        }),
      )
      .sort((left, right) =>
        subjectKey(left.subject).localeCompare(
          subjectKey(right.subject),
        ),
      ),
  );
}

function subjectForRecord(
  record,
  context = {},
) {
  if (record.matchId) {
    return normalizeSubject({
      subjectType:
        REVIEW_SUBJECT_TYPE
          .RECONCILIATION_MATCH,
      subjectId: record.matchId,
      reconciliationId:
        context.reconciliationId,
      supplierKey:
        record.supplierIdentity?.key,
    });
  }

  if (record.exceptionId) {
    return normalizeSubject({
      subjectType:
        REVIEW_SUBJECT_TYPE
          .RECONCILIATION_EXCEPTION,
      subjectId: record.exceptionId,
      reconciliationId:
        context.reconciliationId,
      supplierKey: context.supplierKey,
    });
  }

  if (record.rollForwardId) {
    return normalizeSubject({
      subjectType:
        REVIEW_SUBJECT_TYPE
          .BALANCE_ROLL_FORWARD,
      subjectId: record.rollForwardId,
      reconciliationId:
        context.reconciliationId,
      supplierKey:
        record.supplierKey ||
        context.supplierKey,
    });
  }

  if (record.opportunityId) {
    return normalizeSubject({
      subjectType:
        REVIEW_SUBJECT_TYPE
          .RECOVERY_OPPORTUNITY,
      subjectId: record.opportunityId,
      reconciliationId:
        context.reconciliationId,
      recoveryAnalysisId:
        context.recoveryAnalysisId,
      supplierKey: record.supplierKey,
    });
  }

  if (record.scenarioId) {
    return normalizeSubject({
      subjectType:
        REVIEW_SUBJECT_TYPE.PAYMENT_SCENARIO,
      subjectId: record.scenarioId,
      scenarioAnalysisId:
        context.scenarioAnalysisId,
      supplierKey: record.supplierKey,
    });
  }

  fail(
    'ERR_REVIEW_RECORD_TYPE_UNSUPPORTED',
  );
}

function recordEvidence(record) {
  return normalizeEvidenceReferences(
    safeArray(record.evidence).map(
      (reference) => ({
        ...reference,
        matchId:
          reference.matchId ||
          record.matchId ||
          null,
        exceptionId:
          reference.exceptionId ||
          record.exceptionId ||
          null,
        opportunityId:
          reference.opportunityId ||
          record.opportunityId ||
          null,
      }),
    ),
  );
}

function priorityForRecord(
  record,
  projection,
) {
  let score = 0;
  const reasons = [];

  const severity =
    record.severity || 'MEDIUM';
  const severityScore =
    SEVERITY_PRIORITY[severity] ||
    SEVERITY_PRIORITY.MEDIUM;

  score += severityScore;
  reasons.push(
    `SEVERITY_${severity}:${severityScore}`,
  );

  if (
    record.state === MATCH_STATE.AMBIGUOUS ||
    record.matchState ===
      MATCH_STATE.AMBIGUOUS
  ) {
    score += 120;
    reasons.push('AMBIGUITY_REQUIRES_REVIEW:120');
  }

  if (
    record.state === MATCH_STATE.CANDIDATE ||
    record.matchState ===
      MATCH_STATE.CANDIDATE
  ) {
    score += 80;
    reasons.push('CANDIDATE_REQUIRES_REVIEW:80');
  }

  if (record.includedInTotals === true) {
    score += 75;
    reasons.push(
      'INCLUDED_ECONOMIC_CLAIM:75',
    );
  }

  if (
    record.valueState ===
    RECONCILIATION_VALUE_STATE
      .EVIDENCE_SUPPORTED_RECOVERABLE
  ) {
    score += 100;
    reasons.push(
      'EVIDENCE_SUPPORTED_RECOVERY:100',
    );
  }

  if (
    Number.isSafeInteger(record.ageDays) &&
    record.ageDays > 0
  ) {
    const ageScore = Math.min(
      record.ageDays,
      180,
    );

    score += ageScore;
    reasons.push(
      `AGE_DAYS_CAPPED:${ageScore}`,
    );
  }

  if (
    record.evidenceCoverage
      ?.hasCompleteLineEvidence === false ||
    recordEvidence(record).length === 0
  ) {
    score += 40;
    reasons.push(
      'INCOMPLETE_EVIDENCE:40',
    );
  }

  if (
    projection.state ===
      REVIEW_STATE.EVIDENCE_REQUESTED ||
    projection.state ===
      REVIEW_STATE
        .INTERNAL_REVIEW_REQUIRED
  ) {
    score += 30;
    reasons.push(
      'OPEN_FOLLOW_UP_REQUIRED:30',
    );
  }

  const priority =
    score >= 550
      ? REVIEW_PRIORITY.CRITICAL
      : score >= 425
        ? REVIEW_PRIORITY.HIGH
        : score >= 300
          ? REVIEW_PRIORITY.MEDIUM
          : score >= 175
            ? REVIEW_PRIORITY.LOW
            : REVIEW_PRIORITY.INFORMATIONAL;

  return Object.freeze({
    priority,
    score,
    reasons: Object.freeze(reasons),
    warning:
      'Priority is a transparent workflow ordering aid, not a fraud or supplier-risk score.',
  });
}

function isOpenProjection(projection) {
  return !TERMINAL_REVIEW_STATES.has(
    projection.state,
  );
}

function queueItem({
  scope,
  record,
  subject,
  projection,
  context,
}) {
  const priority = priorityForRecord(
    record,
    projection,
  );
  const currency =
    optionalText(record.currency);
  const amountMinor =
    record.amount?.amountMinor ??
    record.matchedAmount?.amountMinor ??
    record.difference?.amountMinor ??
    null;

  return deepFreeze({
    queueItemId: stableRecoveryId(
      'RQUEUE',
      {
        scope,
        subject,
        materialSignature:
          materialSubjectSignature(record),
      },
    ),
    scope,
    subject,
    reviewState: projection.state,
    subjectRevision:
      projection.subjectRevision,
    assignedReviewerPrincipalId:
      projection
        .assignedReviewerPrincipalId,
    dueForReviewAt:
      projection.dueForReviewAt,
    priority: priority.priority,
    priorityScore: priority.score,
    priorityReasons: priority.reasons,
    currency,
    amount:
      currency && amountMinor !== null
        ? Object.freeze({
            amountMinor:
              String(amountMinor),
            currency,
          })
        : null,
    supplierKey:
      subject.supplierKey ||
      record.supplierKey ||
      null,
    recordType:
      subject.subjectType,
    recordId: subject.subjectId,
    classification:
      record.exceptionClass ||
      record.type ||
      record.scenarioType ||
      record.state ||
      null,
    nextReviewAction:
      record.nextReviewAction ||
      record.nextAction ||
      null,
    evidenceReferences:
      recordEvidence(record),
    evidenceLimitations:
      Object.freeze([
        ...(record.limitations || []),
      ]),
    materialSignature:
      materialSubjectSignature(record),
    sourceContext: deepFreeze({
      reconciliationId:
        context.reconciliationId || null,
      recoveryAnalysisId:
        context.recoveryAnalysisId || null,
      scenarioAnalysisId:
        context.scenarioAnalysisId || null,
    }),
    warning:
      priority.warning,
  });
}

export function buildReviewQueue({
  scope,
  history = [],
  reconciliation = null,
  recoveryAnalysis = null,
  scenarioAnalysis = null,
  includeReviewed = false,
  assignedReviewerPrincipalId = null,
  supplierKey = null,
  currency = null,
  subjectTypes = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const allowedSubjectTypes = subjectTypes
    ? new Set(subjectTypes)
    : null;
  const records = [];

  if (reconciliation) {
    assertScopeIsolation(
      normalizedScope,
      reconciliation.scope,
      `reconciliation ${reconciliation.reconciliationId}`,
    );

    records.push(
      ...safeArray(reconciliation.matches)
        .filter(
          (match) =>
            match.requiresHumanDecision ||
            match.state ===
              MATCH_STATE.CANDIDATE ||
            match.state ===
              MATCH_STATE.AMBIGUOUS ||
            match.state ===
              MATCH_STATE.PARTIALLY_MATCHED,
        )
        .map((record) => ({
          record,
          context: {
            reconciliationId:
              reconciliation.reconciliationId,
          },
        })),
      ...safeArray(reconciliation.exceptions).map(
        (record) => ({
          record,
          context: {
            reconciliationId:
              reconciliation.reconciliationId,
          },
        }),
      ),
      ...safeArray(reconciliation.rollForwards)
        .filter(
          (record) =>
            record.verificationComplete !== true,
        )
        .map((record) => ({
          record,
          context: {
            reconciliationId:
              reconciliation.reconciliationId,
          },
        })),
    );
  }

  if (recoveryAnalysis) {
    assertScopeIsolation(
      normalizedScope,
      recoveryAnalysis.scope,
      `recovery analysis ${recoveryAnalysis.recoveryAnalysisId}`,
    );

    records.push(
      ...safeArray(
        recoveryAnalysis.opportunities,
      ).map((record) => ({
        record,
        context: {
          reconciliationId:
            recoveryAnalysis.reconciliationId,
          recoveryAnalysisId:
            recoveryAnalysis.recoveryAnalysisId,
        },
      })),
    );
  }

  if (scenarioAnalysis) {
    assertScopeIsolation(
      normalizedScope,
      scenarioAnalysis.scope,
      `scenario analysis ${scenarioAnalysis.scenarioAnalysisId}`,
    );

    records.push(
      ...safeArray(
        scenarioAnalysis.scenarios,
      ).map((record) => ({
        record,
        context: {
          scenarioAnalysisId:
            scenarioAnalysis.scenarioAnalysisId,
        },
      })),
    );
  }

  const queue = [];

  for (const { record, context } of records) {
    const subject = subjectForRecord(
      record,
      context,
    );

    if (
      allowedSubjectTypes &&
      !allowedSubjectTypes.has(
        subject.subjectType,
      )
    ) {
      continue;
    }

    const projection =
      projectSubjectReviewState({
        scope: normalizedScope,
        history: normalizedHistory,
        subject,
      });

    if (
      !includeReviewed &&
      !isOpenProjection(projection)
    ) {
      continue;
    }

    if (
      assignedReviewerPrincipalId &&
      projection
        .assignedReviewerPrincipalId !==
        assignedReviewerPrincipalId
    ) {
      continue;
    }

    if (
      supplierKey &&
      (subject.supplierKey ||
        record.supplierKey) !== supplierKey
    ) {
      continue;
    }

    if (
      currency &&
      record.currency !== currency
    ) {
      continue;
    }

    queue.push(
      queueItem({
        scope: normalizedScope,
        record,
        subject,
        projection,
        context,
      }),
    );
  }

  return Object.freeze(
    queue.sort((left, right) => {
      if (
        left.priorityScore !==
        right.priorityScore
      ) {
        return (
          right.priorityScore -
          left.priorityScore
        );
      }

      const dueDateOrder = String(
        left.dueForReviewAt || '9999-12-31',
      ).localeCompare(
        String(
          right.dueForReviewAt ||
            '9999-12-31',
        ),
      );

      if (dueDateOrder !== 0) {
        return dueDateOrder;
      }

      return left.queueItemId.localeCompare(
        right.queueItemId,
      );
    }),
  );
}

function currentRecordMap(records) {
  return new Map(
    safeArray(records).map((record) => {
      const recordId =
        record.matchId ||
        record.exceptionId ||
        record.rollForwardId ||
        record.opportunityId ||
        record.scenarioId ||
        record.periodId;

      if (!recordId) {
        fail(
          'ERR_REVIEW_CURRENT_RECORD_ID_REQUIRED',
        );
      }

      return [recordId, record];
    }),
  );
}

export function evaluateDecisionCarryForward({
  scope,
  history = [],
  currentRecords = [],
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const recordsById =
    currentRecordMap(currentRecords);
  const projections =
    projectAllReviewStates({
      scope: normalizedScope,
      history: normalizedHistory,
    });
  const results = [];

  for (const projection of projections) {
    const currentRecord = recordsById.get(
      projection.subject.subjectId,
    );

    if (!currentRecord) {
      results.push(
        Object.freeze({
          subject: projection.subject,
          state:
            DECISION_CARRY_FORWARD_STATE
              .SUBJECT_NOT_PRESENT,
          priorDecisionId:
            projection.latestDecisionId,
          priorReviewState:
            projection.state,
          currentMaterialSignature: null,
          priorMaterialSignature: null,
          reason:
            'The stable subject identity is absent from the current analysis.',
        }),
      );
      continue;
    }

    validateSubjectRecordScope(
      normalizedScope,
      currentRecord,
    );

    const currentSignature =
      materialSubjectSignature(currentRecord);
    const latestDecision =
      normalizedHistory.find(
        (event) =>
          event.decisionId ===
          projection.latestDecisionId,
      );
    const priorSignature =
      latestDecision
        ?.subjectMaterialSignature || null;
    const compatible =
      Boolean(priorSignature) &&
      priorSignature === currentSignature;

    results.push(
      Object.freeze({
        subject: projection.subject,
        state: compatible
          ? DECISION_CARRY_FORWARD_STATE
              .CARRIED_FORWARD
          : DECISION_CARRY_FORWARD_STATE
              .MATERIAL_CHANGE_REQUIRES_REVIEW,
        priorDecisionId:
          projection.latestDecisionId,
        priorReviewState:
          projection.state,
        currentMaterialSignature:
          currentSignature,
        priorMaterialSignature:
          priorSignature,
        reason: compatible
          ? 'Stable subject identity and material evidence signature are unchanged.'
          : 'Amount, classification, line membership, evidence or another material input changed.',
      }),
    );
  }

  const reviewedIds = new Set(
    projections.map(
      (projection) =>
        projection.subject.subjectId,
    ),
  );

  for (const [recordId, record] of recordsById) {
    if (reviewedIds.has(recordId)) continue;

    results.push(
      Object.freeze({
        subject: subjectForRecord(record),
        state:
          DECISION_CARRY_FORWARD_STATE
            .NO_PRIOR_DECISION,
        priorDecisionId: null,
        priorReviewState:
          REVIEW_STATE.UNREVIEWED,
        currentMaterialSignature:
          materialSubjectSignature(record),
        priorMaterialSignature: null,
        reason:
          'No prior review decision exists for this stable subject identity.',
      }),
    );
  }

  return Object.freeze(
    results.sort((left, right) =>
      subjectKey(left.subject).localeCompare(
        subjectKey(right.subject),
      ),
    ),
  );
}

export function getReviewDecisionAuditTrail({
  scope,
  history = [],
  subject = null,
  actorPrincipalId = null,
  from = null,
  to = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedHistory = validateHistory(
    normalizedScope,
    history,
  );
  const normalizedSubject = subject
    ? normalizeSubject(subject)
    : null;
  const fromInstant = from
    ? normalizeIsoInstant(
        from,
        'ERR_REVIEW_AUDIT_FROM_INVALID',
      )
    : null;
  const toInstant = to
    ? normalizeIsoInstant(
        to,
        'ERR_REVIEW_AUDIT_TO_INVALID',
      )
    : null;

  if (
    fromInstant &&
    toInstant &&
    fromInstant > toInstant
  ) {
    fail(
      'ERR_REVIEW_AUDIT_DATE_RANGE_INVALID',
    );
  }

  return Object.freeze(
    normalizedHistory.filter((event) => {
      if (
        normalizedSubject &&
        subjectKey(event.subject) !==
          subjectKey(normalizedSubject)
      ) {
        return false;
      }

      if (
        actorPrincipalId &&
        event.actor.principalId !==
          actorPrincipalId
      ) {
        return false;
      }

      if (
        fromInstant &&
        event.occurredAt < fromInstant
      ) {
        return false;
      }

      if (
        toInstant &&
        event.occurredAt > toInstant
      ) {
        return false;
      }

      return true;
    }),
  );
}

export function buildReviewSignOffStatus({
  scope,
  history = [],
  reconciliation = null,
  recoveryAnalysis = null,
  scenarioAnalysis = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const queue = buildReviewQueue({
    scope: normalizedScope,
    history,
    reconciliation,
    recoveryAnalysis,
    scenarioAnalysis,
    includeReviewed: true,
  });
  const openItems = queue.filter((item) =>
    isOpenProjection({
      state: item.reviewState,
    }),
  );
  const blockingItems = openItems.filter(
    (item) =>
      item.priority ===
        REVIEW_PRIORITY.CRITICAL ||
      item.priority ===
        REVIEW_PRIORITY.HIGH ||
      item.reviewState ===
        REVIEW_STATE.EVIDENCE_REQUESTED ||
      item.reviewState ===
        REVIEW_STATE
          .INTERNAL_REVIEW_REQUIRED ||
      item.reviewState ===
        REVIEW_STATE.AMBIGUOUS,
  );
  const coverageLimitations = sortedUnique([
    ...safeArray(
      reconciliation?.limitations,
    ),
    ...safeArray(
      recoveryAnalysis?.limitations,
    ),
    ...safeArray(
      scenarioAnalysis?.limitations,
    ),
  ]);

  return deepFreeze({
    signOffStatusId: stableRecoveryId(
      'RSIGNOFFSTATUS',
      {
        scope: normalizedScope,
        reconciliationId:
          reconciliation?.reconciliationId ||
          null,
        recoveryAnalysisId:
          recoveryAnalysis
            ?.recoveryAnalysisId || null,
        scenarioAnalysisId:
          scenarioAnalysis
            ?.scenarioAnalysisId || null,
        openQueueItemIds: openItems
          .map((item) => item.queueItemId)
          .sort(),
        blockingQueueItemIds:
          blockingItems
            .map(
              (item) => item.queueItemId,
            )
            .sort(),
      },
    ),
    scope: normalizedScope,
    coverageComplete:
      coverageLimitations.length === 0 &&
      safeArray(reconciliation?.coverage)
        .every(
          (coverage) =>
            coverage.state === 'PERFORMED',
        ),
    coverageLimitations:
      Object.freeze(coverageLimitations),
    totalReviewItemCount: queue.length,
    openReviewItemCount:
      openItems.length,
    blockingItemCount:
      blockingItems.length,
    blockingItems: Object.freeze(
      blockingItems.map((item) =>
        Object.freeze({
          queueItemId:
            item.queueItemId,
          subject: item.subject,
          priority: item.priority,
          reviewState:
            item.reviewState,
          classification:
            item.classification,
        }),
      ),
    ),
    eligibleForUnqualifiedSignOff:
      blockingItems.length === 0 &&
      coverageLimitations.length === 0,
    eligibleForLimitedCoverageSignOff:
      blockingItems.length === 0,
    limitations: Object.freeze([
      'Review sign-off records human governance status; it does not certify source authenticity or financial-statement accuracy.',
      'Incomplete reconciliation coverage must remain explicit in any limited-coverage sign-off.',
      'Sign-off does not mutate accounting, supplier, ERP or banking systems.',
    ]),
  });
}
