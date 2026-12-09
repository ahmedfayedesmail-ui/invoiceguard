// InvoiceGuard Action & Orchestration Layer — Human- & Legal-Gated Workflow State Machine
// Strictly separates Legal Approval, Financial Verification, Human Approval, Claim Submission,
// Counterparty Acknowledgment, and Bank-Confirmed Realized Cash. Any legal bypass fails closed.
// Cycle 2.2.1 Track F: Encapsulates internal action state and returns frozen snapshots rather than
// mutable references.

import { FINANCIAL_VALUE_STATE, IDENTITY_ASSURANCE_LEVEL, LEGAL_APPROVAL_STATE, normalizeCurrency } from '../platform/contracts.js';

export const ACTION_STATUS = Object.freeze({
  PROPOSED: 'PROPOSED',
  BLOCKED_PENDING_LEGAL_DECISION: 'BLOCKED_PENDING_LEGAL_DECISION',
  APPROVED_BY_HUMAN: 'APPROVED_BY_HUMAN',
  REJECTED_BY_HUMAN: 'REJECTED_BY_HUMAN',
  SUBMITTED_CLAIM: 'SUBMITTED_CLAIM',
  ACKNOWLEDGED_BY_COUNTERPARTY: 'ACKNOWLEDGED_BY_COUNTERPARTY',
  EXECUTED_LOCALLY: 'EXECUTED_LOCALLY',
});

const LEGAL_DEPENDENT_ACTION_TYPES = new Set([
  'ISSUE_LEY3_CLAIM_DOSSIER',
  'FORMAL_STATUTORY_DEMAND',
  'LEGAL_COLLECTION_FILING',
]);

function freezeActionSnapshot(act) {
  if (!act) return null;
  return Object.freeze({
    ...act,
    unresolvedBlockingDecisions: Object.freeze([...(act.unresolvedBlockingDecisions || [])]),
    approvalAudit: act.approvalAudit ? Object.freeze({ ...act.approvalAudit }) : null,
    submissionAudit: act.submissionAudit ? Object.freeze({ ...act.submissionAudit }) : null,
    acknowledgmentAudit: act.acknowledgmentAudit ? Object.freeze({ ...act.acknowledgmentAudit }) : null,
    history: Object.freeze((act.history || []).map((h) => (h ? Object.freeze({ ...h }) : h))),
  });
}

function isActionLegallyBlocked(act) {
  if (!act) return true;
  if (act.legalSignOffStatus === LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION) return true;
  if (Array.isArray(act.unresolvedBlockingDecisions) && act.unresolvedBlockingDecisions.length > 0) return true;
  if (
    LEGAL_DEPENDENT_ACTION_TYPES.has(act.actionType) &&
    act.legalSignOffStatus !== LEGAL_APPROVAL_STATE.LEGAL_COUNSEL_CLEARED
  ) {
    return true;
  }
  return false;
}

function assertActionNotLegallyBlocked(act, operation) {
  if (isActionLegallyBlocked(act)) {
    const unresolved = (act.unresolvedBlockingDecisions || []).join(', ') || 'UNSPECIFIED_LEGAL_DECISION';
    const err = new Error(
      `ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION: Cannot ${operation} action "${act.actionId}" while legal decisions [${unresolved}] remain unresolved (${act.legalSignOffStatus || 'NOT_CLEARED'})`
    );
    err.code = 'ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION';
    err.unresolvedBlockingDecisions = [...(act.unresolvedBlockingDecisions || [])];
    throw err;
  }
}

export const PRE_DISBURSEMENT_CONTROL_OUTCOME = Object.freeze({
  HOLD_FOR_HUMAN_REVIEW: 'HOLD_FOR_HUMAN_REVIEW',
  ADDITIONAL_EVIDENCE_REQUIRED: 'ADDITIONAL_EVIDENCE_REQUIRED',
  APPROVAL_REVIEW_REQUIRED: 'APPROVAL_REVIEW_REQUIRED',
  NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA: 'NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA',
});

export const CONTROL_REVIEW_DECISION = Object.freeze({
  APPROVE_HOLD: 'APPROVE_HOLD',
  RELEASE_WITH_JUSTIFICATION: 'RELEASE_WITH_JUSTIFICATION',
  REQUEST_EVIDENCE: 'REQUEST_EVIDENCE',
  ESCALATE_APPROVAL: 'ESCALATE_APPROVAL',
});

export class ActionCenter {
  #brand = true;
  #actions = new Map();
  #overAllocationExceptions = new Map();
  #exceptionsByActionId = new Map();
  #preDisbursementControls = new Map();
  #tenantId = null;
  #legalEntityId = null;

