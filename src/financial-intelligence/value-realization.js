// InvoiceGuard Value Realization Layer — Evidence-Bound Outcome Attribution Ledger
// Strictly distinguishes Projected/Simulated expectations from Verified Realized Value.
// Cycle 2.2.1 Hardening (Tracks A, B, C, D, E, F):
// - Append-only settlement component ledger supporting multiple legitimate bank transactions per action
//   with exact BigInt aggregation (never overwriting prior verified settlements).
// - Per-settlement revocation reversing only the intended component while preserving complete correctionHistory.
// - Enforces fail-closed ACCOUNT_AUTHORITY_VERIFIED and BANK_VALUE_DATE semantics for BANK_CONFIRMED_CASH.
// - Enforces documented supported amount cap unless an explicit reviewed overAllocationException is provided.
// - Distinguishes deterministic EXACT_CANDIDATE matches from manual overrides & tracks allocatedMinor separately.
// - Encapsulates internal state and returns frozen snapshots rather than mutable references.

import {
  ACCOUNT_AUTHORITY_STATE,
  DATE_SEMANTIC_ROLE,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  isRealizedState,
  normalizeCurrency,
  SOURCE_AUTHENTICITY_STATE,
} from '../platform/contracts.js';
import { ActionCenter } from '../actions/action-center.js';
import { BankEvidenceIngestionRegistry } from './bank-evidence-ingestion.js';

export const ATTRIBUTION_QUALITY = Object.freeze({
  BANK_STATEMENT_CONFIRMED: 'BANK_STATEMENT_CONFIRMED',
  HUMAN_REVIEWED_BANK_DOCUMENT: 'HUMAN_REVIEWED_BANK_DOCUMENT',
  USER_ATTESTED_BANK_DOCUMENT: 'USER_ATTESTED_BANK_DOCUMENT',
  DOCUMENT_CREDIT_CONFIRMED: 'DOCUMENT_CREDIT_CONFIRMED',
  PREVENTED_DUPLICATE_CONFIRMED: 'PREVENTED_DUPLICATE_CONFIRMED',
  COHORT_PROCESS_MEASUREMENT: 'COHORT_PROCESS_MEASUREMENT',
  NOT_YET_OBSERVED: 'NOT_YET_OBSERVED',
});

export const EVIDENCE_RECORD_TYPE = Object.freeze({
  BANK_STATEMENT_TRANSACTION: 'BANK_STATEMENT_TRANSACTION',
  PAYMENT_HOLD_CONFIRMATION: 'PAYMENT_HOLD_CONFIRMATION',
  DUPLICATE_CANCELLATION_RECORD: 'DUPLICATE_CANCELLATION_RECORD',
  CREDIT_NOTE_CONFIRMATION: 'CREDIT_NOTE_CONFIRMATION',
  OFFSET_CONFIRMATION: 'OFFSET_CONFIRMATION',
  OPERATIONAL_MEASUREMENT_RECORD: 'OPERATIONAL_MEASUREMENT_RECORD',
});

export const ALLOWED_ATTRIBUTION_BY_STATE = Object.freeze({
  [FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH]: new Set([ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED]),
  [FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT]: new Set([ATTRIBUTION_QUALITY.HUMAN_REVIEWED_BANK_DOCUMENT]),
  [FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT]: new Set([
    ATTRIBUTION_QUALITY.USER_ATTESTED_BANK_DOCUMENT,
    ATTRIBUTION_QUALITY.HUMAN_REVIEWED_BANK_DOCUMENT,
  ]),
  [FINANCIAL_VALUE_STATE.PREVENTED_LOSS]: new Set([
    ATTRIBUTION_QUALITY.PREVENTED_DUPLICATE_CONFIRMED,
    ATTRIBUTION_QUALITY.DOCUMENT_CREDIT_CONFIRMED,
  ]),
  [FINANCIAL_VALUE_STATE.NON_CASH_SETTLEMENT]: new Set([ATTRIBUTION_QUALITY.DOCUMENT_CREDIT_CONFIRMED]),
  [FINANCIAL_VALUE_STATE.REALIZED_OPERATIONAL_SAVINGS]: new Set([
    ATTRIBUTION_QUALITY.COHORT_PROCESS_MEASUREMENT,
    ATTRIBUTION_QUALITY.DOCUMENT_CREDIT_CONFIRMED,
  ]),
});

