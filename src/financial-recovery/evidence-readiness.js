// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Evidence readiness and recovery deadline intelligence.
//
// A recovery claim is only as strong as the evidence chain behind it, and many
// recovery rights expire. This capability scores how ready each recovery
// opportunity/case is for a credible supplier claim, flags what is missing, and
// surfaces configurable recovery deadlines (statute/term windows) so finance
// teams act before the right lapses.
//
// It computes no legal determination. Deadline windows are explicit inputs; when
// absent, the item is reported as "deadline unknown", never silently assumed.

import {
  assertScopeIsolation,
  daysBetweenIso,
  moneySnapshot,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';

export const EVIDENCE_READINESS_LEVEL = Object.freeze({
  CLAIM_READY: 'CLAIM_READY',
  NEARLY_READY: 'NEARLY_READY',
  NEEDS_EVIDENCE: 'NEEDS_EVIDENCE',
  INSUFFICIENT: 'INSUFFICIENT',
});

export const EVIDENCE_REQUIREMENT = Object.freeze({
  SOURCE_DOCUMENT: 'SOURCE_DOCUMENT',
  INTEGRITY_HASH: 'INTEGRITY_HASH',
  SUPPLIER_STATEMENT_LINE: 'SUPPLIER_STATEMENT_LINE',
  PAYMENT_RECORD: 'PAYMENT_RECORD',
  BANK_SUPPORT: 'BANK_SUPPORT',
  PO_OR_RECEIPT: 'PO_OR_RECEIPT',
  CREDIT_NOTE: 'CREDIT_NOTE',
});

export const DEADLINE_STATE = Object.freeze({
  UNKNOWN: 'UNKNOWN',
  COMFORTABLE: 'COMFORTABLE',
  APPROACHING: 'APPROACHING',
  URGENT: 'URGENT',
  LAPSED: 'LAPSED',
});

// Which evidence requirements matter for each opportunity type. Deterministic
// and conservative: more support required for cash-impacting claims.
const REQUIREMENTS_BY_TYPE = Object.freeze({
  DUPLICATE_OR_EXCESS_PAYMENT: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.PAYMENT_RECORD,
    EVIDENCE_REQUIREMENT.BANK_SUPPORT,
    EVIDENCE_REQUIREMENT.INTEGRITY_HASH,
  ],
  PAYMENT_EXCEEDS_OBLIGATION: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.PAYMENT_RECORD,
    EVIDENCE_REQUIREMENT.BANK_SUPPORT,
  ],
  SUPPLIER_CREDIT_NOT_RECORDED: [
    EVIDENCE_REQUIREMENT.CREDIT_NOTE,
    EVIDENCE_REQUIREMENT.SUPPLIER_STATEMENT_LINE,
  ],
  CREDIT_NOT_APPLIED: [
    EVIDENCE_REQUIREMENT.CREDIT_NOTE,
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
  ],
  PO_AMOUNT_OVERBILLING: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.PO_OR_RECEIPT,
  ],
  RECEIPT_AMOUNT_OVERBILLING: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.PO_OR_RECEIPT,
  ],
  RECEIPT_QUANTITY_OVERBILLING: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.PO_OR_RECEIPT,
  ],
  DUPLICATE_AP_OBLIGATION: [
    EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
    EVIDENCE_REQUIREMENT.INTEGRITY_HASH,
  ],
});

const DEFAULT_REQUIREMENTS = Object.freeze([
  EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT,
]);

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function normalizeIsoDate(value, code) {
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  const parsed = Date.parse(text.length === 10 ? `${text}T00:00:00.000Z` : text);

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed).toISOString().slice(0, 10);
}

function evidenceKind(reference) {
  return String(
    reference.sourceKind || reference.evidenceKind || reference.lineKind || '',
  ).toUpperCase();
}

function satisfiesRequirement(requirement, evidence) {
  return safeArray(evidence).some((reference) => {
    const kind = evidenceKind(reference);

    switch (requirement) {
      case EVIDENCE_REQUIREMENT.INTEGRITY_HASH:
        return (
          reference.integrityHashPresent === true ||
          Boolean(reference.sourceSha256)
        );
      case EVIDENCE_REQUIREMENT.BANK_SUPPORT:
        return kind.includes('BANK') || kind.includes('SETTLEMENT');
      case EVIDENCE_REQUIREMENT.PAYMENT_RECORD:
        return kind.includes('PAYMENT') || kind.includes('REMITTANCE');
      case EVIDENCE_REQUIREMENT.SUPPLIER_STATEMENT_LINE:
        return kind.includes('STATEMENT');
      case EVIDENCE_REQUIREMENT.PO_OR_RECEIPT:
        return (
          kind.includes('PO') ||
          kind.includes('PURCHASE_ORDER') ||
          kind.includes('RECEIPT') ||
          kind.includes('GRN')
        );
      case EVIDENCE_REQUIREMENT.CREDIT_NOTE:
        return kind.includes('CREDIT');
      case EVIDENCE_REQUIREMENT.SOURCE_DOCUMENT:
      default:
        return Boolean(reference.sourceId || reference.evidenceId || reference.lineId);
    }
  });
}

