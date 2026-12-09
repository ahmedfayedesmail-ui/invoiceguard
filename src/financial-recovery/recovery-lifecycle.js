// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Human-governed recovery lifecycle, case projection, supplier communication
// drafts and evidence packs.
//
// Financial truth invariants:
// - This module never sends an email, mutates an ERP, changes bank state or
//   executes payment instructions.
// - Supplier acceptance, cash recovery and prevented payment require explicit
//   lifecycle events with supporting evidence.
// - A recovery case can request, dispute, accept or close value, but it cannot
//   turn a hypothesis into recovered cash without bank evidence.
// - Append-only event history is the source of case state. Events are never
//   rewritten or deleted.
// - Reversals and corrections are represented by later events.
// - Scope isolation is checked for tenant, client and legal entity.
// - Draft communications are local text artifacts requiring human action.

import {
  assertScopeIsolation,
  moneySnapshot,
  normalizeScope,
  optionalText,
  RECONCILIATION_VALUE_STATE,
  stableRecoveryId,
  sumMinor,
} from './contracts.js';

export const RECOVERY_CASE_STATUS = Object.freeze({
  OPEN: 'OPEN',
  ASSIGNED: 'ASSIGNED',
  EVIDENCE_REQUESTED: 'EVIDENCE_REQUESTED',
  INTERNAL_REVIEW: 'INTERNAL_REVIEW',
  SUPPLIER_QUERY_DRAFTED:
    'SUPPLIER_QUERY_DRAFTED',
  SUPPLIER_QUERY_SENT_MANUAL:
    'SUPPLIER_QUERY_SENT_MANUAL',
  SUPPLIER_RESPONDED: 'SUPPLIER_RESPONDED',
  CREDIT_OR_REFUND_REQUESTED:
    'CREDIT_OR_REFUND_REQUESTED',
  SUPPLIER_ACCEPTED:
    'SUPPLIER_ACCEPTED',
  SUPPLIER_REJECTED:
    'SUPPLIER_REJECTED',
  DISPUTED: 'DISPUTED',
  PAYMENT_CORRECTION_PENDING:
    'PAYMENT_CORRECTION_PENDING',
  CASH_RECOVERY_EVIDENCED:
    'CASH_RECOVERY_EVIDENCED',
  PAYMENT_PREVENTION_EVIDENCED:
    'PAYMENT_PREVENTION_EVIDENCED',
  RESOLVED: 'RESOLVED',
  REOPENED: 'REOPENED',
});

export const RECOVERY_CASE_EVENT_TYPE =
  Object.freeze({
    OPEN_CASE: 'OPEN_CASE',
    ASSIGN_REVIEWER: 'ASSIGN_REVIEWER',
    REQUEST_MISSING_EVIDENCE:
      'REQUEST_MISSING_EVIDENCE',
    RECORD_INTERNAL_REVIEW:
      'RECORD_INTERNAL_REVIEW',
    DRAFT_SUPPLIER_QUERY:
      'DRAFT_SUPPLIER_QUERY',
    RECORD_MANUAL_SUPPLIER_QUERY_SENT:
      'RECORD_MANUAL_SUPPLIER_QUERY_SENT',
    RECORD_SUPPLIER_RESPONSE:
      'RECORD_SUPPLIER_RESPONSE',
    REQUEST_SUPPLIER_CREDIT:
      'REQUEST_SUPPLIER_CREDIT',
    REQUEST_PAYMENT_REFUND:
      'REQUEST_PAYMENT_REFUND',
    REQUEST_OFFSET_AGAINST_PAYABLE:
      'REQUEST_OFFSET_AGAINST_PAYABLE',
    RECORD_PAYMENT_CORRECTION_REQUEST:
      'RECORD_PAYMENT_CORRECTION_REQUEST',
    RECORD_SUPPLIER_ACCEPTANCE:
      'RECORD_SUPPLIER_ACCEPTANCE',
    RECORD_SUPPLIER_REJECTION:
      'RECORD_SUPPLIER_REJECTION',
    RECORD_FORMAL_DISPUTE:
      'RECORD_FORMAL_DISPUTE',
    RECORD_BANK_RECOVERY_EVIDENCE:
      'RECORD_BANK_RECOVERY_EVIDENCE',
    RECORD_PAYMENT_PREVENTION_CONFIRMATION:
      'RECORD_PAYMENT_PREVENTION_CONFIRMATION',
    RECORD_NO_RECOVERY_OUTCOME:
      'RECORD_NO_RECOVERY_OUTCOME',
    REVERSE_VALUE_MOVEMENT:
      'REVERSE_VALUE_MOVEMENT',
    LINK_ACTION_CENTER_ITEM:
      'LINK_ACTION_CENTER_ITEM',
    RESOLVE_CASE: 'RESOLVE_CASE',
    REOPEN_CASE: 'REOPEN_CASE',
  });

export const RECOVERY_COMMUNICATION_LANGUAGE =
  Object.freeze({
    EN: 'en',
    ES: 'es',
    AR: 'ar',
  });

export const RECOVERY_CONTACT_CHANNEL =
  Object.freeze({
    EMAIL_DRAFT: 'EMAIL_DRAFT',
    PORTAL_MESSAGE_DRAFT:
      'PORTAL_MESSAGE_DRAFT',
    PHONE_NOTE: 'PHONE_NOTE',
    INTERNAL_NOTE: 'INTERNAL_NOTE',
  });

export const RECOVERY_VALUE_MOVEMENT_TYPE =
  Object.freeze({
    REQUESTED_FROM_SUPPLIER:
      'REQUESTED_FROM_SUPPLIER',
    ACCEPTED_BY_SUPPLIER:
      'ACCEPTED_BY_SUPPLIER',
    BANK_RECOVERED:
      'BANK_RECOVERED',
    VERIFIED_PAYMENT_PREVENTED:
      'VERIFIED_PAYMENT_PREVENTED',
    NO_RECOVERY: 'NO_RECOVERY',
    REVERSAL: 'REVERSAL',
  });

const EVENT_TYPES = new Set(
  Object.values(RECOVERY_CASE_EVENT_TYPE),
);

const CONTACT_CHANNELS = new Set(
  Object.values(RECOVERY_CONTACT_CHANNEL),
);

const COMMUNICATION_LANGUAGES = new Set(
  Object.values(
    RECOVERY_COMMUNICATION_LANGUAGE,
  ),
);

const VALUE_MOVEMENT_EVENT_TYPES = new Set([
  RECOVERY_CASE_EVENT_TYPE
    .REQUEST_SUPPLIER_CREDIT,
  RECOVERY_CASE_EVENT_TYPE
    .REQUEST_PAYMENT_REFUND,
  RECOVERY_CASE_EVENT_TYPE
    .REQUEST_OFFSET_AGAINST_PAYABLE,
  RECOVERY_CASE_EVENT_TYPE
    .RECORD_PAYMENT_CORRECTION_REQUEST,
  RECOVERY_CASE_EVENT_TYPE
    .RECORD_SUPPLIER_ACCEPTANCE,
  RECOVERY_CASE_EVENT_TYPE
    .RECORD_BANK_RECOVERY_EVIDENCE,
  RECOVERY_CASE_EVENT_TYPE
    .RECORD_PAYMENT_PREVENTION_CONFIRMATION,
  RECOVERY_CASE_EVENT_TYPE
    .RECORD_NO_RECOVERY_OUTCOME,
]);

const TERMINAL_CASE_STATUSES = new Set([
  RECOVERY_CASE_STATUS.RESOLVED,
]);

const PROTECTED_RECOVERY_STATES = new Set([
  RECONCILIATION_VALUE_STATE
    .SUPPLIER_ACCEPTED_CREDIT,
  RECONCILIATION_VALUE_STATE
    .CASH_RECOVERED_BANK_SUPPORTED,
  RECONCILIATION_VALUE_STATE
    .VERIFIED_PAYMENT_PREVENTED,
]);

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
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  return text;
}

