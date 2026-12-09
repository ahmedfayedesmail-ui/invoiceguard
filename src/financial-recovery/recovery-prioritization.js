// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Recovery work prioritization.
//
// Finance teams cannot chase everything. This module orders recovery work using
// only observable, evidence-backed factors: how ready the evidence is, how large
// the amount is within its own currency, how close a supplied recovery deadline
// is, how responsive the supplier has been, and whether the issue keeps
// recurring in control runs.
//
// It deliberately does NOT invent expected value, probability of recovery, ROI
// or revenue forecasts. The output is an ordered work queue with the factors
// shown, so a human can disagree with the order and see why it was produced.

import {
  assertScopeIsolation,
  moneySnapshot,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';
import {
  DEADLINE_STATE,
  EVIDENCE_READINESS_LEVEL,
} from './evidence-readiness.js';

export const PRIORITY_BAND = Object.freeze({
  DO_FIRST: 'DO_FIRST',
  DO_NEXT: 'DO_NEXT',
  EVIDENCE_FIRST: 'EVIDENCE_FIRST',
  WATCH: 'WATCH',
});

const READINESS_WEIGHT = Object.freeze({
  [EVIDENCE_READINESS_LEVEL.CLAIM_READY]: 40,
  [EVIDENCE_READINESS_LEVEL.NEARLY_READY]: 28,
  [EVIDENCE_READINESS_LEVEL.NEEDS_EVIDENCE]: 12,
  [EVIDENCE_READINESS_LEVEL.INSUFFICIENT]: 4,
});

const DEADLINE_WEIGHT = Object.freeze({
  [DEADLINE_STATE.LAPSED]: 10,
  [DEADLINE_STATE.URGENT]: 35,
  [DEADLINE_STATE.APPROACHING]: 20,
  [DEADLINE_STATE.COMFORTABLE]: 6,
  [DEADLINE_STATE.UNKNOWN]: 8,
});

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

function absMinor(value) {
  const amount = BigInt(value);

  return amount < 0n ? -amount : amount;
}

// Amount weight is computed inside one currency only: each item is ranked
// against the largest item of the SAME currency. No FX conversion, no pooling.
function amountWeight(amountMinor, maxMinorForCurrency) {
  if (!amountMinor || !maxMinorForCurrency || maxMinorForCurrency === 0n) {
    return 0;
  }

  const ratio =
    Number((absMinor(amountMinor) * 1000n) / maxMinorForCurrency) / 1000;

  return Math.round(Math.min(1, Math.max(0, ratio)) * 25);
}

function responsivenessWeight(indicator) {
  if (!indicator || indicator.reportable !== true || indicator.point === null) {
    return 0;
  }

  // A supplier that historically responds is cheaper to pursue; a supplier that
  // rarely responds is not penalised to zero, because the amount may still
  // warrant escalation to a human.
  return Math.round(indicator.point * 10);
}

function recurrenceWeight(signatureCount) {
  if (!signatureCount) return 0;
  if (signatureCount >= 4) return 10;
  if (signatureCount >= 2) return 6;

  return 2;
}

function band({ readinessLevel, deadlineState, score }) {
  if (
    deadlineState === DEADLINE_STATE.URGENT &&
    readinessLevel === EVIDENCE_READINESS_LEVEL.CLAIM_READY
  ) {
    return PRIORITY_BAND.DO_FIRST;
  }

  if (
    readinessLevel === EVIDENCE_READINESS_LEVEL.NEEDS_EVIDENCE ||
    readinessLevel === EVIDENCE_READINESS_LEVEL.INSUFFICIENT
  ) {
    return PRIORITY_BAND.EVIDENCE_FIRST;
  }

  if (score >= 60) return PRIORITY_BAND.DO_FIRST;
  if (score >= 35) return PRIORITY_BAND.DO_NEXT;

  return PRIORITY_BAND.WATCH;
}

export function buildRecoveryWorkQueue({
  scope,
  readinessBoard,
  supplierPortfolio = null,
  recurrenceSummary = null,
  maxItems = 100,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!readinessBoard?.readinessBoardId) {
    fail('ERR_RECOVERY_PRIORITIZATION_READINESS_BOARD_REQUIRED');
  }

  assertScopeIsolation(
    normalizedScope,
    readinessBoard.scope,
    `readiness board ${readinessBoard.readinessBoardId}`,
  );

  if (supplierPortfolio) {
    assertScopeIsolation(
      normalizedScope,
      supplierPortfolio.scope,
      `supplier portfolio ${supplierPortfolio.portfolioOverviewId}`,
    );
  }

  if (recurrenceSummary) {
    assertScopeIsolation(
      normalizedScope,
      recurrenceSummary.scope,
      `recurrence summary ${recurrenceSummary.recurringSummaryId}`,
    );
  }

  const assessments = safeArray(readinessBoard.assessments);
  const maxByCurrency = new Map();

  for (const assessment of assessments) {
    const currency = assessment.amount?.currency;

    if (!currency) continue;

    const magnitude = absMinor(assessment.amount.amountMinor);
    const current = maxByCurrency.get(currency) || 0n;

    if (magnitude > current) {
      maxByCurrency.set(currency, magnitude);
    }
  }

  const responsivenessBySupplier = new Map();

  for (const profile of safeArray(supplierPortfolio?.profiles)) {
    const indicator = safeArray(profile.indicators).find(
      (item) => item.indicator === 'RECOVERY_RESPONSIVENESS',
    );

    responsivenessBySupplier.set(profile.supplierKey, indicator || null);
  }

  const recurrenceBySupplier = new Map(
    safeArray(recurrenceSummary?.supplierPatterns).map((pattern) => [
      pattern.supplierKey,
      pattern.recurringSignatureCount,
    ]),
  );

  const items = assessments.map((assessment) => {
    const readinessPoints =
      READINESS_WEIGHT[assessment.readinessLevel] ?? 0;
    const deadlinePoints = DEADLINE_WEIGHT[assessment.deadlineState] ?? 0;
    const amountPoints = assessment.amount
      ? amountWeight(
          assessment.amount.amountMinor,
          maxByCurrency.get(assessment.amount.currency) || 0n,
        )
      : 0;
    const responsivenessIndicator = responsivenessBySupplier.get(
      assessment.supplierKey,
    );
    const responsivenessPoints = responsivenessWeight(responsivenessIndicator);
    const recurrencePoints = recurrenceWeight(
      recurrenceBySupplier.get(assessment.supplierKey),
    );
    const score =
      readinessPoints +
      deadlinePoints +
      amountPoints +
      responsivenessPoints +
      recurrencePoints;
    const priorityBand = band({
      readinessLevel: assessment.readinessLevel,
      deadlineState: assessment.deadlineState,
      score,
    });

    return deepFreeze({
      workItemId: stableRecoveryId('RWORKITEM', {
        scope: normalizedScope,
        opportunityId: assessment.opportunityId,
        readinessBoardId: readinessBoard.readinessBoardId,
      }),
      scope: normalizedScope,
      opportunityId: assessment.opportunityId,
      type: assessment.type,
      supplierKey: assessment.supplierKey,
      currency: assessment.currency || assessment.amount?.currency || null,
      amount: assessment.amount || null,
      readinessLevel: assessment.readinessLevel,
      missingRequirements: assessment.missingRequirements,
      deadlineState: assessment.deadlineState,
      deadlineDate: assessment.deadlineDate,
      deadlineDaysRemaining: assessment.deadlineDaysRemaining,
      priorityBand,
      orderingScore: score,
      orderingFactors: deepFreeze({
        evidenceReadiness: readinessPoints,
        deadline: deadlinePoints,
        amountWithinCurrency: amountPoints,
        supplierResponsiveness: responsivenessPoints,
        recurrence: recurrencePoints,
      }),
      responsivenessSampleSize:
        responsivenessIndicator?.sampleSize ?? 0,
      responsivenessReportable:
        responsivenessIndicator?.reportable === true,
      suggestedNextStep:
        priorityBand === PRIORITY_BAND.EVIDENCE_FIRST
          ? `Collect missing evidence: ${safeArray(
              assessment.missingRequirements,
            ).join(', ') || 'source documents'}.`
          : assessment.deadlineState === DEADLINE_STATE.LAPSED
            ? 'The supplied recovery deadline has passed; confirm with a human reviewer whether any recovery path remains before contacting the supplier.'
            : 'Prepare a supplier communication draft for human review.',
    });
  });

  const bandOrder = {
    [PRIORITY_BAND.DO_FIRST]: 0,
    [PRIORITY_BAND.DO_NEXT]: 1,
    [PRIORITY_BAND.EVIDENCE_FIRST]: 2,
    [PRIORITY_BAND.WATCH]: 3,
  };

  const ordered = items
    .sort(
      (left, right) =>
        bandOrder[left.priorityBand] - bandOrder[right.priorityBand] ||
        right.orderingScore - left.orderingScore ||
        left.opportunityId.localeCompare(right.opportunityId),
    )
    .slice(0, Math.max(0, maxItems));

  const totalsByBandAndCurrency = new Map();

  for (const item of ordered) {
    if (!item.amount?.currency) continue;

    const key = [item.priorityBand, item.amount.currency].join('::');

    if (!totalsByBandAndCurrency.has(key)) {
      totalsByBandAndCurrency.set(key, {
        priorityBand: item.priorityBand,
        currency: item.amount.currency,
        amountMinor: 0n,
        itemCount: 0,
      });
    }

    const entry = totalsByBandAndCurrency.get(key);

    entry.amountMinor += absMinor(item.amount.amountMinor);
    entry.itemCount += 1;
  }

  return deepFreeze({
    workQueueId: stableRecoveryId('RWORKQUEUE', {
      scope: normalizedScope,
      readinessBoardId: readinessBoard.readinessBoardId,
      itemIds: ordered.map((item) => item.workItemId),
    }),
    scope: normalizedScope,
    readinessBoardId: readinessBoard.readinessBoardId,
    sessionId: readinessBoard.sessionId,
    asOfDate: readinessBoard.asOfDate,
    itemCount: ordered.length,
    truncated: items.length > ordered.length,
    items: Object.freeze(ordered),
    totalsByBandAndCurrency: Object.freeze(
      [...totalsByBandAndCurrency.values()]
        .sort(
          (left, right) =>
            bandOrder[left.priorityBand] - bandOrder[right.priorityBand] ||
            left.currency.localeCompare(right.currency),
        )
        .map((entry) =>
          deepFreeze({
            priorityBand: entry.priorityBand,
            currency: entry.currency,
            potentialAmount: moneySnapshot(entry.amountMinor, entry.currency),
            itemCount: entry.itemCount,
          }),
        ),
    ),
    orderingPolicy: deepFreeze({
      method: 'TRANSPARENT_ADDITIVE_FACTORS_NO_PROBABILITY_OR_EXPECTED_VALUE',
      weights: {
        evidenceReadiness: READINESS_WEIGHT,
        deadline: DEADLINE_WEIGHT,
        amountWithinCurrencyMax: 25,
        supplierResponsivenessMax: 10,
        recurrenceMax: 10,
      },
    }),
    limitations: Object.freeze([
      'The ordering score is a transparent work-ordering aid, not a probability of recovery or an expected value.',
      'Amounts are compared only within the same currency; no FX conversion or cross-currency totals are used.',
      'Band totals are potential amounts by evidence state, not recovered cash or realized savings.',
      'Supplier responsiveness contributes only when its indicator has a reportable sample.',
    ]),
  });
}

export function selectWorkItemsForReviewer({
  scope,
  workQueue,
  priorityBands = [PRIORITY_BAND.DO_FIRST, PRIORITY_BAND.DO_NEXT],
  supplierKey = null,
  currency = null,
  limit = 20,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!workQueue?.workQueueId) {
    fail('ERR_RECOVERY_PRIORITIZATION_WORK_QUEUE_REQUIRED');
  }

  assertScopeIsolation(
    normalizedScope,
    workQueue.scope,
    `work queue ${workQueue.workQueueId}`,
  );

  const bands = new Set(safeArray(priorityBands));
  const supplier = optionalText(supplierKey);
  const selectedCurrency = optionalText(currency);

  return Object.freeze(
    safeArray(workQueue.items)
      .filter(
        (item) =>
          bands.has(item.priorityBand) &&
          (!supplier || item.supplierKey === supplier) &&
          (!selectedCurrency || item.currency === selectedCurrency),
      )
      .slice(0, Math.max(0, limit)),
  );
}
