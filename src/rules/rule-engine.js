// InvoiceGuard Rules & Policy Engine — Global Extensible Rule Pack Registry
// Embeds jurisdiction/domain metadata for pure isomorphic Node + Browser execution
// while enforcing fail-closed legal sign-off gates (`BLOCKED_PENDING_LEGAL_DECISION`).
// Cycle 2.1.1 Hardening (Track F — Counsel Approval Integrity):
// - Explicitly distinguishes structured manual counsel approval records from cryptographically verified signatures.
// - Never describes plain JSON approval fields as cryptographically verified signatures.

import { IMPLEMENTATION_STATUS, LEGAL_APPROVAL_STATE } from '../platform/contracts.js';

export const COUNSEL_APPROVAL_VERIFICATION_MODE = Object.freeze({
  UNAPPROVED_BLOCKED: 'UNAPPROVED_BLOCKED',
  MANUAL_COUNSEL_APPROVAL_RECORD: 'MANUAL_COUNSEL_APPROVAL_RECORD',
  CRYPTOGRAPHICALLY_VERIFIED_SIGNATURE: 'CRYPTOGRAPHICALLY_VERIFIED_SIGNATURE',
});

export const ES_BLOCKING_DECISION_CATALOG = Object.freeze({
  'DEC-01': 'Interest accrual start date (due_date + 1 day under Ley 3/2004 Art. 5 & CC Art. 5)',
  'DEC-02': 'Interest accrual end date & bank value date inclusivity vs. posting date',
  'DEC-03': 'Day-count convention (Actual/Actual 365/366 leap year vs. fixed Actual/365)',
  'DEC-04': 'Interest principal base (Gross incl. IVA vs. Net base in private B2B)',
  'DEC-05': 'Rounding precision & policy (exact rational accumulation + single invoice rounding)',
  'DEC-06': 'Contractual interest rate precedence & Art. 9 abusive-clause 70% threshold',
  'DEC-07': 'Art. 8 EUR 40 fixed recovery-cost unit (per invoice vs. installment/shared debt unit)',
  'DEC-08': 'Ex-nunc vs. retroactive credit-note & offset principal adjustments',
  'DEC-09': 'Partial payment allocation order (principal-first vs. Art. 1173 CC interest-first)',
  'DEC-10': 'IRPF withholding tax treatment in payable principal base',
  'DEC-11': 'Statutory limitation period (Art. 1964.2 CC 5y vs. Art. 1967.4a 3y & regional derecho foral)',
});