function normalizeIsoInstant(value, code) {
  const text = requiredText(value, code);
  const parsed = Date.parse(text);

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed).toISOString();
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

function normalizeActor(actor) {
  if (!actor || typeof actor !== 'object') {
    fail('ERR_RECOVERY_CASE_ACTOR_REQUIRED');
  }

  const principalId = requiredText(
    actor.principalId || actor.actorId,
    'ERR_RECOVERY_CASE_ACTOR_PRINCIPAL_ID_REQUIRED',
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
    authorityNotice:
      'Actor fields are audit references only; server-side authorization remains authoritative.',
  });
}

function normalizeEvidenceReference(reference) {
  if (
    !reference ||
    typeof reference !== 'object'
  ) {
    fail(
      'ERR_RECOVERY_CASE_EVIDENCE_REFERENCE_INVALID',
    );
  }

  const evidenceId = optionalText(
    reference.evidenceId,
  );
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
  const opportunityId = optionalText(
    reference.opportunityId,
  );
  const matchId = optionalText(
    reference.matchId,
  );
  const exceptionId = optionalText(
    reference.exceptionId,
  );
  const eventId = optionalText(
    reference.eventId,
  );

  if (
    !evidenceId &&
    !sourceId &&
    !lineId &&
    !sourceRecordId &&
    !opportunityId &&
    !matchId &&
    !exceptionId &&
    !eventId
  ) {
    fail(
      'ERR_RECOVERY_CASE_EVIDENCE_REFERENCE_ID_REQUIRED',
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
    opportunityId,
    matchId,
    exceptionId,
    eventId,
    sourceKind:
      optionalText(reference.sourceKind),
    evidenceKind:
      optionalText(reference.evidenceKind),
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
    reference.opportunityId || '',
    reference.matchId || '',
    reference.exceptionId || '',
    reference.eventId || '',
  ].join('::');
}

function normalizeEvidenceReferences(
  references = [],
) {
  const seen = new Set();
  const result = [];

  for (const raw of safeArray(references)) {
    const reference =
      normalizeEvidenceReference(raw);
    const key = evidenceReferenceKey(reference);

    if (seen.has(key)) continue;

    seen.add(key);
    result.push(reference);
  }

  return Object.freeze(result);
}

function normalizeMoneyInput({
  amountMinor,
  currency,
  codePrefix,
  allowZero = false,
}) {
  const normalizedCurrency = requiredText(
    currency,
    `${codePrefix}_CURRENCY_REQUIRED`,
  );
  const amount = BigInt(amountMinor ?? 0n);

  if (amount < 0n || (!allowZero && amount === 0n)) {
    fail(
      `${codePrefix}_AMOUNT_INVALID`,
      amount.toString(),
    );
  }

  return Object.freeze({
    amountMinor: amount.toString(),
    currency: normalizedCurrency,
  });
}

function normalizeCaseValueBasis({
  opportunity,
  currency,
  amountMinor,
}) {
  if (opportunity?.amount) {
    return normalizeMoneyInput({
      amountMinor:
        opportunity.amount.amountMinor,
      currency: opportunity.amount.currency,
      codePrefix:
        'ERR_RECOVERY_CASE_VALUE_BASIS',
    });
  }

  return normalizeMoneyInput({
    amountMinor,
    currency,
    codePrefix:
      'ERR_RECOVERY_CASE_VALUE_BASIS',
  });
}

function normalizeEventType(eventType) {
  const normalized = requiredText(
    eventType,
    'ERR_RECOVERY_CASE_EVENT_TYPE_REQUIRED',
  );

  if (!EVENT_TYPES.has(normalized)) {
    fail(
      'ERR_RECOVERY_CASE_EVENT_TYPE_INVALID',
      normalized,
    );
  }

  return normalized;
}

function normalizeCommunicationChannel(channel) {
  const normalized =
    channel === null || channel === undefined
      ? null
      : requiredText(
          channel,
          'ERR_RECOVERY_COMMUNICATION_CHANNEL_REQUIRED',
        );

  if (
    normalized &&
    !CONTACT_CHANNELS.has(normalized)
  ) {
    fail(
      'ERR_RECOVERY_COMMUNICATION_CHANNEL_INVALID',
      normalized,
    );
  }

  return normalized;
}

function normalizeLanguage(language) {
  const normalized =
    optionalText(language) ||
    RECOVERY_COMMUNICATION_LANGUAGE.EN;

  if (
    !COMMUNICATION_LANGUAGES.has(normalized)
  ) {
    fail(
      'ERR_RECOVERY_COMMUNICATION_LANGUAGE_INVALID',
      normalized,
    );
  }

  return normalized;
}

function eventStatus(eventType) {
  switch (eventType) {
    case RECOVERY_CASE_EVENT_TYPE.OPEN_CASE:
      return RECOVERY_CASE_STATUS.OPEN;
    case RECOVERY_CASE_EVENT_TYPE
      .ASSIGN_REVIEWER:
      return RECOVERY_CASE_STATUS.ASSIGNED;
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_MISSING_EVIDENCE:
      return RECOVERY_CASE_STATUS
        .EVIDENCE_REQUESTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_INTERNAL_REVIEW:
      return RECOVERY_CASE_STATUS
        .INTERNAL_REVIEW;
    case RECOVERY_CASE_EVENT_TYPE
      .DRAFT_SUPPLIER_QUERY:
      return RECOVERY_CASE_STATUS
        .SUPPLIER_QUERY_DRAFTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_MANUAL_SUPPLIER_QUERY_SENT:
      return RECOVERY_CASE_STATUS
        .SUPPLIER_QUERY_SENT_MANUAL;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_RESPONSE:
      return RECOVERY_CASE_STATUS
        .SUPPLIER_RESPONDED;
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_SUPPLIER_CREDIT:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_PAYMENT_REFUND:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_OFFSET_AGAINST_PAYABLE:
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_CORRECTION_REQUEST:
      return RECOVERY_CASE_STATUS
        .CREDIT_OR_REFUND_REQUESTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_ACCEPTANCE:
      return RECOVERY_CASE_STATUS
        .SUPPLIER_ACCEPTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_REJECTION:
      return RECOVERY_CASE_STATUS
        .SUPPLIER_REJECTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_FORMAL_DISPUTE:
      return RECOVERY_CASE_STATUS.DISPUTED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_BANK_RECOVERY_EVIDENCE:
      return RECOVERY_CASE_STATUS
        .CASH_RECOVERY_EVIDENCED;
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_PREVENTION_CONFIRMATION:
      return RECOVERY_CASE_STATUS
        .PAYMENT_PREVENTION_EVIDENCED;
    case RECOVERY_CASE_EVENT_TYPE.RESOLVE_CASE:
      return RECOVERY_CASE_STATUS.RESOLVED;
    case RECOVERY_CASE_EVENT_TYPE.REOPEN_CASE:
      return RECOVERY_CASE_STATUS.REOPENED;
    default:
      return null;
  }
}

function valueStateForEventType(eventType) {
  switch (eventType) {
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_SUPPLIER_CREDIT:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_PAYMENT_REFUND:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_OFFSET_AGAINST_PAYABLE:
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_CORRECTION_REQUEST:
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_FORMAL_DISPUTE:
      return RECONCILIATION_VALUE_STATE
        .FORMALLY_DISPUTED_OR_REQUESTED;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_ACCEPTANCE:
      return RECONCILIATION_VALUE_STATE
        .SUPPLIER_ACCEPTED_CREDIT;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_BANK_RECOVERY_EVIDENCE:
      return RECONCILIATION_VALUE_STATE
        .CASH_RECOVERED_BANK_SUPPORTED;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_PREVENTION_CONFIRMATION:
      return RECONCILIATION_VALUE_STATE
        .VERIFIED_PAYMENT_PREVENTED;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_NO_RECOVERY_OUTCOME:
      return RECONCILIATION_VALUE_STATE
        .UNQUANTIFIED_EXCEPTION;

    default:
      return null;
  }
}

function movementTypeForEventType(eventType) {
  switch (eventType) {
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_SUPPLIER_CREDIT:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_PAYMENT_REFUND:
    case RECOVERY_CASE_EVENT_TYPE
      .REQUEST_OFFSET_AGAINST_PAYABLE:
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_CORRECTION_REQUEST:
    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_FORMAL_DISPUTE:
      return RECOVERY_VALUE_MOVEMENT_TYPE
        .REQUESTED_FROM_SUPPLIER;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_ACCEPTANCE:
      return RECOVERY_VALUE_MOVEMENT_TYPE
        .ACCEPTED_BY_SUPPLIER;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_BANK_RECOVERY_EVIDENCE:
      return RECOVERY_VALUE_MOVEMENT_TYPE
        .BANK_RECOVERED;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_PREVENTION_CONFIRMATION:
      return RECOVERY_VALUE_MOVEMENT_TYPE
        .VERIFIED_PAYMENT_PREVENTED;

    case RECOVERY_CASE_EVENT_TYPE
      .RECORD_NO_RECOVERY_OUTCOME:
      return RECOVERY_VALUE_MOVEMENT_TYPE
        .NO_RECOVERY;

    default:
      return null;
  }
}

function hasBankEvidence(references) {
  return references.some((reference) => {
    const kind = String(
      reference.sourceKind ||
        reference.evidenceKind ||
        '',
    ).toUpperCase();

    return (
      kind.includes('BANK') ||
      kind.includes('SETTLEMENT') ||
      kind.includes('PAYMENT_CONFIRMATION')
    );
  });
}

function hasExternalPreventionEvidence(
  references,
) {
  return references.some((reference) => {
    const kind = String(
      reference.sourceKind ||
        reference.evidenceKind ||
        '',
    ).toUpperCase();

    return (
      kind.includes('PAYMENT_RUN') ||
      kind.includes('ERP') ||
      kind.includes('TREASURY') ||
      kind.includes('ACTION_CENTER') ||
      kind.includes('EXTERNAL_CONFIRMATION')
    );
  });
}

function validateEventEvidence({
  eventType,
  evidenceReferences,
  valueMovement,
}) {
  if (
    eventType ===
    RECOVERY_CASE_EVENT_TYPE
      .RECORD_SUPPLIER_ACCEPTANCE
  ) {
    if (evidenceReferences.length === 0) {
      fail(
        'ERR_SUPPLIER_ACCEPTANCE_REQUIRES_EVIDENCE_REFERENCE',
      );
    }
  }

  if (
    eventType ===
    RECOVERY_CASE_EVENT_TYPE
      .RECORD_BANK_RECOVERY_EVIDENCE
  ) {
    if (!valueMovement) {
      fail(
        'ERR_BANK_RECOVERY_VALUE_MOVEMENT_REQUIRED',
      );
    }

    if (!hasBankEvidence(evidenceReferences)) {
      fail(
        'ERR_BANK_RECOVERY_REQUIRES_BANK_EVIDENCE_REFERENCE',
      );
    }
  }

  if (
    eventType ===
    RECOVERY_CASE_EVENT_TYPE
      .RECORD_PAYMENT_PREVENTION_CONFIRMATION
  ) {
    if (!valueMovement) {
      fail(
        'ERR_PAYMENT_PREVENTION_VALUE_MOVEMENT_REQUIRED',
      );
    }

    if (
      !hasExternalPreventionEvidence(
        evidenceReferences,
      )
    ) {
      fail(
        'ERR_PAYMENT_PREVENTION_REQUIRES_EXTERNAL_CONFIRMATION_REFERENCE',
      );
    }
  }

  if (
    PROTECTED_RECOVERY_STATES.has(
      valueMovement?.valueState,
    ) &&
    eventType !==
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_SUPPLIER_ACCEPTANCE &&
    eventType !==
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_BANK_RECOVERY_EVIDENCE &&
    eventType !==
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_PAYMENT_PREVENTION_CONFIRMATION
  ) {
    fail(
      'ERR_PROTECTED_RECOVERY_VALUE_STATE_REQUIRES_DEDICATED_EVENT',
      valueMovement.valueState,
    );
  }
}

function normalizeValueMovement({
  scope,
  caseId,
  eventType,
  amountMinor,
  currency,
  movementKey,
  reversesMovementKey,
  evidenceReferences,
}) {
  const valueState =
    valueStateForEventType(eventType);
  const movementType =
    movementTypeForEventType(eventType);

  if (
    eventType ===
    RECOVERY_CASE_EVENT_TYPE.REVERSE_VALUE_MOVEMENT
  ) {
    const reversedKey = requiredText(
      reversesMovementKey,
      'ERR_RECOVERY_REVERSAL_MOVEMENT_KEY_REQUIRED',
    );

    return deepFreeze({
      valueMovementId: stableRecoveryId(
        'RVALMOVE',
        {
          scope,
          caseId,
          eventType,
          reversesMovementKey: reversedKey,
        },
      ),
      valueMovementKey: reversedKey,
      movementType:
        RECOVERY_VALUE_MOVEMENT_TYPE
          .REVERSAL,
      valueState:
        RECONCILIATION_VALUE_STATE
          .UNQUANTIFIED_EXCEPTION,
      amount: null,
      reversesMovementKey: reversedKey,
      evidenceReferenceIds:
        evidenceReferences.map(
          evidenceReferenceKey,
        ),
    });
  }

  if (!VALUE_MOVEMENT_EVENT_TYPES.has(eventType)) {
    return null;
  }

  const amount = normalizeMoneyInput({
    amountMinor,
    currency,
    codePrefix:
      'ERR_RECOVERY_VALUE_MOVEMENT',
    allowZero:
      eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_NO_RECOVERY_OUTCOME,
  });

  const normalizedMovementKey =
    optionalText(movementKey) ||
    [
      caseId,
      eventType,
      movementType,
      valueState,
      amount.currency,
    ].join('::');

  return deepFreeze({
    valueMovementId: stableRecoveryId(
      'RVALMOVE',
      {
        scope,
        caseId,
        eventType,
        normalizedMovementKey,
        amount,
        movementType,
        valueState,
      },
    ),
    valueMovementKey:
      normalizedMovementKey,
    movementType,
    valueState,
    amount,
    reversesMovementKey:
      optionalText(reversesMovementKey),
    evidenceReferenceIds:
      evidenceReferences.map(
        evidenceReferenceKey,
      ),
  });
}

function normalizeCaseEventPayload(payload = {}) {
  if (!payload || typeof payload !== 'object') {
    fail(
      'ERR_RECOVERY_CASE_EVENT_PAYLOAD_INVALID',
    );
  }

  return deepFreeze({
    title: optionalText(payload.title),
    description:
      optionalText(payload.description),
    assignedReviewerPrincipalId:
      optionalText(
        payload.assignedReviewerPrincipalId,
      ),
    supplierContactName:
      optionalText(
        payload.supplierContactName,
      ),
    supplierContactEmail:
      optionalText(
        payload.supplierContactEmail,
      ),
    communicationDraftId:
      optionalText(
        payload.communicationDraftId,
      ),
    communicationSubject:
      optionalText(
        payload.communicationSubject,
      ),
    communicationBody:
      optionalText(payload.communicationBody),
    communicationLanguage:
      payload.communicationLanguage
        ? normalizeLanguage(
            payload.communicationLanguage,
          )
        : null,
    channel: normalizeCommunicationChannel(
      payload.channel,
    ),
    supplierResponse:
      optionalText(payload.supplierResponse),
    supplierReference:
      optionalText(payload.supplierReference),
    internalReference:
      optionalText(payload.internalReference),
    actionCenterItemId:
      optionalText(
        payload.actionCenterItemId,
      ),
    dueAt: normalizeOptionalIsoInstant(
      payload.dueAt,
      'ERR_RECOVERY_CASE_EVENT_DUE_AT_INVALID',
    ),
    resolvedReason:
      optionalText(payload.resolvedReason),
    noRecoveryReason:
      optionalText(payload.noRecoveryReason),
    custom: deepFreeze({
      ...(payload.custom || {}),
    }),
  });
}

function normalizeOpportunitySeed({
  scope,
  opportunity,
}) {
  if (!opportunity?.opportunityId) {
    fail(
      'ERR_RECOVERY_CASE_OPPORTUNITY_REQUIRED',
    );
  }

  if (opportunity.scope) {
    assertScopeIsolation(
      scope,
      opportunity.scope,
      `recovery opportunity ${opportunity.opportunityId}`,
    );
  }

  if (!opportunity.amount?.currency) {
    fail(
      'ERR_RECOVERY_CASE_OPPORTUNITY_AMOUNT_REQUIRED',
    );
  }

  const valueBasis =
    normalizeCaseValueBasis({ opportunity });

  return deepFreeze({
    opportunityId:
      opportunity.opportunityId,
    recoveryAnalysisId:
      optionalText(
        opportunity.recoveryAnalysisId,
      ),
    type: optionalText(opportunity.type),
    supplierKey:
      optionalText(opportunity.supplierKey),
    currency: valueBasis.currency,
    amount: valueBasis,
    valueState:
      opportunity.valueState ||
      RECONCILIATION_VALUE_STATE
        .POTENTIAL_EXPOSURE,
    economicKey:
      optionalText(
        opportunity.economicKey,
      ),
    relatedLineIds: Object.freeze(
      sortedUnique(
        opportunity.relatedLineIds || [],
      ),
    ),
    relatedExceptionIds: Object.freeze(
      sortedUnique(
        opportunity.relatedExceptionIds || [],
      ),
    ),
    relatedMatchIds: Object.freeze(
      sortedUnique(
        opportunity.relatedMatchIds || [],
      ),
    ),
    evidence: normalizeEvidenceReferences(
      opportunity.evidence || [],
    ),
    limitations: Object.freeze([
      ...(opportunity.limitations || []),
      'Opening a recovery case does not prove supplier acceptance, recovered cash or prevented payment.',
    ]),
  });
}

function normalizeExistingCase(caseRecord) {
  if (!caseRecord?.caseId) {
    fail('ERR_RECOVERY_CASE_RECORD_REQUIRED');
  }

  const scope = normalizeScope(caseRecord.scope);
  const events = safeArray(caseRecord.events);
  const seenSequences = new Set();
  const seenEventIds = new Set();

  for (const event of events) {
    if (!event?.eventId) {
      fail(
        'ERR_RECOVERY_CASE_EVENT_ID_REQUIRED',
      );
    }

    if (seenEventIds.has(event.eventId)) {
      fail(
        'ERR_RECOVERY_CASE_DUPLICATE_EVENT_ID',
        event.eventId,
      );
    }

    seenEventIds.add(event.eventId);

    if (
      !Number.isSafeInteger(event.eventSequence) ||
      event.eventSequence < 1
    ) {
      fail(
        'ERR_RECOVERY_CASE_EVENT_SEQUENCE_INVALID',
        event.eventId,
      );
    }

    if (
      seenSequences.has(event.eventSequence)
    ) {
      fail(
        'ERR_RECOVERY_CASE_EVENT_SEQUENCE_DUPLICATE',
        String(event.eventSequence),
      );
    }

    seenSequences.add(event.eventSequence);
    assertScopeIsolation(
      scope,
      event.scope,
      `recovery case event ${event.eventId}`,
    );
  }

  const sortedEvents = [...events].sort(
    (left, right) =>
      left.eventSequence -
      right.eventSequence,
  );

  for (
    let index = 0;
    index < sortedEvents.length;
    index += 1
  ) {
    if (
      sortedEvents[index].eventSequence !==
      index + 1
    ) {
      fail(
        'ERR_RECOVERY_CASE_EVENT_SEQUENCE_GAP',
        String(
          sortedEvents[index].eventSequence,
        ),
      );
    }
  }

  return deepFreeze({
    ...caseRecord,
    scope,
    events: Object.freeze(sortedEvents),
  });
}

function caseEvent({
  scope,
  caseId,
  eventType,
  actor,
  occurredAt,
  eventSequence,
  rationale,
  evidenceReferences,
  valueMovement,
  payload,
  previousEventId,
  metadata,
}) {
  const eventId = stableRecoveryId(
    'RCASEEVT',
    {
      scope,
      caseId,
      eventType,
      occurredAt,
      eventSequence,
      actorPrincipalId:
        actor.principalId,
      evidenceKeys:
        evidenceReferences.map(
          evidenceReferenceKey,
        ),
      valueMovement,
      payload,
      previousEventId,
    },
  );

  return deepFreeze({
    eventId,
    schemaVersion: '1.0.0',
    eventType,
    scope,
    caseId,
    actor,
    occurredAt,
    eventSequence,
    previousEventId,
    statusAfterEvent: eventStatus(eventType),
    rationale,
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
        'Hashes prove content integrity, not source authenticity.',
    },
    valueMovement,
    payload,
    metadata: deepFreeze({
      ...(metadata || {}),
    }),
    externalEffect:
      'NO_EXTERNAL_SEND_OR_MUTATION',
    limitations: Object.freeze([
      'This event records local human workflow state only.',
      'It does not send data to a supplier, ERP, payment system or bank.',
      'It does not prove cash recovery or prevented payment unless the dedicated evidence event and required evidence references are present.',
    ]),
  });
}

