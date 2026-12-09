// InvoiceGuard Financial Intelligence — Common Value Finding Contract & State-Separated Rollup
// Enforces non-commingling across estimated exposure, candidate opportunities, verified value,
// prevented losses, and bank-confirmed cash.

import {
  CONFIDENCE_LEVEL,
  createMoneyBucketMap,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  isActionableVerifiedState,
  isCandidateOrExposureState,
  isRealizedState,
  normalizeCurrency,
} from '../platform/contracts.js';

export const HUMAN_REVIEW_STATE = Object.freeze({
  REQUIRED_UNREVIEWED: 'REQUIRED_UNREVIEWED',
  APPROVED_BY_HUMAN: 'APPROVED_BY_HUMAN',
  REJECTED_FALSE_POSITIVE: 'REJECTED_FALSE_POSITIVE',
  NOT_REQUIRED_EXPOSURE_ONLY: 'NOT_REQUIRED_EXPOSURE_ONLY',
});

export const FINDING_DIRECTION = Object.freeze({
  RECOVERY_INFLOW: 'RECOVERY_INFLOW',
  LOSS_PREVENTION: 'LOSS_PREVENTION',
  WORKING_CAPITAL_UNLOCK: 'WORKING_CAPITAL_UNLOCK',
  PROCESS_COST_SAVINGS: 'PROCESS_COST_SAVINGS',
});

export function createFinancialFinding({
  findingId,
  engineId,
  findingType,
  direction = FINDING_DIRECTION.RECOVERY_INFLOW,
  tenantId,
  entityId = null,
  processDomain = 'GENERAL',
  objectIds = [],
  counterpartyName = null,
  counterpartyTaxId = null,
  currency = 'EUR',
  amountMinor = 0n,
  financialState,
  confidence = CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
  rulePackId,
  ruleVersion,
  legalSignOffStatus = null,
  legalApprovalState = null,
  unresolvedBlockingDecisions = [],
  humanReviewState = HUMAN_REVIEW_STATE.REQUIRED_UNREVIEWED,
  title,
  explanation,
  recommendedIntervention,
  effortLevel = 'LOW',
  reversibility = 'HIGH',
  evidence,
  metadata = {},
}) {
  if (!findingId || !engineId || !findingType || !title) {
    throw new Error('ERR_INVALID_FINANCIAL_FINDING_CONTRACT');
  }
  if (!Object.values(FINANCIAL_VALUE_STATE).includes(financialState)) {
    throw new Error(`ERR_INVALID_FINANCIAL_STATE("${financialState}")`);
  }
  if (typeof amountMinor === 'number' && !Number.isInteger(amountMinor)) {
    throw new Error(`ERR_FLOAT_AMOUNT_FORBIDDEN("${amountMinor}")`);
  }
  const cleanCurrency = normalizeCurrency(currency);
  const minor = BigInt(amountMinor);
  const normalizedBlockers = Array.isArray(unresolvedBlockingDecisions)
    ? [...new Set(unresolvedBlockingDecisions.map((d) => String(d)))]
    : [];

  return {
    findingId: String(findingId),
    engineId: String(engineId),
    findingType: String(findingType),
    direction,
    tenantId: String(tenantId),
    entityId,
    processDomain,
    objectIds: [...new Set(objectIds)],
    counterpartyName,
    counterpartyTaxId,
    currency: cleanCurrency,
    amountMinor: minor.toString(),
    amountFormatted: formatMinorWithCurrency(minor, cleanCurrency),
    financialState,
    confidence,
    rulePackId,
    ruleVersion,
    legalSignOffStatus,
    legalApprovalState: legalApprovalState || legalSignOffStatus || null,
    unresolvedBlockingDecisions: normalizedBlockers,
    humanReviewState,
    title,
    explanation,
    recommendedIntervention,
    effortLevel,
    reversibility,
    evidence,
    metadata,
  };
}

/**
 * Separates verified value, prevented-loss candidates, unverified candidates,
 * working-capital exposure, and confirmed realized value strictly per currency.
 */
export function rollupFinancialFindings(findings = []) {
  const buckets = createMoneyBucketMap();
  const byEngine = {};
  const byDirection = {};
  const currencyTotalsSeparated = new Map();

  const ensureCurrencySummary = (cur) => {
    if (!currencyTotalsSeparated.has(cur)) {
      currencyTotalsSeparated.set(cur, {
        currency: cur,
        verifiedValueMinor: 0n,
        candidateOpportunityMinor: 0n,
        estimatedExposureMinor: 0n,
        realizedOrPreventedMinor: 0n,
        verifiedCount: 0,
        candidateCount: 0,
        exposureCount: 0,
        realizedCount: 0,
      });
    }
    return currencyTotalsSeparated.get(cur);
  };

  for (const f of findings) {
    if (f.humanReviewState === HUMAN_REVIEW_STATE.REJECTED_FALSE_POSITIVE) continue;
    const minor = BigInt(f.amountMinor);
    buckets.add(f.financialState, f.currency, minor);

    byEngine[f.engineId] = (byEngine[f.engineId] ?? 0) + 1;
    byDirection[f.direction] = (byDirection[f.direction] ?? 0) + 1;

    const cs = ensureCurrencySummary(f.currency);
    if (isActionableVerifiedState(f.financialState)) {
      cs.verifiedValueMinor += minor;
      cs.verifiedCount++;
    } else if (f.financialState === FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY) {
      cs.candidateOpportunityMinor += minor;
      cs.candidateCount++;
    } else if (isCandidateOrExposureState(f.financialState)) {
      cs.estimatedExposureMinor += minor;
      cs.exposureCount++;
    } else if (isRealizedState(f.financialState)) {
      cs.realizedOrPreventedMinor += minor;
      cs.realizedCount++;
    }
  }

  const byCurrency = [...currencyTotalsSeparated.values()]
    .sort((a, b) => a.currency.localeCompare(b.currency))
    .map((c) => ({
      currency: c.currency,
      verifiedValueFormatted: formatMinorWithCurrency(c.verifiedValueMinor, c.currency),
      candidateOpportunityFormatted: formatMinorWithCurrency(c.candidateOpportunityMinor, c.currency),
      estimatedExposureFormatted: formatMinorWithCurrency(c.estimatedExposureMinor, c.currency),
      realizedOrPreventedFormatted: formatMinorWithCurrency(c.realizedOrPreventedMinor, c.currency),
      verifiedCount: c.verifiedCount,
      candidateCount: c.candidateCount,
      exposureCount: c.exposureCount,
      realizedCount: c.realizedCount,
    }));

  return {
    totalActiveFindings: findings.filter((f) => f.humanReviewState !== HUMAN_REVIEW_STATE.REJECTED_FALSE_POSITIVE).length,
    stateBuckets: buckets.entries(),
    byCurrency,
    byEngine,
    byDirection,
  };
}