export const GLOBAL_RULE_PACKS = Object.freeze({
  'ES-LEY-3-2004': {
    rulePackId: 'ES-LEY-3-2004',
    version: '1.1.0',
    jurisdiction: 'ES',
    scope: 'B2B_COMMERCIAL_LATE_PAYMENT',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
    blockingDecisions: Object.freeze([
      'DEC-01',
      'DEC-02',
      'DEC-03',
      'DEC-04',
      'DEC-05',
      'DEC-06',
      'DEC-07',
      'DEC-08',
      'DEC-09',
      'DEC-10',
      'DEC-11',
    ]),
    decisionCatalog: ES_BLOCKING_DECISION_CATALOG,
    primarySources: Object.freeze([
      'BOE-A-2004-21830 (Ley 3/2004)',
      'BOE-A-2013-8187 (Ley 11/2013 Art. 33)',
      'BOE-A-2023-26709 (2024 H1: 12.50%)',
      'BOE-A-2024-13089 (2024 H2: 12.25%)',
      'BOE-A-2024-27618 (2025 H1: 11.15%)',
      'BOE-A-2025-13217 (2025 H2: 10.15%)',
      'BOE-A-2025-27201 (2026 H1: 10.15%)',
      'BOE-A-2026-14327 (2026 H2: 10.40%)',
    ]),
    fixedRecoveryCents: 4000,
    statutoryRates: Object.freeze([
      { period: '2024 H1', start: '2024-01-01', end: '2024-06-30', ratePct: '12.50', rateMicros: 12500000n, pubRef: 'BOE-A-2023-26709' },
      { period: '2024 H2', start: '2024-07-01', end: '2024-12-31', ratePct: '12.25', rateMicros: 12250000n, pubRef: 'BOE-A-2024-13089' },
      { period: '2025 H1', start: '2025-01-01', end: '2025-06-30', ratePct: '11.15', rateMicros: 11150000n, pubRef: 'BOE-A-2024-27618' },
      { period: '2025 H2', start: '2025-07-01', end: '2025-12-31', ratePct: '10.15', rateMicros: 10150000n, pubRef: 'BOE-A-2025-13217' },
      { period: '2026 H1', start: '2026-01-01', end: '2026-06-30', ratePct: '10.15', rateMicros: 10150000n, pubRef: 'BOE-A-2025-27201' },
      { period: '2026 H2', start: '2026-07-01', end: '2026-12-31', ratePct: '10.40', rateMicros: 10400000n, pubRef: 'BOE-A-2026-14327' },
    ]),
    provisionalNote:
      'Spanish legal conventions DEC-01..DEC-11 remain BLOCKED_PENDING_LEGAL_DECISION until documented Spanish Commercial Counsel and Owner approval is recorded. Manual JSON approval records are administrative attestations, not cryptographically verified signatures.',
  },
  'GLOBAL-O2C-ASSURANCE': {
    rulePackId: 'GLOBAL-O2C-ASSURANCE',
    version: '1.0.0',
    jurisdiction: 'GLOBAL',
    scope: 'AR_AND_REVENUE_ASSURANCE',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: LEGAL_APPROVAL_STATE.NOT_APPLICABLE_OPERATIONAL,
    blockingDecisions: Object.freeze([]),
    parameters: {
      unbilledDeliverySlaDays: 5,
      workingCapitalAnnualCostBps: 800,
      chronicLateThresholdDays: 5,
    },
  },
  'GLOBAL-P2P-ASSURANCE': {
    rulePackId: 'GLOBAL-P2P-ASSURANCE',
    version: '1.0.0',
    jurisdiction: 'GLOBAL',
    scope: 'AP_AND_PROCUREMENT_CONTROL',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: LEGAL_APPROVAL_STATE.NOT_APPLICABLE_OPERATIONAL,
    blockingDecisions: Object.freeze([]),
    parameters: {
      duplicateDateWindowDays: 14,
      threeWayMatchTolerancePct: 0,
      splitOrderWindowHours: 48,
      splitOrderThresholdFloorRatio: 0.75,
    },
  },
  'ES-LIVA-ART80-BAD-DEBT-VAT': {
    rulePackId: 'ES-LIVA-ART80-BAD-DEBT-VAT',
    version: '0.0.0-stub',
    jurisdiction: 'ES',
    scope: 'VAT_BAD_DEBT_RECOVERY_SECOND_PRIORITY',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    legalSignOffStatus: 'UNBUILT_OUTSIDE_PHASE_1',
    blockingDecisions: Object.freeze([]),
    primarySources: Object.freeze(['Ley 37/1992 Art. 80.Cuatro LIVA']),
    notes: 'Second entitlement priority after Ley 3/2004; explicitly deferred from active calculation engine.',
  },
  'IT-DLGS-231-2002': {
    rulePackId: 'IT-DLGS-231-2002',
    version: '0.0.0-stub',
    jurisdiction: 'IT',
    scope: 'B2B_LATE_PAYMENT_ITALY',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    blockingDecisions: Object.freeze([]),
    notes: 'Repository contains FatturaPA sample XSD test fixtures only; Italian legal rule pack not yet verified.',
  },
  'PL-USTAWA-ZATORY-KSEF': {
    rulePackId: 'PL-USTAWA-ZATORY-KSEF',
    version: '0.0.0-stub',
    jurisdiction: 'PL',
    scope: 'B2B_LATE_PAYMENT_POLAND',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    blockingDecisions: Object.freeze([]),
    notes: 'Repository src/ksef.js is a held FA(3) XML builder only (not PL issuing readiness); tiered EUR 40/70/100 compensation rules deferred.',
  },
  'FR-L441-10': {
    rulePackId: 'FR-L441-10',
    version: '0.0.0-stub',
    jurisdiction: 'FR',
    scope: 'B2B_LATE_PAYMENT_FRANCE',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    blockingDecisions: Object.freeze([]),
    notes: 'French Code de Commerce Art. L441-10 statutory rate & EUR 40 indemnity rule pack deferred.',
  },
});

function isValidManualCounselApprovalRecord(record) {
  return Boolean(
    record &&
      typeof record === 'object' &&
      record.approved === true &&
      typeof record.counselName === 'string' &&
      record.counselName.trim().length > 0 &&
      typeof record.signedAt === 'string' &&
      record.signedAt.trim().length > 0 &&
      typeof record.approvalRef === 'string' &&
      record.approvalRef.trim().length > 0
  );
}

/**
 * Independently evaluates whether a rule pack's blocking legal decisions (e.g. DEC-01..DEC-11)
 * have been cleared via documented counsel approval records. Fails closed by default.
 * Explicitly reports that structured JSON approval records are manual attestations,
 * NOT cryptographically verified signatures.
 */