function baseCaseRecord({
  scope,
  opportunitySeed,
  title,
  openedAt,
  actor,
  rationale,
  evidenceReferences,
  metadata,
}) {
  const caseId = stableRecoveryId(
    'RCASE',
    {
      scope,
      opportunityId:
        opportunitySeed.opportunityId,
      economicKey:
        opportunitySeed.economicKey,
      supplierKey:
        opportunitySeed.supplierKey,
      currency:
        opportunitySeed.currency,
    },
  );
  const openPayload =
    normalizeCaseEventPayload({
      title:
        optionalText(title) ||
        `Recovery case ${opportunitySeed.opportunityId}`,
      description:
        'Recovery case opened from an evidence-backed recovery opportunity.',
    });
  const openEvent = caseEvent({
    scope,
    caseId,
    eventType:
      RECOVERY_CASE_EVENT_TYPE.OPEN_CASE,
    actor,
    occurredAt: openedAt,
    eventSequence: 1,
    previousEventId: null,
    rationale,
    evidenceReferences,
    valueMovement: null,
    payload: openPayload,
    metadata,
  });

  return deepFreeze({
    caseId,
    schemaVersion: '1.0.0',
    scope,
    opportunity: opportunitySeed,
    title: openPayload.title,
    openedAt,
    openedByPrincipalId:
      actor.principalId,
    events: Object.freeze([openEvent]),
    currentProjection: projectRecoveryCase({
      caseRecord: {
        caseId,
        scope,
        opportunity: opportunitySeed,
        title: openPayload.title,
        openedAt,
        openedByPrincipalId:
          actor.principalId,
        events: [openEvent],
      },
    }),
  });
}

