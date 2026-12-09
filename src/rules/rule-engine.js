// InvoiceGuard Rules & Policy Engine — Global Extensible Rule Pack Registry
// Embeds jurisdiction/domain metadata for pure isomorphic Node + Browser execution
// while keeping legal sign-off blocks (`BLOCKED_PENDING_LEGAL_DECISION`) strictly visible.

import { IMPLEMENTATION_STATUS } from '../platform/contracts.js';

export const GLOBAL_RULE_PACKS = Object.freeze({
  'ES-LEY-3-2004': {
    rulePackId: 'ES-LEY-3-2004',
    version: '1.1.0',
    jurisdiction: 'ES',
    scope: 'B2B_COMMERCIAL_LATE_PAYMENT',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: 'BLOCKED_PENDING_LEGAL_DECISION',
    blockingDecisions: ['DEC-01', 'DEC-02', 'DEC-03', 'DEC-04', 'DEC-05', 'DEC-06', 'DEC-07', 'DEC-08', 'DEC-09', 'DEC-10', 'DEC-11'],
    primarySources: ['BOE-A-2004-21830 (Ley 3/2004)', 'BOE-A-2025-27201', 'BOE-A-2026-14327'],
    fixedRecoveryCents: 4000,
    statutoryRates: [
      { period: '2024 H1', start: '2024-01-01', end: '2024-06-30', ratePct: '12.50', rateMicros: 12500000n, pubRef: 'BOE-A-2023-26780' },
      { period: '2024 H2', start: '2024-07-01', end: '2024-12-31', ratePct: '12.25', rateMicros: 12250000n, pubRef: 'BOE-A-2024-13054' },
      { period: '2025 H1', start: '2025-01-01', end: '2025-06-30', ratePct: '11.15', rateMicros: 11150000n, pubRef: 'BOE-A-2024-27358' },
      { period: '2025 H2', start: '2025-07-01', end: '2025-12-31', ratePct: '10.15', rateMicros: 10150000n, pubRef: 'BOE-A-2025-13407' },
      { period: '2026 H1', start: '2026-01-01', end: '2026-06-30', ratePct: '10.15', rateMicros: 10150000n, pubRef: 'BOE-A-2025-27201' },
      { period: '2026 H2', start: '2026-07-01', end: '2026-12-31', ratePct: '10.40', rateMicros: 10400000n, pubRef: 'BOE-A-2026-14327' },
    ],
    provisionalNote:
      'Spanish legal conventions DEC-01..DEC-11 remain provisional until written Spanish Counsel and Owner sign-off. Never apply outside verified ES B2B EUR scope.',
  },
  'GLOBAL-O2C-ASSURANCE': {
    rulePackId: 'GLOBAL-O2C-ASSURANCE',
    version: '1.0.0',
    jurisdiction: 'GLOBAL',
    scope: 'AR_AND_REVENUE_ASSURANCE',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: 'OPERATIONAL_HEURISTIC_REQUIRES_FINANCE_REVIEW',
    parameters: {
      unbilledDeliverySlaDays: 5,
      workingCapitalAnnualCostBps: 800, // 8.00% annual cost of capital assumption for delay drag exposure
      chronicLateThresholdDays: 5,
    },
  },
  'GLOBAL-P2P-ASSURANCE': {
    rulePackId: 'GLOBAL-P2P-ASSURANCE',
    version: '1.0.0',
    jurisdiction: 'GLOBAL',
    scope: 'AP_AND_PROCUREMENT_CONTROL',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
    legalSignOffStatus: 'OPERATIONAL_CONTROL_POLICY',
    parameters: {
      duplicateDateWindowDays: 14,
      threeWayMatchTolerancePct: 0, // Zero silent overbill tolerance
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
    primarySources: ['Ley 37/1992 Art. 80.Cuatro LIVA'],
    notes: 'Second entitlement priority after Ley 3/2004; explicitly deferred from active calculation engine.',
  },
  'IT-DLGS-231-2002': {
    rulePackId: 'IT-DLGS-231-2002',
    version: '0.0.0-stub',
    jurisdiction: 'IT',
    scope: 'B2B_LATE_PAYMENT_ITALY',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    notes: 'Repository contains FatturaPA sample XSD test fixtures only; Italian legal rule pack not yet verified.',
  },
  'PL-USTAWA-ZATORY-KSEF': {
    rulePackId: 'PL-USTAWA-ZATORY-KSEF',
    version: '0.0.0-stub',
    jurisdiction: 'PL',
    scope: 'B2B_LATE_PAYMENT_POLAND',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    notes: 'Repository src/ksef.js is a held FA(3) XML builder only (not PL issuing readiness); tiered EUR 40/70/100 compensation rules deferred.',
  },
  'FR-L441-10': {
    rulePackId: 'FR-L441-10',
    version: '0.0.0-stub',
    jurisdiction: 'FR',
    scope: 'B2B_LATE_PAYMENT_FRANCE',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    notes: 'French Code de Commerce Art. L441-10 statutory rate & EUR 40 indemnity rule pack deferred.',
  },
});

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

  assertJurisdictionMatch(rulePackId, transactionJurisdiction) {
    const pack = this.get(rulePackId);
    if (!pack) {
      throw new Error(`ERR_UNKNOWN_RULE_PACK("${rulePackId}")`);
    }
    if (pack.jurisdiction !== 'GLOBAL' && pack.jurisdiction !== String(transactionJurisdiction || '').toUpperCase()) {
      throw new Error(
        `ERR_RULE_PACK_JURISDICTION_MISMATCH("${rulePackId}" is ${pack.jurisdiction}, got "${transactionJurisdiction}")`
      );
    }
    return pack;
  }
}