export const ALLOWED_EVIDENCE_TYPES_BY_STATE = Object.freeze({
  [FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH]: new Set([EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION]),
  [FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT]: new Set([EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION]),
  [FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT]: new Set([EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION]),
  [FINANCIAL_VALUE_STATE.PREVENTED_LOSS]: new Set([
    EVIDENCE_RECORD_TYPE.PAYMENT_HOLD_CONFIRMATION,
    EVIDENCE_RECORD_TYPE.DUPLICATE_CANCELLATION_RECORD,
    EVIDENCE_RECORD_TYPE.CREDIT_NOTE_CONFIRMATION,
  ]),
  [FINANCIAL_VALUE_STATE.NON_CASH_SETTLEMENT]: new Set([
    EVIDENCE_RECORD_TYPE.CREDIT_NOTE_CONFIRMATION,
    EVIDENCE_RECORD_TYPE.OFFSET_CONFIRMATION,
  ]),
  [FINANCIAL_VALUE_STATE.REALIZED_OPERATIONAL_SAVINGS]: new Set([
    EVIDENCE_RECORD_TYPE.OPERATIONAL_MEASUREMENT_RECORD,
    EVIDENCE_RECORD_TYPE.PAYMENT_HOLD_CONFIRMATION,
    EVIDENCE_RECORD_TYPE.CREDIT_NOTE_CONFIRMATION,
  ]),
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AUTO_GENERATED_REF_RE = /^(DOC-CONFIRM-|LOCAL-CONF-|AUTO-)/i;

function makeErr(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function isValidIsoDate(val) {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function freezeSettlement(s) {
  if (!s) return null;
  return Object.freeze({
    ...s,
    verifiedEvidenceBinding: s.verifiedEvidenceBinding ? Object.freeze({ ...s.verifiedEvidenceBinding }) : null,
    overAllocationException: s.overAllocationException ? Object.freeze({ ...s.overAllocationException }) : null,
  });
}

function freezeRealizationRecord(rec) {
  if (!rec) return null;
  return Object.freeze({
    ...rec,
    verifiedEvidenceBinding: rec.verifiedEvidenceBinding ? Object.freeze({ ...rec.verifiedEvidenceBinding }) : null,
    verifiedEvidenceBindings: Object.freeze(
      (rec.verifiedEvidenceBindings || []).map((b) => Object.freeze({ ...b }))
    ),
    settlements: Object.freeze((rec.settlements || []).map(freezeSettlement)),
    unconfirmedNotes: Object.freeze((rec.unconfirmedNotes || []).map((n) => Object.freeze({ ...n }))),
    correctionHistory: Object.freeze((rec.correctionHistory || []).map((c) => Object.freeze({ ...c }))),
  });
}

export class ValueRealizationLedger {
  #records = new Map();
  #settlementsById = new Map();
  #settlementsByActionId = new Map();
  #actionCenter = null;
  #evidenceRegistry = null;
  #tenantContext = null;

  constructor(initialRecords = [], { actionCenter = null, evidenceRegistry = null, tenantContext = null } = {}) {
    if (actionCenter) this.bindActionCenter(actionCenter);
    if (evidenceRegistry) this.bindEvidenceRegistry(evidenceRegistry);
    this.#tenantContext = tenantContext || null;
    for (const r of initialRecords) {
      if (r && r.realizationId) {
        this.#records.set(r.realizationId, r);
      }
    }
  }

  /**
   * Read-only snapshot Map of frozen realization records.
   * Mutating the returned Map cannot corrupt internal ledger state.
   */
  get records() {
    const snap = new Map();
    for (const [k, v] of this.#records.entries()) {
      snap.set(k, freezeRealizationRecord(v));
    }
    return snap;
  }

  getRecord(realizationId) {
    return freezeRealizationRecord(this.#records.get(realizationId) || null);
  }

  listSettlements(actionId = null) {
    if (actionId) {
      return Object.freeze((this.#settlementsByActionId.get(actionId) || []).map(freezeSettlement));
    }
    return Object.freeze([...this.#settlementsById.values()].map(freezeSettlement));
  }

  bindActionCenter(actionCenter) {
    if (!ActionCenter.isTrustedInstance(actionCenter)) {
      throw makeErr(
        'ERR_COUNTERFEIT_AUTHORITY_INSTANCE',
        'ActionCenter instance failed unforgeable private-brand verification.'
      );
    }
    if (this.#actionCenter && this.#actionCenter !== actionCenter) {
      throw makeErr(
        'ERR_AUTHORITATIVE_ACTION_CENTER_ALREADY_BOUND',
        'Bound ActionCenter cannot be replaced once initialized.'
      );
    }
    this.#actionCenter = actionCenter;
  }

  bindEvidenceRegistry(evidenceRegistry) {
    if (!BankEvidenceIngestionRegistry.isTrustedInstance(evidenceRegistry)) {
      throw makeErr(
        'ERR_COUNTERFEIT_AUTHORITY_INSTANCE',
        'BankEvidenceIngestionRegistry instance failed unforgeable private-brand verification.'
      );
    }
    if (this.#evidenceRegistry && this.#evidenceRegistry !== evidenceRegistry) {
      throw makeErr(
        'ERR_AUTHORITATIVE_EVIDENCE_REGISTRY_ALREADY_BOUND',
        'Bound BankEvidenceIngestionRegistry cannot be replaced once initialized.'
      );
    }
    this.#evidenceRegistry = evidenceRegistry;
  }

  setTenantContext(tenantContext) {
    this.#tenantContext = tenantContext;
  }

  #resolveAuthoritativeAction({ actionId, action, tenantId, legalEntityId }) {
    const ac = this.#actionCenter;
    if (!ac || !ActionCenter.isTrustedInstance(ac)) {
      throw makeErr(
        'ERR_TRUSTED_ACTION_CENTER_REQUIRED',
        'ValueRealizationLedger requires a bound authoritative ActionCenter to verify action execution.'
      );
    }
    const authAction = ac.verifyActionAuthority(actionId, {
      tenantId: tenantId || this.#tenantContext?.tenantId || null,
      legalEntityId: legalEntityId || this.#tenantContext?.legalEntityId || null,
      requireExecution: true,
    });
    if (action && typeof action === 'object') {
      if (String(action.actionId) !== String(actionId)) {
        throw makeErr(
          'ERR_ACTION_ID_MISMATCH',
          `Action object "${action.actionId}" does not match target actionId "${actionId}".`
        );
      }
      if (
        action.status !== authAction.status ||
        action.findingId !== authAction.findingId ||
        action.approvalAudit?.approvedAt !== authAction.approvalAudit?.approvedAt
      ) {
        throw makeErr(
          'ERR_UNTRUSTED_OR_FORGED_ACTION',
          `Caller action object for "${actionId}" does not match authoritative ActionCenter state.`
        );
      }
    }
    return authAction;
  }

  registerActionBaseline(action) {
    const id = `REAL-${action.actionId}`;
    if (this.#records.has(id)) return freezeRealizationRecord(this.#records.get(id));
    const currency = normalizeCurrency(action.currency || 'EUR');
    const rec = {
      realizationId: id,
      actionId: action.actionId,
      findingId: action.findingId ?? null,
      tenantId: action.tenantId || this.#tenantContext?.tenantId || null,
      legalEntityId: action.legalEntityId || this.#tenantContext?.legalEntityId || null,
      title: action.title ?? action.actionId,
      currency,
      actionStatusAtRegistration: action.status || null,
      projectedMinor: String(action.expectedImpactMinor || '0'),
      projectedFormatted: formatMinorWithCurrency(BigInt(action.expectedImpactMinor || '0'), currency),
      observedRealizedMinor: '0',
      observedRealizedFormatted: formatMinorWithCurrency(0n, currency),
      realizedState: null,
      attributionQuality: ATTRIBUTION_QUALITY.NOT_YET_OBSERVED,
      confirmationStatus: 'UNCONFIRMED_PENDING_EVIDENCE',
      settlementProgress: 'UNCONFIRMED',
      staffHoursSaved: 0,
      evidenceRef: null,
      verifiedEvidenceBinding: null,
      verifiedEvidenceBindings: [],
      settlements: [],
      unconfirmedNotes: [],
      correctionHistory: [],
      recordedBy: null,
      observedAt: null,
    };
    this.#records.set(id, rec);
    return freezeRealizationRecord(rec);
  }

  recordUnconfirmedOutcome({
    actionId,
    action = null,
    actionCenter = undefined,
    note = 'Executed locally; awaiting imported bank statement or documentary evidence.',
    recordedBy,
  }) {
    if (actionCenter !== undefined && actionCenter !== null) {
      throw makeErr(
        'ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN',
        'Callers cannot override the bound ActionCenter on recordUnconfirmedOutcome().'
      );
    }
    if (!recordedBy || !String(recordedBy).trim()) {
      throw makeErr('ERR_REALIZATION_RECORDER_REQUIRED', 'recordedBy identity is required.');
    }
    const authAction = this.#resolveAuthoritativeAction({
      actionId,
      action,
    });
    const base = this.registerActionBaseline(authAction);
    const prevRaw = this.#records.get(base.realizationId);
    const activeSettlements = (this.#settlementsByActionId.get(actionId) || []).filter((s) => s.status === 'ACTIVE');
    if (activeSettlements.length > 0) {
      throw makeErr(
        'ERR_CANNOT_DOWNGRADE_ACTIVE_SETTLEMENTS',
        `Action "${actionId}" already has ${activeSettlements.length} active verified settlement(s).`
      );
    }

    const entry = Object.freeze({
      recordedAt: new Date().toISOString(),
      recordedBy: String(recordedBy).trim(),
      note: String(note || '').trim(),
    });
    const updated = {
      ...prevRaw,
      confirmationStatus: 'UNCONFIRMED_PENDING_EVIDENCE',
      settlementProgress: 'UNCONFIRMED',
      observedRealizedMinor: '0',
      observedRealizedFormatted: formatMinorWithCurrency(0n, prevRaw.currency),
      realizedState: null,
      attributionQuality: ATTRIBUTION_QUALITY.NOT_YET_OBSERVED,
      unconfirmedNotes: [...(prevRaw.unconfirmedNotes || []), entry],
    };
    this.#records.set(base.realizationId, updated);
    return freezeRealizationRecord(updated);
  }

  /**
   * Appends a verified, evidence-backed settlement component for an executed action.
   * Supports multiple partial settlements per action (N:1) using exact BigInt aggregation,
   * while preventing duplicate transaction realization, over-allocation, and unverified bank authority/dates.
   */
  recordObservedOutcome({
    actionId,
    observedMinor,
    allocatedMinor = null,
    currency = 'EUR',
    realizedState,
    attributionQuality,
    staffHoursSaved = 0,
    evidenceRef,
    evidenceRecord = null,
    recordedBy,
    action = null,
    actionCenter = undefined,
    evidenceRegistry = undefined,
    authorizedAccounts = undefined,
    isManualOverride = false,
    overrideReason = null,
    overAllocationException = null,
    overAllocationExceptionId = null,
    sourceArtifacts = undefined,
  }) {
    if (sourceArtifacts !== undefined) {
      throw makeErr(
        'ERR_ARBITRARY_SOURCE_ARTIFACTS_FORBIDDEN',
        'Callers cannot supply arbitrary sourceArtifacts metadata; evidence must be ingested through BankEvidenceIngestionRegistry.'
      );
    }
    if (
      (actionCenter !== undefined && actionCenter !== null) ||
      (evidenceRegistry !== undefined && evidenceRegistry !== null) ||
      (authorizedAccounts !== undefined && authorizedAccounts !== null)
    ) {
      throw makeErr(
        'ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN',
        'Callers cannot override bound ActionCenter, BankEvidenceIngestionRegistry, or authorizedAccounts on recordObservedOutcome().'
      );
    }

    const authAction = this.#resolveAuthoritativeAction({
      actionId,
      action,
    });

    if (!isRealizedState(realizedState)) {
      throw makeErr(
        'ERR_INVALID_REALIZED_STATE',
        `("${realizedState}"): Must be BANK_CONFIRMED_CASH, NON_CASH_SETTLEMENT, PREVENTED_LOSS, or REALIZED_OPERATIONAL_SAVINGS`
      );
    }
    if (
      !attributionQuality ||
      !Object.values(ATTRIBUTION_QUALITY).includes(attributionQuality) ||
      attributionQuality === ATTRIBUTION_QUALITY.NOT_YET_OBSERVED
    ) {
      throw makeErr('ERR_INVALID_ATTRIBUTION_QUALITY', `("${attributionQuality}")`);
    }
    const allowedAttr = ALLOWED_ATTRIBUTION_BY_STATE[realizedState];
    if (!allowedAttr || !allowedAttr.has(attributionQuality)) {
      if (realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH) {
        throw makeErr(
          'ERR_BANK_CONFIRMED_CASH_REQUIRES_BANK_STATEMENT_ATTRIBUTION',
          `(got="${attributionQuality}")`
        );
      }
      throw makeErr(
        'ERR_ATTRIBUTION_QUALITY_INCOMPATIBLE_WITH_STATE',
        `State "${realizedState}" does not permit attribution "${attributionQuality}".`
      );
    }

    if (!recordedBy || !String(recordedBy).trim()) {
      throw makeErr('ERR_REALIZATION_EVIDENCE_AND_RECORDER_REQUIRED', 'recordedBy is required.');
    }
    if (observedMinor === undefined || observedMinor === null || observedMinor === '') {
      throw makeErr('ERR_OBSERVED_AMOUNT_REQUIRED', 'observedMinor must come from verified evidence, never defaulted.');
    }
    if (typeof observedMinor === 'number' && !Number.isInteger(observedMinor)) {
      throw makeErr('ERR_FLOAT_REALIZATION_AMOUNT_FORBIDDEN', `("${observedMinor}")`);
    }
    const minor = BigInt(observedMinor);
    if (minor <= 0n && minor !== 0n) {
      throw makeErr('ERR_NEGATIVE_REALIZATION_AMOUNT_FORBIDDEN', `("${minor.toString()}")`);
    }
    if (minor < 0n) {
      throw makeErr('ERR_NEGATIVE_REALIZATION_AMOUNT_FORBIDDEN', `("${minor.toString()}")`);
    }

    let allocMinor = minor;
    if (allocatedMinor !== null && allocatedMinor !== undefined) {
      if (typeof allocatedMinor === 'number' && !Number.isInteger(allocatedMinor)) {
        throw makeErr('ERR_FLOAT_REALIZATION_AMOUNT_FORBIDDEN', `("${allocatedMinor}")`);
      }
      allocMinor = BigInt(allocatedMinor);
      if (allocMinor <= 0n) {
        throw makeErr('ERR_INVALID_ALLOCATION_AMOUNT', `allocatedMinor must be positive, got ${allocMinor.toString()}.`);
      }
      if (allocMinor !== minor) {
        throw makeErr(
          'ERR_ALLOCATED_OBSERVED_MISMATCH',
          `observedMinor (${minor.toString()}) must equal allocatedMinor (${allocMinor.toString()}).`
        );
      }
    }

    if (isManualOverride && (!overrideReason || !String(overrideReason).trim())) {
      throw makeErr(
        'ERR_MANUAL_OVERRIDE_REASON_REQUIRED',
        'Manual override realization requires an explicit overrideReason for audit trail.'
      );
    }

    const id = `REAL-${actionId}`;
    this.registerActionBaseline(authAction);
    const prev = this.#records.get(id);

    const requestedCur = normalizeCurrency(currency);
    const actionCur = authAction.currency ? normalizeCurrency(authAction.currency) : requestedCur;
    if (requestedCur !== actionCur) {
      throw makeErr('ERR_REALIZATION_CURRENCY_MISMATCH', `(action="${actionCur}", observed="${requestedCur}")`);
    }
    if (prev && prev.currency !== requestedCur) {
      throw makeErr('ERR_REALIZATION_CURRENCY_MISMATCH', `(baseline="${prev.currency}", observed="${requestedCur}")`);
    }
    const cleanCur = prev ? prev.currency : requestedCur;

    if (!evidenceRecord || typeof evidenceRecord !== 'object') {
      throw makeErr(
        'ERR_ACTUAL_EVIDENCE_RECORD_REQUIRED',
        `Recording "${realizedState}" requires a verified evidenceRecord from trusted ingestion.`
      );
    }
    const refStr = String(evidenceRef || evidenceRecord.transactionId || evidenceRecord.evidenceRef || '').trim();
    if (!refStr || AUTO_GENERATED_REF_RE.test(refStr)) {
      throw makeErr(
        'ERR_SYNTHETIC_OR_MISSING_EVIDENCE_REF',
        `Evidence reference "${refStr}" is missing or appears auto-generated rather than sourced from an imported record.`
      );
    }
    const allowedEvTypes = ALLOWED_EVIDENCE_TYPES_BY_STATE[realizedState];
    if (!allowedEvTypes || !allowedEvTypes.has(evidenceRecord.evidenceType)) {
      throw makeErr(
        'ERR_INCOMPATIBLE_EVIDENCE_RECORD_TYPE',
        `State "${realizedState}" requires evidenceType in [${[...(allowedEvTypes || [])].join(', ')}], got "${evidenceRecord.evidenceType}".`
      );
    }

    const evDate = evidenceRecord.valueDate || evidenceRecord.bankValueDate || evidenceRecord.evidenceDate;
    if (!isValidIsoDate(evDate)) {
      throw makeErr('ERR_EVIDENCE_INVALID_OR_MISSING_DATE', `Invalid ISO date "${evDate}".`);
    }

    const reg = this.#evidenceRegistry;
    if (!reg || !BankEvidenceIngestionRegistry.isTrustedInstance(reg)) {
      throw makeErr(
        'ERR_EVIDENCE_INGESTION_REGISTRY_REQUIRED',
        'A bound trusted BankEvidenceIngestionRegistry is required to verify imported source rows.'
      );
    }

    const isBankCash = realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH;
    const isAnyBankReceipt =
      isBankCash ||
      realizedState === FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT ||
      realizedState === FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT;
    const verifiedRow = reg.verifyEvidenceRecord({
      evidenceRecord: {
        ...evidenceRecord,
        transactionId: refStr,
        valueDate: evDate,
      },
      expectedTenantId: authAction.tenantId || this.#tenantContext?.tenantId || null,
      expectedLegalEntityId: authAction.legalEntityId || this.#tenantContext?.legalEntityId || null,
      allowSameRealizationId: null,
      requestedAllocatedMinor: allocMinor,
      requireVerifiedBankAuthority: isBankCash,
      requireBankOriginAuthentication: isBankCash,
      requireBankValueDate: isAnyBankReceipt,
    });

    if (
      realizedState === FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT &&
      verifiedRow.sourceAuthenticity !== SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT &&
      verifiedRow.sourceAuthenticity !== SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED
    ) {
      throw makeErr(
        'ERR_HUMAN_SOURCE_REVIEW_REQUIRED',
        `State HUMAN_REVIEWED_RECEIPT requires HUMAN_REVIEWED_BANK_DOCUMENT (got "${verifiedRow.sourceAuthenticity}").`
      );
    }

    const rowAmountMinor = BigInt(verifiedRow.amountMinor);
    if (allocMinor > rowAmountMinor) {
      throw makeErr(
        'ERR_ALLOCATION_EXCEEDS_TRANSACTION_AMOUNT',
        `Allocated amount (${allocMinor.toString()}) exceeds verified row amount (${rowAmountMinor.toString()}).`
      );
    }
    if (allocatedMinor === null || allocatedMinor === undefined) {
      if (minor !== rowAmountMinor) {
        throw makeErr(
          'ERR_EVIDENCE_AMOUNT_MISMATCH',
          `Observed amount (${minor.toString()}) does not match verified row amount (${rowAmountMinor.toString()}).`
        );
      }
    } else if (!isManualOverride && allocMinor < rowAmountMinor) {
      throw makeErr(
        'ERR_PARTIAL_TX_ALLOCATION_REQUIRES_OVERRIDE_REASON',
        `Allocating ${allocMinor.toString()} from a larger transaction (${rowAmountMinor.toString()}) requires explicit isManualOverride + overrideReason.`
      );
    }

    if (verifiedRow.currency !== cleanCur) {
      throw makeErr(
        'ERR_EVIDENCE_CURRENCY_MISMATCH',
        `Verified row currency "${verifiedRow.currency}" does not match action currency "${cleanCur}".`
      );
    }

    const evActionId = evidenceRecord.actionId ? String(evidenceRecord.actionId) : null;
    const evFindingId = evidenceRecord.findingId ? String(evidenceRecord.findingId) : null;
    if (evActionId && evActionId !== String(authAction.actionId)) {
      throw makeErr(
        'ERR_EVIDENCE_ACTION_BINDING_MISMATCH',
        `evidenceRecord actionId "${evActionId}" does not match target action "${authAction.actionId}".`
      );
    }
    if (evFindingId && authAction.findingId && evFindingId !== String(authAction.findingId)) {
      throw makeErr(
        'ERR_EVIDENCE_FINDING_BINDING_MISMATCH',
        `evidenceRecord findingId "${evFindingId}" does not match action finding "${authAction.findingId}".`
      );
    }
    const boundToAction = evActionId === String(authAction.actionId);
    const boundToFinding = Boolean(authAction.findingId && evFindingId && evFindingId === String(authAction.findingId));
    if (!boundToAction && !boundToFinding) {
      throw makeErr(
        'ERR_EVIDENCE_ACTION_BINDING_MISMATCH',
        `evidenceRecord must explicitly bind to action "${authAction.actionId}" or its finding "${authAction.findingId}".`
      );
    }

    // Track D: Prevent over-realization beyond documented supported amount without explicit reviewed exception
    const existingSettlements = this.#settlementsByActionId.get(actionId) || [];
    const activeSettlements = existingSettlements.filter((s) => s.status === 'ACTIVE');
    const priorActiveMinor = activeSettlements.reduce((sum, s) => sum + BigInt(s.allocatedMinor), 0n);
    const newTotalMinor = priorActiveMinor + allocMinor;
    const supportedMinor = BigInt(authAction.expectedImpactMinor || '0');

    let normalizedException = null;
    if (supportedMinor > 0n && newTotalMinor > supportedMinor) {
      const resolvedExcId =
        overAllocationExceptionId ||
        (overAllocationException && typeof overAllocationException === 'object' ? overAllocationException.exceptionId : null);
      if (!resolvedExcId) {
        if (overAllocationException && typeof overAllocationException === 'object') {
          throw makeErr(
            'ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION',
            'Caller-supplied overAllocationException object without an ActionCenter-granted exceptionId is forbidden.'
          );
        }
        throw makeErr(
          'ERR_REALIZATION_EXCEEDS_SUPPORTED_AMOUNT',
          `Total attributed amount (${newTotalMinor.toString()}) exceeds documented supported amount (${supportedMinor.toString()}) without an explicit ActionCenter-approved exception.`
        );
      }
      normalizedException = this.#actionCenter.verifyOverAllocationException({
        actionId: authAction.actionId,
        exceptionId: resolvedExcId,
        requestedTotalMinor: newTotalMinor,
        currency: cleanCur,
        tenantId: authAction.tenantId || this.#tenantContext?.tenantId || null,
        legalEntityId: authAction.legalEntityId || this.#tenantContext?.legalEntityId || null,
      });
    }

    // Generate append-only settlement ID and lock allocation in BankEvidenceIngestionRegistry
    const seq = existingSettlements.length + 1;
    const settlementId = `SET-${actionId}-${String(seq).padStart(3, '0')}`;
    reg.allocateEvidence(verifiedRow, {
      realizationId: id,
      settlementId,
      actionId: authAction.actionId,
      allocatedMinor: allocMinor,
    });

    const unallocatedRemainderMinor = reg.getUnallocatedRemainderMinor
      ? reg.getUnallocatedRemainderMinor(verifiedRow)
      : rowAmountMinor - allocMinor;

    const now = new Date().toISOString();
    const binding = Object.freeze({
      settlementId,
      evidenceType: verifiedRow.evidenceType,
      transactionId: verifiedRow.transactionId,
      sourceId: verifiedRow.sourceId,
      sourceFilename: verifiedRow.filename,
      sourceSha256: verifiedRow.sourceSha256,
      rowNumber: verifiedRow.rowNumber,
      canonicalRowHash: verifiedRow.canonicalRowHash,
      transactionFingerprint: verifiedRow.transactionFingerprint,
      accountId: verifiedRow.accountId,
      accountAuthorityState: verifiedRow.accountAuthorityState || ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED,
      sourceAuthenticity: verifiedRow.sourceAuthenticity || SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED,
      amountMinor: rowAmountMinor.toString(),
      allocatedMinor: allocMinor.toString(),
      unallocatedRemainderMinor: unallocatedRemainderMinor.toString(),
      currency: verifiedRow.currency,
      valueDate: verifiedRow.valueDate,
      dateRole: verifiedRow.dateRole || DATE_SEMANTIC_ROLE.BANK_VALUE_DATE,
      dateProvenance: verifiedRow.dateProvenance ? Object.freeze({ ...verifiedRow.dateProvenance }) : null,
      boundActionId: authAction.actionId,
      boundFindingId: authAction.findingId ?? null,
    });

    const settlement = {
      settlementId,
      realizationId: id,
      actionId,
      findingId: authAction.findingId ?? null,
      tenantId: authAction.tenantId || this.#tenantContext?.tenantId || null,
      legalEntityId: authAction.legalEntityId || this.#tenantContext?.legalEntityId || null,
      status: 'ACTIVE',
      allocatedMinor: allocMinor.toString(),
      allocatedFormatted: formatMinorWithCurrency(allocMinor, cleanCur),
      transactionAmountMinor: rowAmountMinor.toString(),
      unallocatedRemainderMinor: unallocatedRemainderMinor.toString(),
      currency: cleanCur,
      realizedState,
      attributionQuality,
      sourceAuthenticity: verifiedRow.sourceAuthenticity || SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED,
      accountAuthorityState: verifiedRow.accountAuthorityState || ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED,
      realizationTrustTier:
        realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH
          ? 'INDEPENDENTLY_VERIFIED_BANK_CASH'
          : realizedState === FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT
          ? 'HUMAN_REVIEWED_LOCAL_EVIDENCE'
          : realizedState === FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT
          ? 'USER_ATTESTED_LOCAL_EVIDENCE'
          : 'DOCUMENTARY_OR_OPERATIONAL_EVIDENCE',
      staffHoursSaved: Number(staffHoursSaved || 0),
      evidenceRef: refStr,
      verifiedEvidenceBinding: binding,
      isManualOverride: Boolean(isManualOverride),
      overrideReason: isManualOverride ? String(overrideReason).trim() : null,
      matchClassification: isManualOverride ? 'MANUAL_OVERRIDE' : 'DETERMINISTIC_MATCH',
      overAllocationException: normalizedException,
      recordedBy: String(recordedBy).trim(),
      observedAt: now,
      revokedAt: null,
      revokedBy: null,
      revocationReason: null,
    };

    const nextSettlements = [...existingSettlements, settlement];
    this.#settlementsById.set(settlementId, settlement);
    this.#settlementsByActionId.set(actionId, nextSettlements);

    const historyEntry = Object.freeze({
      ts: now,
      event: 'SETTLEMENT_RECORDED',
      settlementId,
      actorName: String(recordedBy).trim(),
      allocatedMinor: allocMinor.toString(),
      transactionId: verifiedRow.transactionId,
      canonicalRowHash: verifiedRow.canonicalRowHash,
      matchClassification: settlement.matchClassification,
      overrideReason: settlement.overrideReason,
      overAllocationException: normalizedException,
    });

    const updated = this.#recomputeActionRecord(prev, nextSettlements, [...(prev.correctionHistory || []), historyEntry]);
    this.#records.set(id, updated);
    return freezeRealizationRecord(updated);
  }

  #recomputeActionRecord(prev, allSettlements, correctionHistory) {
    const active = allSettlements.filter((s) => s.status === 'ACTIVE');
    const totalMinor = active.reduce((sum, s) => sum + BigInt(s.allocatedMinor), 0n);
    const totalHours = active.reduce((sum, s) => sum + Number(s.staffHoursSaved || 0), 0);
    const supportedMinor = BigInt(prev.projectedMinor || '0');
    const latestActive = active[active.length - 1] || null;

    let settlementProgress = 'UNCONFIRMED';
    if (active.length === 0 && allSettlements.length > 0) {
      settlementProgress = 'REVOKED';
    } else if (active.length > 0) {
      if (supportedMinor > 0n && totalMinor < supportedMinor) settlementProgress = 'PARTIAL_SETTLEMENT';
      else if (supportedMinor > 0n && totalMinor > supportedMinor) settlementProgress = 'OVER_ALLOCATED_WITH_EXCEPTION';
      else settlementProgress = 'FULLY_SETTLED';
    }

    return {
      ...prev,
      observedRealizedMinor: totalMinor.toString(),
      observedRealizedFormatted: formatMinorWithCurrency(totalMinor, prev.currency),
      realizedState: latestActive ? latestActive.realizedState : null,
      attributionQuality: latestActive ? latestActive.attributionQuality : ATTRIBUTION_QUALITY.NOT_YET_OBSERVED,
      confirmationStatus: active.length > 0
        ? 'CONFIRMED_WITH_VERIFIED_EVIDENCE'
        : allSettlements.length > 0
        ? 'REVOKED_PENDING_EVIDENCE'
        : 'UNCONFIRMED_PENDING_EVIDENCE',
      settlementProgress,
      staffHoursSaved: Number(totalHours.toFixed(2)),
      evidenceRef: latestActive ? latestActive.evidenceRef : null,
      verifiedEvidenceBinding: latestActive ? latestActive.verifiedEvidenceBinding : null,
      verifiedEvidenceBindings: active.map((s) => s.verifiedEvidenceBinding),
      settlements: allSettlements,
      recordedBy: latestActive ? latestActive.recordedBy : prev.recordedBy,
      observedAt: latestActive ? latestActive.observedAt : prev.observedAt,
      correctionHistory,
    };
  }

  /**
   * Revokes a single settlement component (or the sole active settlement if settlementId is omitted),
   * preserving immutable correctionHistory and releasing only that settlement's allocation lock.
   */
  revokeObservedOutcome({ realizationId, settlementId = null, reason, actorName, evidenceRegistry = undefined }) {
    if (evidenceRegistry !== undefined && evidenceRegistry !== null) {
      throw makeErr(
        'ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN',
        'Callers cannot override the bound BankEvidenceIngestionRegistry on revokeObservedOutcome().'
      );
    }
    const rec = this.#records.get(realizationId);
    if (!rec) throw makeErr('ERR_UNKNOWN_REALIZATION', `Realization "${realizationId}" not found.`);
    const allSettlements = this.#settlementsByActionId.get(rec.actionId) || [];
    const activeSettlements = allSettlements.filter((s) => s.status === 'ACTIVE');

    if (activeSettlements.length === 0) {
      throw makeErr('ERR_REALIZATION_NOT_CONFIRMED', `Realization "${realizationId}" has no active confirmed settlement to revoke.`);
    }
    if (!reason || !String(reason).trim()) {
      throw makeErr('ERR_REVOCATION_REASON_REQUIRED', 'A revocation reason is required for audit history.');
    }
    if (!actorName || !String(actorName).trim()) {
      throw makeErr('ERR_REVOCATION_ACTOR_REQUIRED', 'actorName is required.');
    }

    let target = null;
    if (settlementId) {
      target = activeSettlements.find((s) => s.settlementId === settlementId);
      if (!target) {
        throw makeErr('ERR_UNKNOWN_OR_INACTIVE_SETTLEMENT', `Active settlement "${settlementId}" not found on "${realizationId}".`);
      }
    } else if (activeSettlements.length === 1) {
      target = activeSettlements[0];
    } else {
      throw makeErr(
        'ERR_SETTLEMENT_ID_REQUIRED_FOR_MULTI_SETTLEMENT_REVOCATION',
        `Realization "${realizationId}" has ${activeSettlements.length} active settlements; specify settlementId to revoke only the intended component.`
      );
    }

    const reg = this.#evidenceRegistry;
    if (reg && typeof reg.getRowByCanonicalHash === 'function') {
      const storedRow = reg.getRowByCanonicalHash(target.verifiedEvidenceBinding.canonicalRowHash);
      if (storedRow && typeof reg.releaseAllocation === 'function') {
        reg.releaseAllocation(storedRow, { settlementId: target.settlementId, realizationId });
      }
    }

    const now = new Date().toISOString();
    const cleanActor = String(actorName).trim();
    const cleanReason = String(reason).trim();

    const updatedSettlements = allSettlements.map((s) => {
      if (s.settlementId !== target.settlementId) return s;
      const rev = {
        ...s,
        status: 'REVOKED',
        revokedAt: now,
        revokedBy: cleanActor,
        revocationReason: cleanReason,
      };
      this.#settlementsById.set(rev.settlementId, rev);
      return rev;
    });
    this.#settlementsByActionId.set(rec.actionId, updatedSettlements);

    const correction = Object.freeze({
      ts: now,
      event: 'SETTLEMENT_REVOKED',
      settlementId: target.settlementId,
      actorName: cleanActor,
      reason: cleanReason,
      previousRealizedState: target.realizedState,
      previousObservedMinor: target.allocatedMinor,
      previousCanonicalRowHash: target.verifiedEvidenceBinding.canonicalRowHash,
      previousTransactionId: target.verifiedEvidenceBinding.transactionId,
    });

    const updated = this.#recomputeActionRecord(rec, updatedSettlements, [...(rec.correctionHistory || []), correction]);
    this.#records.set(realizationId, updated);
    return freezeRealizationRecord(updated);
  }

  #checkSettlementTrustState(s) {
    if (!this.#evidenceRegistry) return { active: true, reason: null };
    if (s.realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH) {
      const srcId = s.verifiedEvidenceBinding?.sourceId;
      const acctId = s.verifiedEvidenceBinding?.accountId;
      if (srcId && typeof this.#evidenceRegistry.isSourceCryptographicallyActive === 'function') {
        const srcStatus = this.#evidenceRegistry.isSourceCryptographicallyActive(srcId);
        if (!srcStatus.active) return srcStatus;
      }
      if (acctId && typeof this.#evidenceRegistry.isAccountCryptographicallyActive === 'function') {
        const acctStatus = this.#evidenceRegistry.isAccountCryptographicallyActive(acctId);
        if (!acctStatus.active) return acctStatus;
      }
    }
    return { active: true, reason: null };
  }

  summarize() {
    const items = [...this.#records.values()].map(freezeRealizationRecord);
    const totalsByCurrency = new Map();
    let totalStaffHoursSaved = 0;
    let suspendedSettlementCount = 0;
    const suspendedSettlementIds = [];

    for (const r of items) {
      totalStaffHoursSaved += Number(r.staffHoursSaved || 0);
      if (!totalsByCurrency.has(r.currency)) {
        totalsByCurrency.set(r.currency, {
          currency: r.currency,
          projectedMinor: 0n,
          unconfirmedExecutionMinor: 0n,
          bankConfirmedCashMinor: 0n,
          suspendedBankConfirmedCashMinor: 0n,
          humanReviewedReceiptMinor: 0n,
          userAttestedReceiptMinor: 0n,
          nonCashSettlementMinor: 0n,
          preventedLossMinor: 0n,
          realizedSavingsMinor: 0n,
        });
      }
      const b = totalsByCurrency.get(r.currency);
      const proj = BigInt(r.projectedMinor || '0');
      b.projectedMinor += proj;

      const activeSettlements = (r.settlements || []).filter((s) => s.status === 'ACTIVE');
      const isConfirmed = activeSettlements.length > 0;
      if (!isConfirmed && (r.unconfirmedNotes?.length > 0 || r.actionStatusAtRegistration === 'EXECUTED_LOCALLY')) {
        b.unconfirmedExecutionMinor += proj;
      }

      for (const s of activeSettlements) {
        const obs = BigInt(s.allocatedMinor || '0');
        if (s.realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH) {
          const trustState = this.#checkSettlementTrustState(s);
          if (!trustState.active) {
            b.suspendedBankConfirmedCashMinor += obs;
            suspendedSettlementCount += 1;
            suspendedSettlementIds.push(Object.freeze({ settlementId: s.settlementId, reason: trustState.reason }));
          } else {
            b.bankConfirmedCashMinor += obs;
          }
        } else if (s.realizedState === FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT) b.humanReviewedReceiptMinor += obs;
        else if (s.realizedState === FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT) b.userAttestedReceiptMinor += obs;
        else if (s.realizedState === FINANCIAL_VALUE_STATE.NON_CASH_SETTLEMENT) b.nonCashSettlementMinor += obs;
        else if (s.realizedState === FINANCIAL_VALUE_STATE.PREVENTED_LOSS) b.preventedLossMinor += obs;
        else if (s.realizedState === FINANCIAL_VALUE_STATE.REALIZED_OPERATIONAL_SAVINGS) b.realizedSavingsMinor += obs;
      }
    }

    // Track E: Explicitly surface unallocated money remaining on imported bank transactions
    const unallocatedByCur = new Map();
    if (this.#evidenceRegistry && typeof this.#evidenceRegistry.listTransactions === 'function') {
      for (const tx of this.#evidenceRegistry.listTransactions()) {
        if (tx.isDuplicateInSource || tx.dateQuarantined || tx.currencyQuarantined) continue;
        const rem = this.#evidenceRegistry.getUnallocatedRemainderMinor(tx);
        if (rem > 0n) {
          unallocatedByCur.set(tx.currency, (unallocatedByCur.get(tx.currency) || 0n) + rem);
        }
      }
    }
    const unallocatedBankCashByCurrency = [...unallocatedByCur.entries()].map(([cur, minor]) => ({
      currency: cur,
      unallocatedMinor: minor.toString(),
      unallocatedFormatted: formatMinorWithCurrency(minor, cur),
    }));

    const currencySummaries = [...totalsByCurrency.values()].map((b) => {
      const totalConfirmed =
        b.bankConfirmedCashMinor + b.nonCashSettlementMinor + b.preventedLossMinor + b.realizedSavingsMinor;
      const totalLocalAttested = b.humanReviewedReceiptMinor + b.userAttestedReceiptMinor;
      return {
        currency: b.currency,
        projectedMinor: b.projectedMinor.toString(),
        projectedFormatted: formatMinorWithCurrency(b.projectedMinor, b.currency),
        unconfirmedExecutionMinor: b.unconfirmedExecutionMinor.toString(),
        unconfirmedExecutionFormatted: formatMinorWithCurrency(b.unconfirmedExecutionMinor, b.currency),
        bankConfirmedCashMinor: b.bankConfirmedCashMinor.toString(),
        bankConfirmedCashFormatted: formatMinorWithCurrency(b.bankConfirmedCashMinor, b.currency),
        suspendedBankConfirmedCashMinor: b.suspendedBankConfirmedCashMinor.toString(),
        suspendedBankConfirmedCashFormatted: formatMinorWithCurrency(b.suspendedBankConfirmedCashMinor, b.currency),
        humanReviewedReceiptMinor: b.humanReviewedReceiptMinor.toString(),
        humanReviewedReceiptFormatted: formatMinorWithCurrency(b.humanReviewedReceiptMinor, b.currency),
        userAttestedReceiptMinor: b.userAttestedReceiptMinor.toString(),
        userAttestedReceiptFormatted: formatMinorWithCurrency(b.userAttestedReceiptMinor, b.currency),
        totalLocalAttestedMinor: totalLocalAttested.toString(),
        totalLocalAttestedFormatted: formatMinorWithCurrency(totalLocalAttested, b.currency),
        nonCashSettlementMinor: b.nonCashSettlementMinor.toString(),
        nonCashSettlementFormatted: formatMinorWithCurrency(b.nonCashSettlementMinor, b.currency),
        preventedLossMinor: b.preventedLossMinor.toString(),
        preventedLossFormatted: formatMinorWithCurrency(b.preventedLossMinor, b.currency),
        realizedSavingsMinor: b.realizedSavingsMinor.toString(),
        realizedSavingsFormatted: formatMinorWithCurrency(b.realizedSavingsMinor, b.currency),
        totalConfirmedRealizedMinor: totalConfirmed.toString(),
        totalConfirmedRealizedFormatted: formatMinorWithCurrency(totalConfirmed, b.currency),
      };
    });

    const allSettlements = [...this.#settlementsById.values()];
    return Object.freeze({
      recordCount: items.length,
      confirmedOutcomeCount: items.filter((r) => Boolean(r.realizedState && r.verifiedEvidenceBinding)).length,
      unconfirmedOutcomeCount: items.filter((r) => !r.realizedState || !r.verifiedEvidenceBinding).length,
      unconfirmedExecutionCount: items.filter(
        (r) => !(r.realizedState && r.verifiedEvidenceBinding) && (r.unconfirmedNotes?.length > 0 || r.actionStatusAtRegistration === 'EXECUTED_LOCALLY')
      ).length,
      revokedOutcomeCount: items.filter((r) => r.confirmationStatus === 'REVOKED_PENDING_EVIDENCE').length,
      settlementCount: allSettlements.length,
      activeSettlementCount: allSettlements.filter((s) => s.status === 'ACTIVE').length,
      revokedSettlementCount: allSettlements.filter((s) => s.status === 'REVOKED').length,
      suspendedSettlementCount,
      suspendedSettlements: Object.freeze(suspendedSettlementIds),
      totalStaffHoursSaved: Number(totalStaffHoursSaved.toFixed(2)),
      currencySummaries,
      unallocatedBankCashByCurrency,
      records: items,
    });
  }
}