export function openRecoveryCase({
  scope,
  opportunity,
  actor,
  openedAt,
  rationale = 'Recovery case opened for human review.',
  title = null,
  evidenceReferences = [],
  metadata = {},
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedOpportunity =
    normalizeOpportunitySeed({
      scope: normalizedScope,
      opportunity,
    });
  const normalizedActor =
    normalizeActor(actor);
  const normalizedOpenedAt =
    normalizeIsoInstant(
      openedAt,
      'ERR_RECOVERY_CASE_OPENED_AT_REQUIRED_OR_INVALID',
    );
  const normalizedEvidence =
    normalizeEvidenceReferences([
      ...safeArray(evidenceReferences),
      ...safeArray(
        normalizedOpportunity.evidence,
      ),
    ]);

  return baseCaseRecord({
    scope: normalizedScope,
    opportunitySeed:
      normalizedOpportunity,
    title,
    openedAt: normalizedOpenedAt,
    actor: normalizedActor,
    rationale: requiredText(
      rationale,
      'ERR_RECOVERY_CASE_OPEN_RATIONALE_REQUIRED',
    ),
    evidenceReferences:
      normalizedEvidence,
    metadata,
  });
}

function validateTerminalAppend({
  caseProjection,
  eventType,
}) {
  if (
    !caseProjection ||
    !TERMINAL_CASE_STATUSES.has(
      caseProjection.status,
    )
  ) {
    return;
  }

  if (
    eventType !==
    RECOVERY_CASE_EVENT_TYPE.REOPEN_CASE
  ) {
    fail(
      'ERR_RECOVERY_CASE_TERMINAL_REQUIRES_REOPEN',
      caseProjection.status,
    );
  }
}

function validateEventTypeRules({
  eventType,
  payload,
}) {
  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .ASSIGN_REVIEWER &&
    !payload.assignedReviewerPrincipalId
  ) {
    fail(
      'ERR_RECOVERY_CASE_ASSIGNMENT_REVIEWER_REQUIRED',
    );
  }

  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .DRAFT_SUPPLIER_QUERY &&
    (!payload.communicationSubject ||
      !payload.communicationBody ||
      !payload.communicationLanguage)
  ) {
    fail(
      'ERR_RECOVERY_SUPPLIER_QUERY_DRAFT_CONTENT_REQUIRED',
    );
  }

  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_MANUAL_SUPPLIER_QUERY_SENT &&
    !payload.communicationDraftId
  ) {
    fail(
      'ERR_RECOVERY_MANUAL_SEND_REQUIRES_DRAFT_REFERENCE',
    );
  }

  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_SUPPLIER_RESPONSE &&
    !payload.supplierResponse
  ) {
    fail(
      'ERR_RECOVERY_SUPPLIER_RESPONSE_TEXT_REQUIRED',
    );
  }

  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE
        .RECORD_NO_RECOVERY_OUTCOME &&
    !payload.noRecoveryReason
  ) {
    fail(
      'ERR_RECOVERY_NO_RECOVERY_REASON_REQUIRED',
    );
  }

  if (
    eventType ===
      RECOVERY_CASE_EVENT_TYPE.RESOLVE_CASE &&
    !payload.resolvedReason
  ) {
    fail(
      'ERR_RECOVERY_CASE_RESOLUTION_REASON_REQUIRED',
    );
  }
}