function readinessLevel(satisfiedRatio, missingCritical) {
  if (missingCritical) {
    return satisfiedRatio >= 0.5
      ? EVIDENCE_READINESS_LEVEL.NEEDS_EVIDENCE
      : EVIDENCE_READINESS_LEVEL.INSUFFICIENT;
  }

  if (satisfiedRatio >= 1) return EVIDENCE_READINESS_LEVEL.CLAIM_READY;
  if (satisfiedRatio >= 0.75) return EVIDENCE_READINESS_LEVEL.NEARLY_READY;
  if (satisfiedRatio >= 0.5) return EVIDENCE_READINESS_LEVEL.NEEDS_EVIDENCE;

  return EVIDENCE_READINESS_LEVEL.INSUFFICIENT;
}

function deadlineState({ deadlineDate, asOfDate, urgentDays, approachingDays }) {
  if (!deadlineDate) {
    return { state: DEADLINE_STATE.UNKNOWN, daysRemaining: null };
  }

  const daysRemaining = daysBetweenIso(asOfDate, deadlineDate);

  if (daysRemaining < 0) {
    return { state: DEADLINE_STATE.LAPSED, daysRemaining };
  }

  if (daysRemaining <= urgentDays) {
    return { state: DEADLINE_STATE.URGENT, daysRemaining };
  }

  if (daysRemaining <= approachingDays) {
    return { state: DEADLINE_STATE.APPROACHING, daysRemaining };
  }

  return { state: DEADLINE_STATE.COMFORTABLE, daysRemaining };
}

function requirementsForType(type) {
  return REQUIREMENTS_BY_TYPE[String(type || '').toUpperCase()] || DEFAULT_REQUIREMENTS;
}

// Critical requirements are those whose absence should prevent a CLAIM_READY
// label even if most others are met (bank support for cash claims; credit note
// for credit claims).
const CRITICAL_REQUIREMENTS = new Set([
  EVIDENCE_REQUIREMENT.BANK_SUPPORT,
  EVIDENCE_REQUIREMENT.CREDIT_NOTE,
]);

export function assessOpportunityEvidenceReadiness({
  scope,
  opportunity,
  asOfDate,
  deadlineDate = null,
  urgentDays = 30,
  approachingDays = 90,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!opportunity?.opportunityId) {
    fail('ERR_EVIDENCE_READINESS_OPPORTUNITY_REQUIRED');
  }

  if (opportunity.scope) {
    assertScopeIsolation(
      normalizedScope,
      opportunity.scope,
      `opportunity ${opportunity.opportunityId}`,
    );
  }

  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_EVIDENCE_READINESS_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const normalizedDeadline = deadlineDate
    ? normalizeIsoDate(deadlineDate, 'ERR_EVIDENCE_READINESS_DEADLINE_INVALID')
    : null;
  const requirements = requirementsForType(opportunity.type);
  const evidence = safeArray(opportunity.evidence);
  const requirementResults = requirements.map((requirement) => {
    const satisfied = satisfiesRequirement(requirement, evidence);

    return deepFreeze({
      requirement,
      satisfied,
      critical: CRITICAL_REQUIREMENTS.has(requirement),
    });
  });
  const satisfiedCount = requirementResults.filter((result) => result.satisfied).length;
  const missingCritical = requirementResults.some(
    (result) => result.critical && !result.satisfied,
  );
  const ratio = requirements.length === 0 ? 1 : satisfiedCount / requirements.length;
  const level = readinessLevel(ratio, missingCritical);
  const deadline = deadlineState({
    deadlineDate: normalizedDeadline,
    asOfDate: normalizedAsOfDate,
    urgentDays,
    approachingDays,
  });

  return deepFreeze({
    evidenceReadinessId: stableRecoveryId('EVIDREADY', {
      scope: normalizedScope,
      opportunityId: opportunity.opportunityId,
      asOfDate: normalizedAsOfDate,
      deadlineDate: normalizedDeadline,
    }),
    scope: normalizedScope,
    opportunityId: opportunity.opportunityId,
    type: opportunity.type,
    supplierKey: optionalText(opportunity.supplierKey),
    currency: optionalText(opportunity.currency),
    amount: opportunity.amount || null,
    asOfDate: normalizedAsOfDate,
    readinessLevel: level,
    satisfiedRequirementCount: satisfiedCount,
    totalRequirementCount: requirements.length,
    requirementResults: Object.freeze(requirementResults),
    missingRequirements: Object.freeze(
      requirementResults
        .filter((result) => !result.satisfied)
        .map((result) => result.requirement),
    ),
    deadlineDate: normalizedDeadline,
    deadlineState: deadline.state,
    deadlineDaysRemaining: deadline.daysRemaining,
    priorityHint:
      deadline.state === DEADLINE_STATE.URGENT ||
      deadline.state === DEADLINE_STATE.LAPSED
        ? 'HIGH'
        : level === EVIDENCE_READINESS_LEVEL.CLAIM_READY
          ? 'ACT_NOW_EVIDENCE_READY'
          : 'MEDIUM',
    limitations: Object.freeze([
      'Readiness reflects presence of represented evidence kinds, not independent authentication.',
      'Deadline windows are explicit inputs; an unknown deadline is never assumed to be comfortable.',
      'This assessment is decision support and makes no legal determination.',
      'A bank-support requirement is satisfied by a referenced settlement record, which proves integrity, not entitlement.',
    ]),
  });
}