export function evaluateRulePackLegalClearance(rulePack, legalApprovals = {}) {
  if (!rulePack) {
    const err = new Error('ERR_MISSING_RULE_PACK_FOR_LEGAL_CLEARANCE');
    err.code = 'ERR_MISSING_RULE_PACK_FOR_LEGAL_CLEARANCE';
    throw err;
  }

  const requiredDecisions = Array.isArray(rulePack.blockingDecisions) ? [...rulePack.blockingDecisions] : [];
  if (requiredDecisions.length === 0) {
    const blockedByPackStatus = rulePack.legalSignOffStatus === LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION;
    return Object.freeze({
      rulePackId: rulePack.rulePackId,
      legalApprovalState: blockedByPackStatus
        ? LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION
        : rulePack.legalSignOffStatus || LEGAL_APPROVAL_STATE.NOT_APPLICABLE_OPERATIONAL,
      isLegallyCleared: !blockedByPackStatus,
      approvalVerificationMode: blockedByPackStatus
        ? COUNSEL_APPROVAL_VERIFICATION_MODE.UNAPPROVED_BLOCKED
        : LEGAL_APPROVAL_STATE.NOT_APPLICABLE_OPERATIONAL,
      cryptographicallyVerified: false,
      verificationDisclosure: blockedByPackStatus
        ? 'Blocked pending legal decision.'
        : 'Operational rule pack; statutory legal counsel approval not applicable.',
      unresolvedBlockingDecisions: Object.freeze([]),
      approvedDecisions: Object.freeze([]),
      unresolvedDetails: Object.freeze([]),
    });
  }

  const approvalsMap = legalApprovals && typeof legalApprovals === 'object' ? legalApprovals : {};
  const approvedDecisions = [];
  const unresolvedBlockingDecisions = [];
  const unresolvedDetails = [];
  const catalog = rulePack.decisionCatalog || ES_BLOCKING_DECISION_CATALOG;

  for (const decId of requiredDecisions) {
    if (isValidManualCounselApprovalRecord(approvalsMap[decId])) {
      approvedDecisions.push(decId);
    } else {
      unresolvedBlockingDecisions.push(decId);
      unresolvedDetails.push({
        decisionId: decId,
        description: catalog[decId] || 'Unresolved legal calculation convention requiring counsel approval',
        status: LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
      });
    }
  }

  const isLegallyCleared = unresolvedBlockingDecisions.length === 0;
  return Object.freeze({
    rulePackId: rulePack.rulePackId,
    legalApprovalState: isLegallyCleared
      ? LEGAL_APPROVAL_STATE.LEGAL_COUNSEL_CLEARED
      : LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
    isLegallyCleared,
    approvalVerificationMode: isLegallyCleared
      ? COUNSEL_APPROVAL_VERIFICATION_MODE.MANUAL_COUNSEL_APPROVAL_RECORD
      : COUNSEL_APPROVAL_VERIFICATION_MODE.UNAPPROVED_BLOCKED,
    cryptographicallyVerified: false,
    verificationDisclosure: isLegallyCleared
      ? 'Cleared by manual structured counsel approval records (administrative attestation only — NOT cryptographically verified).'
      : `Blocked pending counsel approval for [${unresolvedBlockingDecisions.join(', ')}].`,
    unresolvedBlockingDecisions: Object.freeze(unresolvedBlockingDecisions),
    approvedDecisions: Object.freeze(approvedDecisions),
    unresolvedDetails: Object.freeze(unresolvedDetails),
  });
}

export function assertRulePackLegallyCleared(rulePack, legalApprovals = {}) {
  const clearance = evaluateRulePackLegalClearance(rulePack, legalApprovals);
  if (!clearance.isLegallyCleared) {
    const err = new Error(
      `ERR_LEGAL_DECISIONS_BLOCKED: Rule pack "${rulePack.rulePackId}" cannot be treated as legally cleared while [${clearance.unresolvedBlockingDecisions.join(', ')}] remain BLOCKED_PENDING_LEGAL_DECISION`
    );
    err.code = 'ERR_LEGAL_DECISIONS_BLOCKED';
    err.unresolvedBlockingDecisions = clearance.unresolvedBlockingDecisions;
    throw err;
  }
  return clearance;
}

export class RulePackRegistry {
  constructor(packs = GLOBAL_RULE_PACKS) {
    this._packs = new Map(Object.entries(packs));
  }

  get(rulePackId) {
    return this._packs.get(rulePackId) ?? null;
  }

  list() {
    return [...this._packs.values()];
  }

  listImplemented() {
    return this.list().filter((p) => p.status === IMPLEMENTATION_STATUS.IMPLEMENTED);
  }

  evaluateLegalClearance(rulePackId, legalApprovals = {}) {
    const pack = this.get(rulePackId);
    if (!pack) {
      const err = new Error(`ERR_UNKNOWN_RULE_PACK("${rulePackId}")`);
      err.code = 'ERR_UNKNOWN_RULE_PACK';
      throw err;
    }
    return evaluateRulePackLegalClearance(pack, legalApprovals);
  }

  assertJurisdictionMatch(rulePackId, transactionJurisdiction) {
    const pack = this.get(rulePackId);
    if (!pack) {
      const err = new Error(`ERR_UNKNOWN_RULE_PACK("${rulePackId}")`);
      err.code = 'ERR_UNKNOWN_RULE_PACK';
      throw err;
    }
    if (pack.jurisdiction !== 'GLOBAL' && pack.jurisdiction !== String(transactionJurisdiction || '').toUpperCase()) {
      const err = new Error(
        `ERR_RULE_PACK_JURISDICTION_MISMATCH("${rulePackId}" is ${pack.jurisdiction}, got "${transactionJurisdiction}")`
      );
      err.code = 'ERR_RULE_PACK_JURISDICTION_MISMATCH';
      throw err;
    }
    return pack;
  }
}