export function appendRecoveryCaseEvent({
  caseRecord,
  eventType,
  actor,
  occurredAt,
  rationale,
  evidenceReferences = [],
  amountMinor = null,
  currency = null,
  movementKey = null,
  reversesMovementKey = null,
  payload = {},
  expectedEventCount = null,
  metadata = {},
} = {}) {
  const normalizedCase =
    normalizeExistingCase(caseRecord);
  const normalizedType =
    normalizeEventType(eventType);
  const normalizedActor =
    normalizeActor(actor);
  const normalizedOccurredAt =
    normalizeIsoInstant(
      occurredAt,
      'ERR_RECOVERY_CASE_EVENT_OCCURRED_AT_REQUIRED_OR_INVALID',
    );
  const normalizedRationale =
    requiredText(
      rationale,
      'ERR_RECOVERY_CASE_EVENT_RATIONALE_REQUIRED',
    );
  const normalizedPayload =
    normalizeCaseEventPayload(payload);
  const normalizedEvidence =
    normalizeEvidenceReferences(
      evidenceReferences,
    );

  const currentProjection =
    projectRecoveryCase({
      caseRecord: normalizedCase,
    });

  validateTerminalAppend({
    caseProjection: currentProjection,
    eventType: normalizedType,
  });

  validateEventTypeRules({
    eventType: normalizedType,
    payload: normalizedPayload,
  });

  if (
    expectedEventCount !== null &&
    expectedEventCount !==
      normalizedCase.events.length
  ) {
    fail(
      'ERR_RECOVERY_CASE_CONCURRENT_MODIFICATION',
      `expected ${expectedEventCount}, actual ${normalizedCase.events.length}`,
    );
  }

  const valueMovement =
    normalizeValueMovement({
      scope: normalizedCase.scope,
      caseId: normalizedCase.caseId,
      eventType: normalizedType,
      amountMinor,
      currency:
        currency ||
        normalizedCase.opportunity.currency,
      movementKey,
      reversesMovementKey,
      evidenceReferences:
        normalizedEvidence,
    });

  validateEventEvidence({
    eventType: normalizedType,
    evidenceReferences:
      normalizedEvidence,
    valueMovement,
  });

  const previousEvent =
    normalizedCase.events[
      normalizedCase.events.length - 1
    ] || null;
  const event = caseEvent({
    scope: normalizedCase.scope,
    caseId: normalizedCase.caseId,
    eventType: normalizedType,
    actor: normalizedActor,
    occurredAt: normalizedOccurredAt,
    eventSequence:
      normalizedCase.events.length + 1,
    previousEventId:
      previousEvent?.eventId || null,
    rationale: normalizedRationale,
    evidenceReferences:
      normalizedEvidence,
    valueMovement,
    payload: normalizedPayload,
    metadata,
  });

  const updatedCase = deepFreeze({
    ...normalizedCase,
    events: Object.freeze([
      ...normalizedCase.events,
      event,
    ]),
  });

  return deepFreeze({
    event,
    caseRecord: {
      ...updatedCase,
      currentProjection:
        projectRecoveryCase({
          caseRecord: updatedCase,
        }),
    },
  });
}

function aggregateMovements(caseRecord) {
  const byKey = new Map();
  const reversed = new Set();

  for (const event of caseRecord.events) {
    const movement = event.valueMovement;

    if (!movement) continue;

    if (
      movement.movementType ===
      RECOVERY_VALUE_MOVEMENT_TYPE.REVERSAL
    ) {
      reversed.add(
        movement.reversesMovementKey ||
          movement.valueMovementKey,
      );
      continue;
    }

    if (movement.reversesMovementKey) {
      reversed.add(
        movement.reversesMovementKey,
      );
    }

    byKey.set(
      movement.valueMovementKey,
      Object.freeze({
        ...movement,
        eventId: event.eventId,
        occurredAt: event.occurredAt,
      }),
    );
  }

  for (const key of reversed) {
    byKey.delete(key);
  }

  return Object.freeze([...byKey.values()]);
}

function summarizeMovementBuckets(
  caseRecord,
) {
  const movementTotals = new Map();

  function entry(valueState, currency) {
    const key = [valueState, currency].join(
      '::',
    );

    if (!movementTotals.has(key)) {
      movementTotals.set(key, {
        valueState,
        currency,
        amountMinor: 0n,
        movementCount: 0,
        movementIds: [],
      });
    }

    return movementTotals.get(key);
  }

  for (const movement of aggregateMovements(
    caseRecord,
  )) {
    if (!movement.amount) continue;

    const current = entry(
      movement.valueState,
      movement.amount.currency,
    );

    current.amountMinor += BigInt(
      movement.amount.amountMinor,
    );
    current.movementCount += 1;
    current.movementIds.push(
      movement.valueMovementId,
    );
  }

  return Object.freeze(
    [...movementTotals.values()]
      .sort((left, right) => {
        const stateOrder =
          left.valueState.localeCompare(
            right.valueState,
          );

        return stateOrder !== 0
          ? stateOrder
          : left.currency.localeCompare(
              right.currency,
            );
      })
      .map((bucket) =>
        Object.freeze({
          valueState: bucket.valueState,
          currency: bucket.currency,
          amount: moneySnapshot(
            bucket.amountMinor,
            bucket.currency,
          ),
          movementCount:
            bucket.movementCount,
          movementIds: Object.freeze(
            sortedUnique(
              bucket.movementIds,
            ),
          ),
        }),
      ),
  );
}

function latestNonNullStatus(caseRecord) {
  const events = [...caseRecord.events]
    .reverse()
    .filter(
      (event) => event.statusAfterEvent,
    );

  return (
    events[0]?.statusAfterEvent ||
    RECOVERY_CASE_STATUS.OPEN
  );
}