export function buildRecoveryEvidenceReadinessBoard({
  scope,
  session,
  deadlinesByOpportunityId = {},
  asOfDate,
  urgentDays = 30,
  approachingDays = 90,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!session?.sessionId) {
    fail('ERR_EVIDENCE_READINESS_SESSION_REQUIRED');
  }

  assertScopeIsolation(normalizedScope, session.scope, `session ${session.sessionId}`);

  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate || session.asOfDate,
    'ERR_EVIDENCE_READINESS_BOARD_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const opportunities = safeArray(session.recoveryAnalysis?.opportunities).filter(
    (opportunity) => opportunity.includedInTotals === true,
  );
  const assessments = opportunities.map((opportunity) =>
    assessOpportunityEvidenceReadiness({
      scope: normalizedScope,
      opportunity,
      asOfDate: normalizedAsOfDate,
      deadlineDate: deadlinesByOpportunityId[opportunity.opportunityId] || null,
      urgentDays,
      approachingDays,
    }),
  );

  const byLevel = assessments.reduce((counts, assessment) => {
    counts[assessment.readinessLevel] = (counts[assessment.readinessLevel] || 0) + 1;

    return counts;
  }, {});
  const claimReadyByCurrency = new Map();

  for (const assessment of assessments) {
    if (assessment.readinessLevel !== EVIDENCE_READINESS_LEVEL.CLAIM_READY) continue;
    if (!assessment.amount?.currency) continue;

    const current = claimReadyByCurrency.get(assessment.amount.currency) || 0n;

    claimReadyByCurrency.set(
      assessment.amount.currency,
      current + BigInt(assessment.amount.amountMinor),
    );
  }

  const urgent = assessments
    .filter(
      (assessment) =>
        assessment.deadlineState === DEADLINE_STATE.URGENT ||
        assessment.deadlineState === DEADLINE_STATE.LAPSED,
    )
    .sort(
      (left, right) =>
        (left.deadlineDaysRemaining ?? 0) - (right.deadlineDaysRemaining ?? 0),
    );

  return deepFreeze({
    readinessBoardId: stableRecoveryId('EVIDBOARD', {
      scope: normalizedScope,
      sessionId: session.sessionId,
      asOfDate: normalizedAsOfDate,
    }),
    scope: normalizedScope,
    sessionId: session.sessionId,
    asOfDate: normalizedAsOfDate,
    assessments: Object.freeze(
      assessments.sort((left, right) => {
        const order = {
          CLAIM_READY: 0,
          NEARLY_READY: 1,
          NEEDS_EVIDENCE: 2,
          INSUFFICIENT: 3,
        };

        return (
          (order[left.readinessLevel] ?? 9) - (order[right.readinessLevel] ?? 9) ||
          left.opportunityId.localeCompare(right.opportunityId)
        );
      }),
    ),
    levelCounts: deepFreeze(byLevel),
    claimReadyValueByCurrency: Object.freeze(
      [...claimReadyByCurrency.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([currency, amountMinor]) => moneySnapshot(amountMinor, currency)),
    ),
    urgentDeadlineItems: Object.freeze(urgent),
    limitations: Object.freeze([
      'Claim-ready value is evidence-supported recoverable potential, not recovered cash.',
      'Deadlines are explicit inputs; opportunities without a supplied deadline show as unknown.',
      'No legal determination is made; confirm claim windows with the applicable terms and rules.',
    ]),
  });
}
