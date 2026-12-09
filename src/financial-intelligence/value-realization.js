// InvoiceGuard Value Realization Layer — Before/After Outcome Attribution Ledger
// Strictly distinguishes Projected/Simulated expectations from Bank/Document-Confirmed Realized Value.

import {
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  isRealizedState,
  normalizeCurrency,
} from '../platform/contracts.js';

export const ATTRIBUTION_QUALITY = Object.freeze({
  BANK_STATEMENT_CONFIRMED: 'BANK_STATEMENT_CONFIRMED',
  DOCUMENT_CREDIT_CONFIRMED: 'DOCUMENT_CREDIT_CONFIRMED',
  PREVENTED_DUPLICATE_CONFIRMED: 'PREVENTED_DUPLICATE_CONFIRMED',
  COHORT_PROCESS_MEASUREMENT: 'COHORT_PROCESS_MEASUREMENT',
  NOT_YET_OBSERVED: 'NOT_YET_OBSERVED',
});

export class ValueRealizationLedger {
  constructor(initialRecords = []) {
    this.records = new Map();
    for (const r of initialRecords) this.records.set(r.realizationId, r);
  }

  registerActionBaseline(action) {
    const id = `REAL-${action.actionId}`;
    if (this.records.has(id)) return this.records.get(id);
    const currency = normalizeCurrency(action.currency || 'EUR');
    const rec = {
      realizationId: id,
      actionId: action.actionId,
      findingId: action.findingId,
      title: action.title,
      currency,
      projectedMinor: String(action.expectedImpactMinor || '0'),
      projectedFormatted: formatMinorWithCurrency(BigInt(action.expectedImpactMinor || '0'), currency),
      observedRealizedMinor: '0',
      observedRealizedFormatted: formatMinorWithCurrency(0n, currency),
      realizedState: null,
      attributionQuality: ATTRIBUTION_QUALITY.NOT_YET_OBSERVED,
      staffHoursSaved: 0,
      evidenceRef: null,
      recordedBy: null,
      observedAt: null,
    };
    this.records.set(id, rec);
    return rec;
  }

  recordObservedOutcome({
    actionId,
    observedMinor,
    currency = 'EUR',
    realizedState,
    attributionQuality = ATTRIBUTION_QUALITY.DOCUMENT_CREDIT_CONFIRMED,
    staffHoursSaved = 0,
    evidenceRef,
    recordedBy,
  }) {
    if (!isRealizedState(realizedState)) {
      throw new Error(
        `ERR_INVALID_REALIZED_STATE("${realizedState}"): Must be BANK_CONFIRMED_CASH, NON_CASH_SETTLEMENT, PREVENTED_LOSS, or REALIZED_OPERATIONAL_SAVINGS`
      );
    }
    if (!evidenceRef || !recordedBy) {
      throw new Error('ERR_REALIZATION_EVIDENCE_AND_RECORDER_REQUIRED');
    }
    const id = `REAL-${actionId}`;
    const prev = this.records.get(id);
    const cleanCur = normalizeCurrency(prev?.currency || currency);
    const minor = BigInt(observedMinor);
    const updated = {
      ...(prev || {
        realizationId: id,
        actionId,
        findingId: null,
        title: actionId,
        currency: cleanCur,
        projectedMinor: minor.toString(),
        projectedFormatted: formatMinorWithCurrency(minor, cleanCur),
      }),
      observedRealizedMinor: minor.toString(),
      observedRealizedFormatted: formatMinorWithCurrency(minor, cleanCur),
      realizedState,
      attributionQuality,
      staffHoursSaved: Number(staffHoursSaved || 0),
      evidenceRef: String(evidenceRef),
      recordedBy: String(recordedBy),
      observedAt: new Date().toISOString(),
    };
    this.records.set(id, updated);
    return updated;
  }

  summarize() {
    const items = [...this.records.values()];
    const totalsByCurrency = new Map();
    let totalStaffHoursSaved = 0;

    for (const r of items) {
      totalStaffHoursSaved += Number(r.staffHoursSaved || 0);
      if (!totalsByCurrency.has(r.currency)) {
        totalsByCurrency.set(r.currency, {
          currency: r.currency,
          projectedMinor: 0n,
          bankConfirmedCashMinor: 0n,
          nonCashSettlementMinor: 0n,
          preventedLossMinor: 0n,
          realizedSavingsMinor: 0n,
        });
      }
      const b = totalsByCurrency.get(r.currency);
      b.projectedMinor += BigInt(r.projectedMinor || '0');
      const obs = BigInt(r.observedRealizedMinor || '0');
      if (r.realizedState === FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH) b.bankConfirmedCashMinor += obs;
      else if (r.realizedState === FINANCIAL_VALUE_STATE.NON_CASH_SETTLEMENT) b.nonCashSettlementMinor += obs;
      else if (r.realizedState === FINANCIAL_VALUE_STATE.PREVENTED_LOSS) b.preventedLossMinor += obs;
      else if (r.realizedState === FINANCIAL_VALUE_STATE.REALIZED_OPERATIONAL_SAVINGS) b.realizedSavingsMinor += obs;
    }

    const currencySummaries = [...totalsByCurrency.values()].map((b) => {
      const totalConfirmed =
        b.bankConfirmedCashMinor + b.nonCashSettlementMinor + b.preventedLossMinor + b.realizedSavingsMinor;
      return {
        currency: b.currency,
        projectedFormatted: formatMinorWithCurrency(b.projectedMinor, b.currency),
        bankConfirmedCashFormatted: formatMinorWithCurrency(b.bankConfirmedCashMinor, b.currency),
        nonCashSettlementFormatted: formatMinorWithCurrency(b.nonCashSettlementMinor, b.currency),
        preventedLossFormatted: formatMinorWithCurrency(b.preventedLossMinor, b.currency),
        realizedSavingsFormatted: formatMinorWithCurrency(b.realizedSavingsMinor, b.currency),
        totalConfirmedRealizedFormatted: formatMinorWithCurrency(totalConfirmed, b.currency),
      };
    });

    return {
      recordCount: items.length,
      confirmedOutcomeCount: items.filter((r) => Boolean(r.realizedState)).length,
      totalStaffHoursSaved: Number(totalStaffHoursSaved.toFixed(2)),
      currencySummaries,
      records: items,
    };
  }
}