function latestAssignment(caseRecord) {
  const event = [...caseRecord.events]
    .reverse()
    .find(
      (item) =>
        item.payload
          ?.assignedReviewerPrincipalId,
    );

  return (
    event?.payload
      .assignedReviewerPrincipalId || null
  );
}

function latestDueDate(caseRecord) {
  const event = [...caseRecord.events]
    .reverse()
    .find((item) => item.payload?.dueAt);

  return event?.payload?.dueAt || null;
}

function latestActionCenterItems(caseRecord) {
  return Object.freeze(
    sortedUnique(
      caseRecord.events
        .map(
          (event) =>
            event.payload
              ?.actionCenterItemId,
        )
        .filter(Boolean),
    ),
  );
}

function latestSupplierReference(caseRecord) {
  const event = [...caseRecord.events]
    .reverse()
    .find(
      (item) =>
        item.payload?.supplierReference,
    );

  return (
    event?.payload?.supplierReference ||
    null
  );
}

function statusFlagsFromBuckets(buckets) {
  const states = new Set(
    buckets.map((bucket) => bucket.valueState),
  );

  return Object.freeze({
    hasFormalRequest: states.has(
      RECONCILIATION_VALUE_STATE
        .FORMALLY_DISPUTED_OR_REQUESTED,
    ),
    hasSupplierAcceptance: states.has(
      RECONCILIATION_VALUE_STATE
        .SUPPLIER_ACCEPTED_CREDIT,
    ),
    hasBankRecovery: states.has(
      RECONCILIATION_VALUE_STATE
        .CASH_RECOVERED_BANK_SUPPORTED,
    ),
    hasVerifiedPaymentPrevention:
      states.has(
        RECONCILIATION_VALUE_STATE
          .VERIFIED_PAYMENT_PREVENTED,
      ),
  });
}

export function projectRecoveryCase({
  caseRecord,
} = {}) {
  const normalizedCase =
    normalizeExistingCase(caseRecord);
  const valueBuckets =
    summarizeMovementBuckets(normalizedCase);
  const flags =
    statusFlagsFromBuckets(valueBuckets);
  const latestStatus =
    latestNonNullStatus(normalizedCase);

  return deepFreeze({
    caseId: normalizedCase.caseId,
    scope: normalizedCase.scope,
    opportunityId:
      normalizedCase.opportunity
        .opportunityId,
    recoveryAnalysisId:
      normalizedCase.opportunity
        .recoveryAnalysisId || null,
    supplierKey:
      normalizedCase.opportunity.supplierKey ||
      null,
    currency:
      normalizedCase.opportunity.currency,
    originalAmount:
      normalizedCase.opportunity.amount,
    originalValueState:
      normalizedCase.opportunity.valueState,
    status: latestStatus,
    isOpen:
      latestStatus !==
      RECOVERY_CASE_STATUS.RESOLVED,
    assignedReviewerPrincipalId:
      latestAssignment(normalizedCase),
    dueAt: latestDueDate(normalizedCase),
    actionCenterItemIds:
      latestActionCenterItems(normalizedCase),
    supplierReference:
      latestSupplierReference(normalizedCase),
    eventCount:
      normalizedCase.events.length,
    latestEventId:
      normalizedCase.events[
        normalizedCase.events.length - 1
      ]?.eventId || null,
    latestEventAt:
      normalizedCase.events[
        normalizedCase.events.length - 1
      ]?.occurredAt || null,
    valueBuckets,
    movementFlags: flags,
    caseFinancialTruth: {
      requestedFromSupplier:
        bucketAmount(
          valueBuckets,
          RECONCILIATION_VALUE_STATE
            .FORMALLY_DISPUTED_OR_REQUESTED,
          normalizedCase.opportunity.currency,
        ),
      supplierAcceptedCredit:
        bucketAmount(
          valueBuckets,
          RECONCILIATION_VALUE_STATE
            .SUPPLIER_ACCEPTED_CREDIT,
          normalizedCase.opportunity.currency,
        ),
      cashRecoveredBankSupported:
        bucketAmount(
          valueBuckets,
          RECONCILIATION_VALUE_STATE
            .CASH_RECOVERED_BANK_SUPPORTED,
          normalizedCase.opportunity.currency,
        ),
      verifiedPaymentPrevented:
        bucketAmount(
          valueBuckets,
          RECONCILIATION_VALUE_STATE
            .VERIFIED_PAYMENT_PREVENTED,
          normalizedCase.opportunity.currency,
        ),
    },
    limitations: Object.freeze([
      ...normalizedCase.opportunity.limitations,
      'Case status reflects human workflow state and append-only evidence events.',
      'Requested, accepted, recovered and prevented values are separate buckets and must not be summed as one saving.',
      'Supplier acceptance is not cash recovery.',
      'A prevented payment requires explicit external confirmation evidence.',
    ]),
  });
}

function bucketAmount(
  buckets,
  valueState,
  currency,
) {
  const bucket = buckets.find(
    (item) =>
      item.valueState === valueState &&
      item.currency === currency,
  );

  return bucket
    ? bucket.amount
    : moneySnapshot(0n, currency);
}