  static isTrustedInstance(obj) {
    return Boolean(obj && typeof obj === 'object' && #brand in obj);
  }

  constructor(initialActions = [], { tenantId = null, legalEntityId = null } = {}) {
    this.#tenantId = tenantId ? String(tenantId).trim() : null;
    this.#legalEntityId = legalEntityId ? String(legalEntityId).trim() : null;
    for (const a of initialActions) {
      if (a && a.actionId) {
        this.#actions.set(a.actionId, {
          ...a,
          unresolvedBlockingDecisions: [...(a.unresolvedBlockingDecisions || [])],
          approvalAudit: a.approvalAudit ? { ...a.approvalAudit } : null,
          submissionAudit: a.submissionAudit ? { ...a.submissionAudit } : null,
          acknowledgmentAudit: a.acknowledgmentAudit ? { ...a.acknowledgmentAudit } : null,
          history: Array.isArray(a.history) ? a.history.map((h) => Object.freeze({ ...h })) : [],
        });
      }
    }
  }

  get tenantId() {
    return this.#tenantId;
  }

  get legalEntityId() {
    return this.#legalEntityId;
  }

  /**
   * Returns a safe read-only snapshot Map of frozen action clones.
   * Mutating the returned Map or attempting to mutate entries never alters internal state.
   */
  get actions() {
    const snap = new Map();
    for (const [k, v] of this.#actions.entries()) {
      snap.set(k, freezeActionSnapshot(v));
    }
    return snap;
  }

  getAction(actionId) {
    const act = this.#actions.get(actionId);
    return freezeActionSnapshot(act);
  }

  setTenantScope({ tenantId = null, legalEntityId = null } = {}) {
    if (tenantId) this.#tenantId = String(tenantId).trim();
    if (legalEntityId) this.#legalEntityId = String(legalEntityId).trim();
  }

  syncFromDecisions(decisions = [], tenantContext = null) {
    if (tenantContext) {
      this.setTenantScope({
        tenantId: tenantContext.tenantId,
        legalEntityId: tenantContext.legalEntityId,
      });
    }
    for (const d of decisions) {
      if (d.sourceKind !== 'FINANCIAL_FINDING' && d.urgency === 'PROCESS_IMPROVEMENT') continue;
      const actionId = `ACT-${d.decisionId}`;
      if (this.#actions.has(actionId)) continue;

      const unresolvedBlockingDecisions = Array.isArray(d.unresolvedBlockingDecisions)
        ? [...d.unresolvedBlockingDecisions]
        : [];
      const legalSignOffStatus = d.legalSignOffStatus || null;
      const isLegalDependent =
        LEGAL_DEPENDENT_ACTION_TYPES.has(d.actionType) ||
        legalSignOffStatus === LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION ||
        unresolvedBlockingDecisions.length > 0;
      const blocked =
        isLegalDependent &&
        (legalSignOffStatus !== LEGAL_APPROVAL_STATE.LEGAL_COUNSEL_CLEARED || unresolvedBlockingDecisions.length > 0);

      const now = new Date().toISOString();
      this.#actions.set(actionId, {
        actionId,
        tenantId: d.tenantId || this.#tenantId || null,
        legalEntityId: d.legalEntityId || this.#legalEntityId || null,
        decisionId: d.decisionId,
        findingId: d.linkedFindingId,
        actionType: d.actionType,
        processDomain: d.processDomain,
        direction: d.direction,
        title: d.title,
        recommendedAction: d.recommendedAction,
        expectedImpactFormatted: d.expectedImpactFormatted,
        expectedImpactMinor: d.expectedImpactMinor,
        currency: d.currency,
        financialLifecycleState: d.financialState || FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
        targetFinancialStateOnCompletion:
          d.direction === 'LOSS_PREVENTION'
            ? FINANCIAL_VALUE_STATE.PREVENTED_LOSS
            : FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        status: blocked ? ACTION_STATUS.BLOCKED_PENDING_LEGAL_DECISION : ACTION_STATUS.PROPOSED,
        requiresHumanApproval: true,
        requiresLegalClearance: isLegalDependent,
        legalSignOffStatus,
        unresolvedBlockingDecisions,
        evidenceHash: d.evidenceHash,
        approvalAudit: null,
        submissionAudit: null,
        acknowledgmentAudit: null,
        createdAt: now,
        history: [
          Object.freeze({
            ts: now,
            event: blocked ? 'ACTION_BLOCKED_PENDING_LEGAL_DECISION' : 'ACTION_PROPOSED',
            unresolvedBlockingDecisions: Object.freeze([...unresolvedBlockingDecisions]),
          }),
        ],
      });
    }
    return this.list();
  }

  approveAction(actionId, { actorName, actorRole = 'FINANCE_CONTROLLER', rationale = '' } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    assertActionNotLegallyBlocked(act, 'approve');
    if (act.status !== ACTION_STATUS.PROPOSED) {
      const err = new Error(`ERR_INVALID_ACTION_TRANSITION: Cannot approve action in status "${act.status}"`);
      err.code = 'ERR_INVALID_ACTION_TRANSITION';
      throw err;
    }
    if (!actorName || !String(actorName).trim()) {
      const err = new Error('ERR_HUMAN_APPROVER_IDENTITY_REQUIRED');
      err.code = 'ERR_HUMAN_APPROVER_IDENTITY_REQUIRED';
      throw err;
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.APPROVED_BY_HUMAN;
    act.financialLifecycleState = FINANCIAL_VALUE_STATE.APPROVED_FOR_ACTION;
    act.approvalAudit = {
      actorName: String(actorName).trim(),
      actorRole: String(actorRole).trim(),
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      rationale: String(rationale || '').trim() || 'Reviewed supporting evidence envelope and approved.',
      approvedAt: ts,
    };
    act.history.push(Object.freeze({ ts, event: 'APPROVED_BY_HUMAN', actorName: act.approvalAudit.actorName }));
    return freezeActionSnapshot(act);
  }

  rejectAction(actionId, { actorName, rationale = 'Marked false positive / waived by business owner' } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    if (!actorName || !String(actorName).trim()) {
      const err = new Error('ERR_HUMAN_APPROVER_IDENTITY_REQUIRED');
      err.code = 'ERR_HUMAN_APPROVER_IDENTITY_REQUIRED';
      throw err;
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.REJECTED_BY_HUMAN;
    act.approvalAudit = {
      actorName: String(actorName).trim(),
      rationale: String(rationale).trim(),
      rejectedAt: ts,
    };
    act.history.push(Object.freeze({ ts, event: 'REJECTED_BY_HUMAN', actorName: act.approvalAudit.actorName }));
    return freezeActionSnapshot(act);
  }

  recordClaimSubmission(actionId, { actorName, submissionRef = '', channel = 'MANUAL_EXTERNAL_NOTICE' } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    assertActionNotLegallyBlocked(act, 'submit');
    if (act.status !== ACTION_STATUS.APPROVED_BY_HUMAN) {
      const err = new Error('ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_SUBMISSION');
      err.code = 'ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_SUBMISSION';
      throw err;
    }
    if (!submissionRef || !String(submissionRef).trim()) {
      const err = new Error('ERR_SUBMISSION_REFERENCE_REQUIRED');
      err.code = 'ERR_SUBMISSION_REFERENCE_REQUIRED';
      throw err;
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.SUBMITTED_CLAIM;
    act.financialLifecycleState = FINANCIAL_VALUE_STATE.SUBMITTED_CLAIM;
    act.submissionAudit = {
      actorName: String(actorName || act.approvalAudit.actorName).trim(),
      submissionRef: String(submissionRef).trim(),
      channel: String(channel).trim(),
      submittedAt: ts,
    };
    act.history.push(Object.freeze({ ts, event: 'SUBMITTED_CLAIM', submissionRef: act.submissionAudit.submissionRef }));
    return freezeActionSnapshot(act);
  }

  recordCounterpartyAcknowledgment(actionId, { actorName, acknowledgmentRef = '', acknowledgedMinor = null } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    assertActionNotLegallyBlocked(act, 'acknowledge');
    if (act.status !== ACTION_STATUS.SUBMITTED_CLAIM) {
      const err = new Error('ERR_CLAIM_SUBMISSION_REQUIRED_BEFORE_ACKNOWLEDGMENT');
      err.code = 'ERR_CLAIM_SUBMISSION_REQUIRED_BEFORE_ACKNOWLEDGMENT';
      throw err;
    }
    if (!acknowledgmentRef || !String(acknowledgmentRef).trim()) {
      const err = new Error('ERR_ACKNOWLEDGMENT_REFERENCE_REQUIRED');
      err.code = 'ERR_ACKNOWLEDGMENT_REFERENCE_REQUIRED';
      throw err;
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.ACKNOWLEDGED_BY_COUNTERPARTY;
    act.financialLifecycleState = FINANCIAL_VALUE_STATE.ACKNOWLEDGED_AMOUNT;
    act.acknowledgmentAudit = {
      actorName: String(actorName || act.approvalAudit?.actorName || 'finance_controller').trim(),
      acknowledgmentRef: String(acknowledgmentRef).trim(),
      acknowledgedMinor: acknowledgedMinor !== null ? BigInt(acknowledgedMinor).toString() : act.expectedImpactMinor,
      acknowledgedAt: ts,
    };
    act.history.push(Object.freeze({ ts, event: 'ACKNOWLEDGED_BY_COUNTERPARTY', acknowledgmentRef: act.acknowledgmentAudit.acknowledgmentRef }));
    return freezeActionSnapshot(act);
  }

  markExecuted(actionId, { actorName, executionRef = '' } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    assertActionNotLegallyBlocked(act, 'execute');
    const allowedStatuses = new Set([
      ACTION_STATUS.APPROVED_BY_HUMAN,
      ACTION_STATUS.SUBMITTED_CLAIM,
      ACTION_STATUS.ACKNOWLEDGED_BY_COUNTERPARTY,
    ]);
    if (!allowedStatuses.has(act.status)) {
      const err = new Error('ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_EXECUTION: Cannot execute unapproved or blocked action');
      err.code = 'ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_EXECUTION';
      throw err;
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.EXECUTED_LOCALLY;
    act.executionRef = String(executionRef || 'LOCAL_DOSSIER_OR_HOLD_LOGGED');
    act.history.push(Object.freeze({
      ts,
      event: 'EXECUTED_LOCALLY',
      actorName: String(actorName || act.approvalAudit?.actorName || 'finance_controller'),
      executionRef: act.executionRef,
    }));
    return freezeActionSnapshot(act);
  }

  verifyActionAuthority(actionId, { tenantId = null, legalEntityId = null, findingId = null, requireExecution = true } = {}) {
    const act = this.#actions.get(actionId);
    if (!act) {
      const err = new Error(`ERR_UNTRUSTED_OR_FORGED_ACTION: Action "${actionId}" does not exist in authoritative ActionCenter.`);
      err.code = 'ERR_UNTRUSTED_OR_FORGED_ACTION';
      throw err;
    }
    assertActionNotLegallyBlocked(act, 'verify');

    const expectedTenant = tenantId || this.#tenantId;
    if (expectedTenant && act.tenantId && String(act.tenantId) !== String(expectedTenant)) {
      const err = new Error(`ERR_ACTION_TENANT_MISMATCH: Action "${actionId}" belongs to tenant "${act.tenantId}", expected "${expectedTenant}".`);
      err.code = 'ERR_ACTION_TENANT_MISMATCH';
      throw err;
    }
    const expectedEntity = legalEntityId || this.#legalEntityId;
    if (expectedEntity && act.legalEntityId && String(act.legalEntityId) !== String(expectedEntity)) {
      const err = new Error(`ERR_ACTION_ENTITY_MISMATCH: Action "${actionId}" belongs to entity "${act.legalEntityId}", expected "${expectedEntity}".`);
      err.code = 'ERR_ACTION_ENTITY_MISMATCH';
      throw err;
    }
    if (findingId && act.findingId && String(act.findingId) !== String(findingId)) {
      const err = new Error(`ERR_ACTION_FINDING_MISMATCH: Action "${actionId}" is bound to finding "${act.findingId}", not "${findingId}".`);
      err.code = 'ERR_ACTION_FINDING_MISMATCH';
      throw err;
    }
    if (requireExecution) {
      if (act.status !== ACTION_STATUS.EXECUTED_LOCALLY) {
        const err = new Error(`ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION: Action "${actionId}" is in status "${act.status}", expected EXECUTED_LOCALLY.`);
        err.code = 'ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION';
        throw err;
      }
    }
    if (act.requiresHumanApproval && (!act.approvalAudit || !act.approvalAudit.actorName || !act.approvalAudit.approvedAt)) {
      const err = new Error(`ERR_HUMAN_APPROVAL_AUDIT_MISSING: Action "${actionId}" lacks valid human approval audit.`);
      err.code = 'ERR_HUMAN_APPROVAL_AUDIT_MISSING';
      throw err;
    }
    if (requireExecution) {
      const hist = Array.isArray(act.history) ? act.history : [];
      const approvedIdx = hist.findIndex((h) => h && h.event === 'APPROVED_BY_HUMAN');
      const executedIdx = hist.findIndex((h) => h && h.event === 'EXECUTED_LOCALLY');
      if (approvedIdx < 0 || executedIdx < 0 || executedIdx < approvedIdx) {
        const err = new Error(`ERR_IMMUTABLE_EXECUTION_HISTORY_INVALID: Action "${actionId}" lacks a valid APPROVED_BY_HUMAN -> EXECUTED_LOCALLY history.`);
        err.code = 'ERR_IMMUTABLE_EXECUTION_HISTORY_INVALID';
        throw err;
      }
    }
    return freezeActionSnapshot(act);
  }

  grantOverAllocationException({
    actionId,
    additionalAuthorizedMinor,
    currency = null,
    reason,
    approverName,
    approverRole = 'FINANCE_CONTROLLER',
    authorizationContext = null,
    expiresAt = null,
  }) {
    const act = this.#actions.get(actionId);
    if (!act) {
      const err = new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
      err.code = 'ERR_UNKNOWN_ACTION';
      throw err;
    }
    assertActionNotLegallyBlocked(act, 'grant over-allocation exception for');
    if (
      act.status !== ACTION_STATUS.APPROVED_BY_HUMAN &&
      act.status !== ACTION_STATUS.SUBMITTED_CLAIM &&
      act.status !== ACTION_STATUS.ACKNOWLEDGED_BY_COUNTERPARTY &&
      act.status !== ACTION_STATUS.EXECUTED_LOCALLY
    ) {
      const err = new Error(`ERR_HUMAN_APPROVAL_REQUIRED_FOR_EXCEPTION: Action "${actionId}" is in status "${act.status}".`);
      err.code = 'ERR_HUMAN_APPROVAL_REQUIRED_FOR_EXCEPTION';
      throw err;
    }
    if (!approverName || !String(approverName).trim()) {
      const err = new Error('ERR_EXCEPTION_APPROVER_REQUIRED');
      err.code = 'ERR_EXCEPTION_APPROVER_REQUIRED';
      throw err;
    }
    const ALLOWED_EXCEPTION_ROLES = new Set(['FINANCE_CONTROLLER', 'CFO', 'TREASURY_DIRECTOR', 'LEGAL_COUNSEL']);
    const cleanRole = String(approverRole || '').trim().toUpperCase();
    if (!ALLOWED_EXCEPTION_ROLES.has(cleanRole)) {
      const err = new Error(
        `ERR_UNAUTHORIZED_EXCEPTION_APPROVER: Role "${approverRole}" is not authorized to grant over-allocation exceptions.`
      );
      err.code = 'ERR_UNAUTHORIZED_EXCEPTION_APPROVER';
      throw err;
    }
    const cleanApprover = String(approverName).trim();
    if (act.approvalAudit?.actorName && act.approvalAudit.actorName.trim().toLowerCase() === cleanApprover.toLowerCase()) {
      const err = new Error(
        `ERR_SELF_APPROVAL_FORBIDDEN: Separation of duties prevents "${cleanApprover}" from approving an over-allocation exception on their own approved action.`
      );
      err.code = 'ERR_SELF_APPROVAL_FORBIDDEN';
      throw err;
    }
    let identityAssurance = IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED;
    let authenticatedIdentity = false;
    if (authorizationContext && typeof authorizationContext === 'object') {
      if (authorizationContext.identityAssurance === IDENTITY_ASSURANCE_LEVEL.WEBAUTHN_HARDWARE_ASSERTED) {
        const err = new Error(
          'ERR_WEBAUTHN_ASSERTION_VERIFICATION_UNAVAILABLE: Hardware-backed WebAuthn verification is not established without a verified assertion.'
        );
        err.code = 'ERR_WEBAUTHN_ASSERTION_VERIFICATION_UNAVAILABLE';
        throw err;
      }
      if (authorizationContext.authenticated === true && authorizationContext.sessionId && String(authorizationContext.sessionId).trim()) {
        identityAssurance = IDENTITY_ASSURANCE_LEVEL.SERVER_AUTHENTICATED_ACTOR;
        authenticatedIdentity = true;
      }
    }
    if (!reason || !String(reason).trim()) {
      const err = new Error('ERR_EXCEPTION_REASON_REQUIRED');
      err.code = 'ERR_EXCEPTION_REASON_REQUIRED';
      throw err;
    }
    if (typeof additionalAuthorizedMinor === 'number' && !Number.isInteger(additionalAuthorizedMinor)) {
      const err = new Error('ERR_FLOAT_EXCEPTION_AMOUNT_FORBIDDEN');
      err.code = 'ERR_FLOAT_EXCEPTION_AMOUNT_FORBIDDEN';
      throw err;
    }
    const addMinor = BigInt(additionalAuthorizedMinor ?? 0);
    if (addMinor <= 0n) {
      const err = new Error('ERR_INVALID_EXCEPTION_AMOUNT: additionalAuthorizedMinor must be positive.');
      err.code = 'ERR_INVALID_EXCEPTION_AMOUNT';
      throw err;
    }
    const cleanCur = normalizeCurrency(currency || act.currency || 'EUR');
    if (act.currency && normalizeCurrency(act.currency) !== cleanCur) {
      const err = new Error(`ERR_EXCEPTION_CURRENCY_MISMATCH: Action currency "${act.currency}", exception "${cleanCur}".`);
      err.code = 'ERR_EXCEPTION_CURRENCY_MISMATCH';
      throw err;
    }
    if (expiresAt !== null && expiresAt !== undefined) {
      const expMs = Date.parse(String(expiresAt));
      if (!Number.isFinite(expMs)) {
        const err = new Error('ERR_INVALID_EXCEPTION_EXPIRY');
        err.code = 'ERR_INVALID_EXCEPTION_EXPIRY';
        throw err;
      }
    }

    const existing = this.#exceptionsByActionId.get(actionId) || [];
    const seq = existing.length + 1;
    const exceptionId = `EXC-${actionId}-${String(seq).padStart(3, '0')}`;
    const approvedAt = new Date().toISOString();
    const record = {
      exceptionId,
      actionId: act.actionId,
      findingId: act.findingId ?? null,
      tenantId: act.tenantId || this.#tenantId || null,
      legalEntityId: act.legalEntityId || this.#legalEntityId || null,
      originalSupportedMinor: String(act.expectedImpactMinor || '0'),
      additionalAuthorizedMinor: addMinor.toString(),
      currency: cleanCur,
      reason: String(reason).trim(),
      approverName: cleanApprover,
      approverRole: cleanRole,
      identityAssurance,
      authenticatedIdentity,
      approvedAt,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      status: 'ACTIVE',
      revokedAt: null,
      revokedBy: null,
      revocationReason: null,
    };

    this.#overAllocationExceptions.set(exceptionId, record);
    this.#exceptionsByActionId.set(actionId, [...existing, record]);
    act.history.push(
      Object.freeze({
        ts: approvedAt,
        event: 'OVER_ALLOCATION_EXCEPTION_GRANTED',
        exceptionId,
        approverName: record.approverName,
        approverRole: record.approverRole,
        additionalAuthorizedMinor: record.additionalAuthorizedMinor,
        currency: cleanCur,
        reason: record.reason,
      })
    );
    return Object.freeze({ ...record });
  }

  revokeOverAllocationException({ actionId, exceptionId, actorName, reason }) {
    const rec = this.#overAllocationExceptions.get(exceptionId);
    if (!rec || (actionId && rec.actionId !== actionId)) {
      const err = new Error(`ERR_UNKNOWN_OVER_ALLOCATION_EXCEPTION("${exceptionId}")`);
      err.code = 'ERR_UNKNOWN_OVER_ALLOCATION_EXCEPTION';
      throw err;
    }
    if (rec.status !== 'ACTIVE') {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_NOT_ACTIVE("${exceptionId}")`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_NOT_ACTIVE';
      throw err;
    }
    if (!actorName || !String(actorName).trim()) {
      const err = new Error('ERR_EXCEPTION_REVOCATION_ACTOR_REQUIRED');
      err.code = 'ERR_EXCEPTION_REVOCATION_ACTOR_REQUIRED';
      throw err;
    }
    if (!reason || !String(reason).trim()) {
      const err = new Error('ERR_EXCEPTION_REVOCATION_REASON_REQUIRED');
      err.code = 'ERR_EXCEPTION_REVOCATION_REASON_REQUIRED';
      throw err;
    }
    const revokedAt = new Date().toISOString();
    const updated = {
      ...rec,
      status: 'REVOKED',
      revokedAt,
      revokedBy: String(actorName).trim(),
      revocationReason: String(reason).trim(),
    };
    this.#overAllocationExceptions.set(exceptionId, updated);
    const list = (this.#exceptionsByActionId.get(rec.actionId) || []).map((e) =>
      e.exceptionId === exceptionId ? updated : e
    );
    this.#exceptionsByActionId.set(rec.actionId, list);
    const act = this.#actions.get(rec.actionId);
    if (act) {
      act.history.push(
        Object.freeze({
          ts: revokedAt,
          event: 'OVER_ALLOCATION_EXCEPTION_REVOKED',
          exceptionId,
          actorName: updated.revokedBy,
          reason: updated.revocationReason,
        })
      );
    }
    return Object.freeze({ ...updated });
  }

  verifyOverAllocationException({
    actionId,
    exceptionId,
    requestedTotalMinor,
    currency,
    tenantId = null,
    legalEntityId = null,
    nowIso = new Date().toISOString(),
  }) {
    if (!exceptionId || typeof exceptionId !== 'string') {
      const err = new Error(
        'ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION: A valid exceptionId granted by ActionCenter is required.'
      );
      err.code = 'ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION';
      throw err;
    }
    const rec = this.#overAllocationExceptions.get(exceptionId);
    if (!rec) {
      const err = new Error(
        `ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION: Exception "${exceptionId}" does not exist in authoritative ActionCenter.`
      );
      err.code = 'ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION';
      throw err;
    }
    if (rec.actionId !== actionId) {
      const err = new Error(
        `ERR_OVER_ALLOCATION_EXCEPTION_ACTION_MISMATCH: Exception "${exceptionId}" is bound to "${rec.actionId}", not "${actionId}".`
      );
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_ACTION_MISMATCH';
      throw err;
    }
    if (rec.status !== 'ACTIVE') {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_REVOKED: Exception "${exceptionId}" is ${rec.status}.`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_REVOKED';
      throw err;
    }
    if (rec.expiresAt && Date.parse(nowIso) > Date.parse(rec.expiresAt)) {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_EXPIRED: Exception "${exceptionId}" expired at ${rec.expiresAt}.`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_EXPIRED';
      throw err;
    }
    const expectedTenant = tenantId || this.#tenantId;
    if (expectedTenant && rec.tenantId && String(rec.tenantId) !== String(expectedTenant)) {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_TENANT_MISMATCH`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_TENANT_MISMATCH';
      throw err;
    }
    const expectedEntity = legalEntityId || this.#legalEntityId;
    if (expectedEntity && rec.legalEntityId && String(rec.legalEntityId) !== String(expectedEntity)) {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_ENTITY_MISMATCH`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_ENTITY_MISMATCH';
      throw err;
    }
    if (currency && normalizeCurrency(currency) !== normalizeCurrency(rec.currency)) {
      const err = new Error(`ERR_OVER_ALLOCATION_EXCEPTION_CURRENCY_MISMATCH`);
      err.code = 'ERR_OVER_ALLOCATION_EXCEPTION_CURRENCY_MISMATCH';
      throw err;
    }
    const maxAuthorized = BigInt(rec.originalSupportedMinor) + BigInt(rec.additionalAuthorizedMinor);
    if (BigInt(requestedTotalMinor) > maxAuthorized) {
      const err = new Error(
        `ERR_OVER_ALLOCATION_EXCEEDS_AUTHORIZED_EXCEPTION_CAP: Requested total (${BigInt(requestedTotalMinor).toString()}) exceeds authorized cap (${maxAuthorized.toString()}).`
      );
      err.code = 'ERR_OVER_ALLOCATION_EXCEEDS_AUTHORIZED_EXCEPTION_CAP';
      throw err;
    }
    return Object.freeze({ ...rec });
  }

  listOverAllocationExceptions(actionId = null) {
    if (actionId) {
      return Object.freeze((this.#exceptionsByActionId.get(actionId) || []).map((e) => Object.freeze({ ...e })));
    }
    return Object.freeze([...this.#overAllocationExceptions.values()].map((e) => Object.freeze({ ...e })));
  }

  registerPreDisbursementControls(controls = [], tenantContext = null) {
    if (tenantContext) {
      this.setTenantScope({
        tenantId: tenantContext.tenantId,
        legalEntityId: tenantContext.legalEntityId,
      });
    }
    for (const c of controls || []) {
      if (!c || !c.controlId) continue;
      if (this.#preDisbursementControls.has(c.controlId)) continue;
      const now = new Date().toISOString();
      this.#preDisbursementControls.set(c.controlId, {
        ...c,
        tenantId: c.tenantId || this.#tenantId || null,
        legalEntityId: c.legalEntityId || this.#legalEntityId || null,
        approvalAudit: null,
        history: [
          Object.freeze({
            ts: now,
            event: 'PRE_DISBURSEMENT_CONTROL_REGISTERED',
            recommendedOutcome: c.recommendedOutcome,
          }),
        ],
      });
    }
    return this.listPreDisbursementControls();
  }

  reviewPreDisbursementControl(controlId, {
    decision,
    actorName,
    actorRole = 'FINANCE_CONTROLLER',
    rationale = '',
  } = {}) {
    const ctrl = this.#preDisbursementControls.get(String(controlId));
    if (!ctrl) {
      const err = new Error(`ERR_UNKNOWN_PRE_DISBURSEMENT_CONTROL("${controlId}")`);
      err.code = 'ERR_UNKNOWN_PRE_DISBURSEMENT_CONTROL';
      throw err;
    }
    if (!Object.values(CONTROL_REVIEW_DECISION).includes(decision)) {
      const err = new Error(`ERR_INVALID_CONTROL_REVIEW_DECISION("${decision}")`);
      err.code = 'ERR_INVALID_CONTROL_REVIEW_DECISION';
      throw err;
    }
    if (!actorName || !String(actorName).trim()) {
      const err = new Error('ERR_HUMAN_APPROVER_IDENTITY_REQUIRED');
      err.code = 'ERR_HUMAN_APPROVER_IDENTITY_REQUIRED';
      throw err;
    }

    const cleanActor = String(actorName).trim();
    const cleanRole = String(actorRole || 'FINANCE_CONTROLLER').trim();
    const ts = new Date().toISOString();
    const statusMap = {
      [CONTROL_REVIEW_DECISION.APPROVE_HOLD]: 'APPROVED_HOLD',
      [CONTROL_REVIEW_DECISION.RELEASE_WITH_JUSTIFICATION]: 'RELEASED_WITH_JUSTIFICATION',
      [CONTROL_REVIEW_DECISION.REQUEST_EVIDENCE]: 'EVIDENCE_REQUESTED',
      [CONTROL_REVIEW_DECISION.ESCALATE_APPROVAL]: 'ESCALATED_FOR_SENIOR_APPROVAL',
    };

    ctrl.reviewStatus = statusMap[decision];
    ctrl.approvalAudit = {
      decision,
      actorName: cleanActor,
      actorRole: cleanRole,
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      rationale: String(rationale || '').trim() || `Pre-disbursement control decision: ${decision}`,
      decidedAt: ts,
    };
    ctrl.history.push(
      Object.freeze({
        ts,
        event: `CONTROL_${decision}`,
        actorName: cleanActor,
        actorRole: cleanRole,
      })
    );

    if (decision === CONTROL_REVIEW_DECISION.APPROVE_HOLD) {
      const linkedActionId = `ACT-${ctrl.controlId}`;
      if (!this.#actions.has(linkedActionId)) {
        this.#actions.set(linkedActionId, {
          actionId: linkedActionId,
          tenantId: ctrl.tenantId,
          legalEntityId: ctrl.legalEntityId,
          decisionId: ctrl.controlId,
          findingId: ctrl.triggeringFindingIds?.[0] || ctrl.controlId,
          actionType: 'PRE_DISBURSEMENT_PAYMENT_HOLD',
          processDomain: 'FINANCIAL_TRUTH_CONTROL',
          direction: 'LOSS_PREVENTION',
          title: `Hold payment on ${ctrl.targetInvoiceRef} (${ctrl.grossPayableFormatted})`,
          recommendedAction: ctrl.reasoning,
          expectedImpactFormatted: ctrl.grossPayableFormatted,
          expectedImpactMinor: ctrl.grossPayableMinor,
          currency: ctrl.currency,
          financialLifecycleState: FINANCIAL_VALUE_STATE.APPROVED_FOR_ACTION,
          targetFinancialStateOnCompletion: FINANCIAL_VALUE_STATE.PREVENTED_LOSS,
          status: ACTION_STATUS.APPROVED_BY_HUMAN,
          requiresHumanApproval: true,
          requiresLegalClearance: false,
          legalSignOffStatus: null,
          unresolvedBlockingDecisions: [],
          evidenceHash: ctrl.evidenceHashes?.[0] || null,
          approvalAudit: { ...ctrl.approvalAudit, approvedAt: ts },
          submissionAudit: null,
          acknowledgmentAudit: null,
          createdAt: ts,
          history: [
            Object.freeze({ ts, event: 'ACTION_PROPOSED', unresolvedBlockingDecisions: Object.freeze([]) }),
            Object.freeze({ ts, event: 'APPROVED_BY_HUMAN', actorName: cleanActor }),
          ],
        });
      }
    }

    return this.getPreDisbursementControl(controlId);
  }

  getPreDisbursementControl(controlId) {
    const c = this.#preDisbursementControls.get(String(controlId));
    if (!c) return null;
    return Object.freeze({
      ...c,
      triggeringFindingIds: Object.freeze([...(c.triggeringFindingIds || [])]),
      triggeringCaseIds: Object.freeze([...(c.triggeringCaseIds || [])]),
      missingCoverageCategories: Object.freeze([...(c.missingCoverageCategories || [])]),
      approvalAudit: c.approvalAudit ? Object.freeze({ ...c.approvalAudit }) : null,
      history: Object.freeze((c.history || []).map((h) => Object.freeze({ ...h }))),
    });
  }

  listPreDisbursementControls() {
    return [...this.#preDisbursementControls.keys()].map((id) => this.getPreDisbursementControl(id));
  }

  list() {
    return [...this.#actions.values()].map(freezeActionSnapshot);
  }
}