export function listRecoveryCases({
  cases = [],
  scope,
  supplierKey = null,
  status = null,
  assignedReviewerPrincipalId = null,
  openOnly = false,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  return Object.freeze(
    safeArray(cases)
      .map((caseRecord) => {
        const normalized =
          normalizeExistingCase(caseRecord);

        assertScopeIsolation(
          normalizedScope,
          normalized.scope,
          `recovery case ${normalized.caseId}`,
        );

        return projectRecoveryCase({
          caseRecord: normalized,
        });
      })
      .filter((projection) => {
        if (
          supplierKey &&
          projection.supplierKey !==
            supplierKey
        ) {
          return false;
        }

        if (
          status &&
          projection.status !== status
        ) {
          return false;
        }

        if (
          assignedReviewerPrincipalId &&
          projection
            .assignedReviewerPrincipalId !==
            assignedReviewerPrincipalId
        ) {
          return false;
        }

        if (openOnly && !projection.isOpen) {
          return false;
        }

        return true;
      })
      .sort((left, right) => {
        const statusOrder =
          String(left.status).localeCompare(
            String(right.status),
          );

        if (statusOrder !== 0) {
          return statusOrder;
        }

        return left.caseId.localeCompare(
          right.caseId,
        );
      }),
  );
}

function formatMinorPlain(amount) {
  const minor = BigInt(amount.amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const major = absolute / 100n;
  const cents = String(absolute % 100n).padStart(
    2,
    '0',
  );

  return `${negative ? '-' : ''}${amount.currency} ${major.toString()}.${cents}`;
}

function collectCaseEvidence(caseRecord) {
  const seen = new Set();
  const evidence = [];

  for (const reference of [
    ...safeArray(
      caseRecord.opportunity.evidence,
    ),
    ...caseRecord.events.flatMap(
      (event) =>
        event.evidenceReferences || [],
    ),
  ]) {
    const key = evidenceReferenceKey(reference);

    if (seen.has(key)) continue;

    seen.add(key);
    evidence.push(reference);
  }

  return Object.freeze(evidence);
}

function supplierLineForOpportunity(
  opportunity,
  language,
) {
  const amount = formatMinorPlain(
    opportunity.amount,
  );

  if (language === 'es') {
    return `Hemos identificado una diferencia por ${amount} relacionada con ${opportunity.type || 'una partida de conciliación'} y necesitamos su revisión.`;
  }

  if (language === 'ar') {
    return `حددنا فرقاً بقيمة ${amount} مرتبطاً بـ ${opportunity.type || 'بند تسوية'} ونحتاج إلى مراجعته من جانبكم.`;
  }

  return `We identified a discrepancy for ${amount} related to ${opportunity.type || 'a reconciliation item'} and need your review.`;
}

function evidenceLine(
  evidenceCount,
  language,
) {
  if (language === 'es') {
    return `Adjuntamos o referenciamos ${evidenceCount} elemento(s) de evidencia de nuestros registros locales para facilitar la conciliación.`;
  }

  if (language === 'ar') {
    return `نرفق أو نشير إلى ${evidenceCount} عنصر أدلة من سجلاتنا المحلية لدعم عملية التسوية.`;
  }

  return `We have attached or referenced ${evidenceCount} evidence item(s) from our local records to support reconciliation.`;
}

function supplierDraftSubject({
  companyProfile,
  opportunity,
  language,
}) {
  const company =
    optionalText(companyProfile?.name) ||
    'our company';
  const supplier =
    optionalText(opportunity.supplierKey) ||
    'your account';
  const amount = formatMinorPlain(
    opportunity.amount,
  );

  if (language === 'es') {
    return `Solicitud de conciliación: ${supplier} / ${amount}`;
  }

  if (language === 'ar') {
    return `طلب تسوية مورد: ${supplier} / ${amount}`;
  }

  return `Supplier reconciliation request from ${company}: ${supplier} / ${amount}`;
}

function supplierDraftBody({
  companyProfile,
  supplierContact,
  opportunity,
  evidenceCount,
  requestedAction,
  language,
}) {
  const company =
    optionalText(companyProfile?.name) ||
    'our company';
  const contactName =
    optionalText(supplierContact?.name) ||
    (language === 'es'
      ? 'equipo'
      : language === 'ar'
        ? 'الفريق'
        : 'team');
  const action =
    optionalText(requestedAction) ||
    'review this item and confirm the correct treatment';

  if (language === 'es') {
    return [
      `Hola ${contactName},`,
      '',
      `${supplierLineForOpportunity(opportunity, language)}`,
      `${evidenceLine(evidenceCount, language)}`,
      '',
      `Acción solicitada: ${action}.`,
      '',
      'Esta comunicación es una solicitud de revisión y conciliación. No representa aceptación automática, modificación contable, compensación, pago ni recuperación de efectivo.',
      '',
      `Atentamente,`,
      `${company}`,
    ].join('\n');
  }

  if (language === 'ar') {
    return [
      `مرحباً ${contactName}،`,
      '',
      `${supplierLineForOpportunity(opportunity, language)}`,
      `${evidenceLine(evidenceCount, language)}`,
      '',
      `الإجراء المطلوب: ${action}.`,
      '',
      'هذه الرسالة مسودة طلب مراجعة وتسوية فقط. ولا تمثل قبولاً تلقائياً أو تعديلاً محاسبياً أو مقاصة أو دفعة أو استرداداً نقدياً.',
      '',
      'مع التحية،',
      `${company}`,
    ].join('\n');
  }

  return [
    `Hello ${contactName},`,
    '',
    `${supplierLineForOpportunity(opportunity, language)}`,
    `${evidenceLine(evidenceCount, language)}`,
    '',
    `Requested action: ${action}.`,
    '',
    'This message is a reconciliation review request only. It is not automatic acceptance, an accounting mutation, a set-off, a payment instruction or recovered cash.',
    '',
    'Regards,',
    `${company}`,
  ].join('\n');
}

export function generateSupplierCommunicationDraft({
  scope,
  caseRecord,
  language = RECOVERY_COMMUNICATION_LANGUAGE.EN,
  companyProfile = {},
  supplierContact = {},
  requestedAction = null,
  channel = RECOVERY_CONTACT_CHANNEL.EMAIL_DRAFT,
  createdAt,
  actor,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedCase =
    normalizeExistingCase(caseRecord);

  assertScopeIsolation(
    normalizedScope,
    normalizedCase.scope,
    `recovery case ${normalizedCase.caseId}`,
  );

  const normalizedLanguage =
    normalizeLanguage(language);
  const normalizedChannel =
    normalizeCommunicationChannel(channel);
  const normalizedActor =
    normalizeActor(actor);
  const normalizedCreatedAt =
    normalizeIsoInstant(
      createdAt,
      'ERR_RECOVERY_COMMUNICATION_CREATED_AT_REQUIRED_OR_INVALID',
    );

  const evidence =
    collectCaseEvidence(normalizedCase);
  const subject = supplierDraftSubject({
    companyProfile,
    opportunity: normalizedCase.opportunity,
    language: normalizedLanguage,
  });
  const body = supplierDraftBody({
    companyProfile,
    supplierContact,
    opportunity: normalizedCase.opportunity,
    evidenceCount: evidence.length,
    requestedAction,
    language: normalizedLanguage,
  });
  const communicationDraftId =
    stableRecoveryId('RCOMMDRAFT', {
      scope: normalizedScope,
      caseId: normalizedCase.caseId,
      language: normalizedLanguage,
      channel: normalizedChannel,
      subject,
      body,
      createdAt: normalizedCreatedAt,
    });

  return deepFreeze({
    communicationDraftId,
    scope: normalizedScope,
    caseId: normalizedCase.caseId,
    channel: normalizedChannel,
    language: normalizedLanguage,
    subject,
    body,
    supplierContact: {
      name: optionalText(
        supplierContact?.name,
      ),
      email: optionalText(
        supplierContact?.email,
      ),
      supplierReference:
        optionalText(
          supplierContact
            ?.supplierReference,
        ),
    },
    createdAt: normalizedCreatedAt,
    createdByPrincipalId:
      normalizedActor.principalId,
    evidenceReferences: evidence,
    attachments: Object.freeze(
      evidence.map((reference) =>
        Object.freeze({
          evidenceId:
            reference.evidenceId,
          sourceId: reference.sourceId,
          filename: reference.filename,
          rowNumber: reference.rowNumber,
          lineId: reference.lineId,
          sourceRecordId:
            reference.sourceRecordId,
        }),
      ),
    ),
    deliveryState:
      'DRAFT_REQUIRES_HUMAN_SEND',
    limitations: Object.freeze([
      'This is a local draft only and is not transmitted by InvoiceGuard.',
      'Human review is required before sending supplier communications.',
      'No supplier approval, ERP mutation, payment instruction or recovered cash is implied.',
    ]),
  });
}

export function buildRecoveryEvidencePack({
  scope,
  caseRecord,
  opportunity = null,
  reconciliation = null,
  lines = [],
  includeCommunicationDrafts = true,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedCase =
    normalizeExistingCase(caseRecord);

  assertScopeIsolation(
    normalizedScope,
    normalizedCase.scope,
    `recovery case ${normalizedCase.caseId}`,
  );

  if (opportunity?.scope) {
    assertScopeIsolation(
      normalizedScope,
      opportunity.scope,
      `opportunity ${opportunity.opportunityId}`,
    );
  }

  if (reconciliation?.scope) {
    assertScopeIsolation(
      normalizedScope,
      reconciliation.scope,
      `reconciliation ${reconciliation.reconciliationId}`,
    );
  }

  for (const line of safeArray(lines)) {
    if (line?.scope) {
      assertScopeIsolation(
        normalizedScope,
        line.scope,
        `source line ${line.lineId}`,
      );
    }
  }

  const relatedLineIds = new Set([
    ...safeArray(
      normalizedCase.opportunity
        .relatedLineIds,
    ),
    ...safeArray(
      opportunity?.relatedLineIds,
    ),
  ]);
  const relatedExceptionIds = new Set([
    ...safeArray(
      normalizedCase.opportunity
        .relatedExceptionIds,
    ),
    ...safeArray(
      opportunity?.relatedExceptionIds,
    ),
  ]);
  const relatedMatchIds = new Set([
    ...safeArray(
      normalizedCase.opportunity
        .relatedMatchIds,
    ),
    ...safeArray(
      opportunity?.relatedMatchIds,
    ),
  ]);
  const evidence =
    collectCaseEvidence(normalizedCase);
  const caseProjection =
    projectRecoveryCase({
      caseRecord: normalizedCase,
    });

  const packId = stableRecoveryId(
    'REVIDPACK',
    {
      scope: normalizedScope,
      caseId: normalizedCase.caseId,
      latestEventId:
        caseProjection.latestEventId,
      evidenceKeys:
        evidence.map(evidenceReferenceKey),
    },
  );

  return deepFreeze({
    evidencePackId: packId,
    schemaVersion: '1.0.0',
    scope: normalizedScope,
    caseId: normalizedCase.caseId,
    title: normalizedCase.title,
    generatedFrom:
      'LOCAL_FINANCIAL_RECOVERY_CASE',
    caseProjection,
    opportunity:
      opportunity || normalizedCase.opportunity,
    sourceLines: Object.freeze(
      safeArray(lines)
        .filter((line) =>
          relatedLineIds.has(line.lineId),
        )
        .map((line) =>
          deepFreeze({
            lineId: line.lineId,
            sourceKind: line.sourceKind,
            lineKind: line.lineKind,
            sourceRecordId:
              line.sourceRecordId,
            normalizedReference:
              line.normalizedReference,
            documentDate: line.documentDate,
            postingDate: line.postingDate,
            valueDate: line.valueDate,
            dueDate: line.dueDate,
            amount: moneySnapshot(
              line.amountMinor,
              line.currency,
            ),
            supplierId: line.supplierId,
            supplierAccountId:
              line.supplierAccountId,
            legalEntityId:
              line.scope?.legalEntityId,
            evidence: line.evidence || null,
          }),
        ),
    ),
    reconciliationEvidence:
      reconciliation
        ? deepFreeze({
            reconciliationId:
              reconciliation.reconciliationId,
            matches: safeArray(
              reconciliation.matches,
            ).filter((match) =>
              relatedMatchIds.has(
                match.matchId,
              ),
            ),
            exceptions: safeArray(
              reconciliation.exceptions,
            ).filter((exception) =>
              relatedExceptionIds.has(
                exception.exceptionId,
              ),
            ),
            coverage:
              reconciliation.coverage || [],
            limitations:
              reconciliation.limitations || [],
          })
        : null,
    caseEvents: Object.freeze(
      normalizedCase.events.map((event) => ({
        eventId: event.eventId,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
        actorPrincipalId:
          event.actor.principalId,
        rationale: event.rationale,
        valueMovement:
          event.valueMovement,
        payload:
          includeCommunicationDrafts
            ? event.payload
            : {
                ...event.payload,
                communicationBody: null,
              },
        evidenceReferences:
          event.evidenceReferences,
      })),
    ),
    evidenceReferences: evidence,
    limitations: Object.freeze([
      'This pack is generated from local source references and workflow events.',
      'A source hash proves integrity, not independent source authenticity.',
      'The pack is not an ERP posting, supplier approval, bank instruction or legal demand.',
      'Values are separated by financial truth state and must not be collapsed into a single savings amount.',
    ]),
  });
}

export function buildRecoveryActionCenterDrafts({
  scope,
  caseRecord,
  opportunity = null,
  now,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedCase =
    normalizeExistingCase(caseRecord);

  assertScopeIsolation(
    normalizedScope,
    normalizedCase.scope,
    `recovery case ${normalizedCase.caseId}`,
  );

  const normalizedNow = normalizeIsoInstant(
    now,
    'ERR_RECOVERY_ACTION_CENTER_NOW_REQUIRED_OR_INVALID',
  );
  const projection =
    projectRecoveryCase({
      caseRecord: normalizedCase,
    });
  const sourceOpportunity =
    opportunity || normalizedCase.opportunity;
  const drafts = [];

  if (!projection.assignedReviewerPrincipalId) {
    drafts.push(
      actionDraft({
        scope: normalizedScope,
        caseId: normalizedCase.caseId,
        actionType:
          'ASSIGN_RECOVERY_REVIEWER',
        title:
          'Assign recovery case reviewer',
        description:
          'Assign a responsible reviewer before supplier or internal follow-up.',
        dueAt: null,
        createdAt: normalizedNow,
        subjectId:
          normalizedCase.caseId,
        supplierKey:
          projection.supplierKey,
        amount:
          sourceOpportunity.amount,
      }),
    );
  }

  if (
    projection.status ===
      RECOVERY_CASE_STATUS.OPEN ||
    projection.status ===
      RECOVERY_CASE_STATUS.ASSIGNED ||
    projection.status ===
      RECOVERY_CASE_STATUS
        .EVIDENCE_REQUESTED
  ) {
    drafts.push(
      actionDraft({
        scope: normalizedScope,
        caseId: normalizedCase.caseId,
        actionType:
          'REVIEW_RECOVERY_EVIDENCE',
        title:
          'Review recovery evidence',
        description:
          'Confirm whether the opportunity is ready for supplier contact, internal posting review or closure.',
        dueAt: projection.dueAt,
        createdAt: normalizedNow,
        subjectId:
          normalizedCase.caseId,
        supplierKey:
          projection.supplierKey,
        amount:
          sourceOpportunity.amount,
      }),
    );
  }

  if (
    projection.movementFlags
      .hasFormalRequest &&
    !projection.movementFlags
      .hasSupplierAcceptance &&
    !projection.movementFlags
      .hasBankRecovery
  ) {
    drafts.push(
      actionDraft({
        scope: normalizedScope,
        caseId: normalizedCase.caseId,
        actionType:
          'FOLLOW_UP_SUPPLIER_RESPONSE',
        title:
          'Follow up supplier response',
        description:
          'A formal recovery request exists but no supplier acceptance or recovery evidence has been recorded.',
        dueAt: projection.dueAt,
        createdAt: normalizedNow,
        subjectId:
          normalizedCase.caseId,
        supplierKey:
          projection.supplierKey,
        amount:
          projection
            .caseFinancialTruth
            .requestedFromSupplier,
      }),
    );
  }

  return Object.freeze(drafts);
}

function actionDraft({
  scope,
  caseId,
  actionType,
  title,
  description,
  dueAt,
  createdAt,
  subjectId,
  supplierKey,
  amount,
}) {
  return deepFreeze({
    actionDraftId: stableRecoveryId(
      'RACTIONDRAFT',
      {
        scope,
        caseId,
        actionType,
        createdAt,
      },
    ),
    scope,
    caseId,
    actionType,
    title,
    description,
    dueAt,
    createdAt,
    subjectType:
      'FINANCIAL_RECOVERY_CASE',
    subjectId,
    supplierKey,
    amount,
    actionCenterEffect:
      'DRAFT_ONLY_REQUIRES_TRUSTED_ACTION_CENTER_ADAPTER',
    limitations: Object.freeze([
      'This is a local ActionCenter draft, not a persisted task unless a trusted server-side adapter records it.',
      'No payment, ERP mutation or supplier communication is executed.',
    ]),
  });
}

export function buildValueLedgerEntryDrafts({
  scope,
  caseRecord,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedCase =
    normalizeExistingCase(caseRecord);

  assertScopeIsolation(
    normalizedScope,
    normalizedCase.scope,
    `recovery case ${normalizedCase.caseId}`,
  );

  return Object.freeze(
    aggregateMovements(normalizedCase)
      .filter((movement) => movement.amount)
      .map((movement) =>
        deepFreeze({
          valueLedgerDraftId:
            stableRecoveryId(
              'RLEDGERDRAFT',
              {
                scope: normalizedScope,
                caseId:
                  normalizedCase.caseId,
                movementId:
                  movement.valueMovementId,
              },
            ),
          scope: normalizedScope,
          caseId: normalizedCase.caseId,
          opportunityId:
            normalizedCase.opportunity
              .opportunityId,
          valueState:
            movement.valueState,
          movementType:
            movement.movementType,
          amount: movement.amount,
          occurredAt: movement.occurredAt,
          sourceEventId:
            movement.eventId,
          sourceMovementId:
            movement.valueMovementId,
          economicKey:
            normalizedCase.opportunity
              .economicKey,
          supplierKey:
            normalizedCase.opportunity
              .supplierKey,
          postingMode:
            'DRAFT_FOR_EXISTING_VALUE_TRUTH_LEDGER_ADAPTER',
          limitations: [
            'This draft is not persisted to the existing value ledger by this module.',
            'Ledger acceptance must be performed by the trusted Financial Truth / Value Truth adapter.',
            'The value state must remain separate from other buckets and must not be converted into realized savings without the required evidence.',
          ],
        }),
      ),
  );
}
