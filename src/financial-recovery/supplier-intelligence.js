// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Supplier-level financial behaviour and control intelligence.
//
// Financial truth invariants:
// - Indicators are built only from the tenant's own authorized data within
//   the supplied scope. Never pooled across tenants or Gestoría clients.
// - Every indicator discloses sample size and an uncertainty interval.
// - Monetary values use exact integer arithmetic. Ratios and intervals are
//   statistics, not money, and are labelled as such.
// - No composite "risk score" hides weak evidence. Each indicator stands alone
//   with its own evidence coverage.
// - Language stays neutral: discrepancy, pattern, unresolved item. Never fraud.

import {
  assertScopeIsolation,
  daysBetweenIso,
  MATCH_STATE,
  moneySnapshot,
  normalizeScope,
  optionalText,
  RECONCILIATION_VALUE_STATE,
  stableRecoveryId,
} from './contracts.js';

export const SUPPLIER_INDICATOR =
  Object.freeze({
    STATEMENT_LINE_AGREEMENT:
      'STATEMENT_LINE_AGREEMENT',
    PAYMENT_TIMELINESS:
      'PAYMENT_TIMELINESS',
    CREDIT_NOTE_FOLLOW_THROUGH:
      'CREDIT_NOTE_FOLLOW_THROUGH',
    DUPLICATE_OBLIGATION_FREQUENCY:
      'DUPLICATE_OBLIGATION_FREQUENCY',
    UNRESOLVED_ITEM_AGING:
      'UNRESOLVED_ITEM_AGING',
    PRICE_VARIANCE_TREND:
      'PRICE_VARIANCE_TREND',
    QUANTITY_VARIANCE_TREND:
      'QUANTITY_VARIANCE_TREND',
    RECOVERY_RESPONSIVENESS:
      'RECOVERY_RESPONSIVENESS',
  });

export const EVIDENCE_STRENGTH = Object.freeze({
  INSUFFICIENT_SAMPLE:
    'INSUFFICIENT_SAMPLE',
  LOW: 'LOW',
  MODERATE: 'MODERATE',
  STRONG: 'STRONG',
});

const MINIMUM_SAMPLE_FOR_INDICATOR = 5;
const MODERATE_SAMPLE = 15;
const STRONG_SAMPLE = 40;
const Z_95 = 1.959964;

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

function sortedUnique(values) {
  return [...new Set(values.filter(Boolean))].sort();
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

function normalizeIsoDate(value, code) {
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  const parsed = Date.parse(
    text.length === 10
      ? `${text}T00:00:00.000Z`
      : text,
  );

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed)
    .toISOString()
    .slice(0, 10);
}

function supplierKeyOf(record) {
  return (
    optionalText(record?.supplierKey) ||
    optionalText(record?.supplierIdentity?.key) ||
    optionalText(record?.supplier?.key) ||
    (record?.supplierAccountId
      ? `ACCOUNT:${record.supplierAccountId}`
      : null) ||
    (record?.supplierId
      ? `SUPPLIER:${record.supplierId}`
      : null) ||
    null
  );
}

// Wilson score interval. These are statistics about counts, not money, so
// floating point is acceptable here. Results are rounded to 4 decimals.
function wilsonInterval(successes, trials) {
  if (trials <= 0) {
    return Object.freeze({
      point: null,
      lower: null,
      upper: null,
    });
  }

  const p = successes / trials;
  const z2 = Z_95 * Z_95;
  const denominator = 1 + z2 / trials;
  const centre = p + z2 / (2 * trials);
  const margin =
    Z_95 *
    Math.sqrt(
      (p * (1 - p)) / trials +
        z2 / (4 * trials * trials),
    );

  const round = (value) =>
    Math.round(value * 10_000) / 10_000;

  return Object.freeze({
    point: round(p),
    lower: round(
      Math.max(0, (centre - margin) / denominator),
    ),
    upper: round(
      Math.min(1, (centre + margin) / denominator),
    ),
  });
}

function evidenceStrength(sampleSize) {
  if (sampleSize < MINIMUM_SAMPLE_FOR_INDICATOR) {
    return EVIDENCE_STRENGTH.INSUFFICIENT_SAMPLE;
  }

  if (sampleSize < MODERATE_SAMPLE) {
    return EVIDENCE_STRENGTH.LOW;
  }

  if (sampleSize < STRONG_SAMPLE) {
    return EVIDENCE_STRENGTH.MODERATE;
  }

  return EVIDENCE_STRENGTH.STRONG;
}

function proportionIndicator({
  indicator,
  supplierKey,
  successes,
  trials,
  description,
  evidenceReferences,
  periodCoverage,
}) {
  const interval = wilsonInterval(successes, trials);
  const strength = evidenceStrength(trials);

  return deepFreeze({
    indicator,
    supplierKey,
    kind: 'PROPORTION',
    description,
    sampleSize: trials,
    observedCount: successes,
    point: interval.point,
    confidenceInterval95: {
      lower: interval.lower,
      upper: interval.upper,
    },
    evidenceStrength: strength,
    reportable:
      strength !==
      EVIDENCE_STRENGTH.INSUFFICIENT_SAMPLE,
    periodCoverage,
    evidenceReferences:
      Object.freeze(evidenceReferences),
    limitations: Object.freeze([
      strength ===
      EVIDENCE_STRENGTH.INSUFFICIENT_SAMPLE
        ? `Fewer than ${MINIMUM_SAMPLE_FOR_INDICATOR} observations; the indicator is shown for transparency only and must not be used for supplier judgement.`
        : 'The 95% interval reflects sampling uncertainty only, not data quality or missing sources.',
      'Ratios are statistics, not monetary values.',
    ]),
  });
}

function normalizeReconciliations(
  scope,
  reconciliations,
) {
  return safeArray(reconciliations).map(
    (reconciliation) => {
      if (!reconciliation?.reconciliationId) {
        fail(
          'ERR_SUPPLIER_INTELLIGENCE_RECONCILIATION_ID_REQUIRED',
        );
      }

      assertScopeIsolation(
        scope,
        reconciliation.scope,
        `reconciliation ${reconciliation.reconciliationId}`,
      );

      return reconciliation;
    },
  );
}

function normalizeLines(scope, lines) {
  return safeArray(lines).map((line) => {
    if (line?.scope) {
      assertScopeIsolation(
        scope,
        line.scope,
        `source line ${line.lineId}`,
      );
    }

    return line;
  });
}

function normalizeCases(scope, cases) {
  return safeArray(cases).map((caseRecord) => {
    if (!caseRecord?.caseId) {
      fail(
        'ERR_SUPPLIER_INTELLIGENCE_CASE_ID_REQUIRED',
      );
    }

    assertScopeIsolation(
      scope,
      caseRecord.scope,
      `recovery case ${caseRecord.caseId}`,
    );

    return caseRecord;
  });
}

function recordEvidenceRefs(record) {
  return safeArray(record?.evidence).map(
    (reference) =>
      Object.freeze({
        evidenceId:
          optionalText(reference.evidenceId),
        sourceId: optionalText(reference.sourceId),
        sourceSha256:
          optionalText(reference.sourceSha256),
        rowNumber: reference.rowNumber ?? null,
        lineId: optionalText(reference.lineId),
      }),
  );
}

function lineSupplierKey(line, aliasIndex) {
  const direct = supplierKeyOf(line);

  if (direct && aliasIndex.has(direct)) {
    return aliasIndex.get(direct);
  }

  return direct;
}

function buildAliasIndex(supplierAliases) {
  const index = new Map();

  for (const alias of safeArray(supplierAliases)) {
    const canonical = optionalText(
      alias?.canonicalSupplierKey,
    );

    if (!canonical) continue;

    for (const key of safeArray(alias.aliasKeys)) {
      const text = optionalText(key);

      if (text) {
        index.set(text, canonical);
      }
    }

    index.set(canonical, canonical);
  }

  return index;
}

function statementAgreementIndicator({
  supplierKey,
  reconciliations,
  matchesBySupplier,
  exceptionsBySupplier,
}) {
  const matches = matchesBySupplier.get(supplierKey) || [];
  const exceptions =
    exceptionsBySupplier.get(supplierKey) || [];
  const statementLayerMatches = matches.filter(
    (match) =>
      String(match.layer || '').includes(
        'STATEMENT',
      ),
  );
  const agreed = statementLayerMatches.filter(
    (match) =>
      match.state === MATCH_STATE.MATCHED &&
      match.requiresHumanDecision !== true,
  ).length;
  const statementExceptions = exceptions.filter(
    (exception) =>
      String(exception.layer || '').includes(
        'STATEMENT',
      ) ||
      String(exception.exceptionClass || '')
        .toUpperCase()
        .includes('STATEMENT'),
  ).length;
  const trials =
    statementLayerMatches.length + statementExceptions;

  return proportionIndicator({
    indicator:
      SUPPLIER_INDICATOR.STATEMENT_LINE_AGREEMENT,
    supplierKey,
    successes: agreed,
    trials,
    description:
      'Share of supplier statement lines that reconciled deterministically without an exception or human decision.',
    evidenceReferences: [
      ...statementLayerMatches.flatMap(
        recordEvidenceRefs,
      ),
      ...exceptions.flatMap(recordEvidenceRefs),
    ].slice(0, 200),
    periodCoverage: sortedUnique(
      reconciliations.map(
        (reconciliation) =>
          reconciliation.periodId ||
          reconciliation.asOfDate ||
          reconciliation.statementDate,
      ),
    ),
  });
}

function paymentTimelinessIndicator({
  supplierKey,
  lines,
  aliasIndex,
}) {
  const obligations = lines.filter(
    (line) =>
      lineSupplierKey(line, aliasIndex) ===
        supplierKey &&
      String(line.lineKind || '').toUpperCase() ===
        'INVOICE' &&
      line.dueDate,
  );
  const paymentsByReference = new Map();

  for (const line of lines) {
    if (
      lineSupplierKey(line, aliasIndex) !==
        supplierKey ||
      String(line.lineKind || '').toUpperCase() !==
        'PAYMENT'
    ) {
      continue;
    }

    for (const reference of [
      line.normalizedReference,
      ...safeArray(line.allocationReferences),
    ]) {
      const text = optionalText(reference);

      if (!text) continue;

      const paymentDate =
        line.valueDate ||
        line.postingDate ||
        line.documentDate;

      if (!paymentDate) continue;

      const existing =
        paymentsByReference.get(text);

      if (!existing || paymentDate < existing) {
        paymentsByReference.set(text, paymentDate);
      }
    }
  }

  let observed = 0;
  let onTime = 0;
  const evidence = [];
  const lateDays = [];

  for (const obligation of obligations) {
    const paymentDate = paymentsByReference.get(
      optionalText(obligation.normalizedReference),
    );

    if (!paymentDate) continue;

    observed += 1;
    evidence.push(...recordEvidenceRefs(obligation));

    const days = daysBetweenIso(
      obligation.dueDate,
      paymentDate,
    );

    if (Number.isFinite(days)) {
      lateDays.push(days);

      if (days <= 0) {
        onTime += 1;
      }
    }
  }

  const sortedLate = [...lateDays].sort(
    (left, right) => left - right,
  );
  const median =
    sortedLate.length === 0
      ? null
      : sortedLate.length % 2 === 1
        ? sortedLate[(sortedLate.length - 1) / 2]
        : Math.round(
            (sortedLate[sortedLate.length / 2 - 1] +
              sortedLate[sortedLate.length / 2]) /
              2,
          );

  const base = proportionIndicator({
    indicator: SUPPLIER_INDICATOR.PAYMENT_TIMELINESS,
    supplierKey,
    successes: onTime,
    trials: observed,
    description:
      'Share of this supplier\'s invoices with a derivable due date that the buyer paid on or before the due date, using payment lines matched by reference.',
    evidenceReferences: evidence.slice(0, 200),
    periodCoverage: sortedUnique(
      obligations.map((line) =>
        String(line.dueDate || '').slice(0, 7),
      ),
    ),
  });

  return deepFreeze({
    ...base,
    medianDaysRelativeToDue: median,
    limitations: Object.freeze([
      ...base.limitations,
      'Payment lines are matched by reference only; unreferenced payments are not counted and bank settlement is not implied.',
    ]),
  });
}

function creditFollowThroughIndicator({
  supplierKey,
  exceptionsBySupplier,
  matchesBySupplier,
}) {
  const exceptions =
    exceptionsBySupplier.get(supplierKey) || [];
  const matches =
    matchesBySupplier.get(supplierKey) || [];
  const creditExceptions = exceptions.filter(
    (exception) =>
      String(exception.exceptionClass || '')
        .toUpperCase()
        .includes('CREDIT'),
  );
  const creditMatches = matches.filter(
    (match) =>
      String(match.lineKind || match.leftLineKind || '')
        .toUpperCase()
        .includes('CREDIT') &&
      match.state === MATCH_STATE.MATCHED,
  );
  const trials =
    creditExceptions.length + creditMatches.length;

  return proportionIndicator({
    indicator:
      SUPPLIER_INDICATOR.CREDIT_NOTE_FOLLOW_THROUGH,
    supplierKey,
    successes: creditMatches.length,
    trials,
    description:
      'Share of supplier credit notes that were found posted and applied in the buyer records, versus credit exceptions.',
    evidenceReferences: [
      ...creditExceptions.flatMap(recordEvidenceRefs),
      ...creditMatches.flatMap(recordEvidenceRefs),
    ].slice(0, 200),
    periodCoverage: [],
  });
}

function duplicateFrequencyIndicator({
  supplierKey,
  reconciliations,
  exceptionsBySupplier,
  matchesBySupplier,
}) {
  const exceptions =
    exceptionsBySupplier.get(supplierKey) || [];
  const duplicates = exceptions.filter(
    (exception) =>
      String(exception.exceptionClass || '')
        .toUpperCase()
        .includes('DUPLICATE'),
  );
  const matches =
    matchesBySupplier.get(supplierKey) || [];
  const trials = matches.length + exceptions.length;

  return proportionIndicator({
    indicator:
      SUPPLIER_INDICATOR
        .DUPLICATE_OBLIGATION_FREQUENCY,
    supplierKey,
    successes: duplicates.length,
    trials,
    description:
      'Share of reconciled items for this supplier that carried a duplicate statement line or duplicate AP obligation signature. A duplicate signature is not proof of duplicate payment.',
    evidenceReferences: duplicates
      .flatMap(recordEvidenceRefs)
      .slice(0, 200),
    periodCoverage: sortedUnique(
      reconciliations.map(
        (reconciliation) =>
          reconciliation.periodId ||
          reconciliation.asOfDate,
      ),
    ),
  });
}

function unresolvedAgingIndicator({
  supplierKey,
  exceptionsBySupplier,
  reviewProjections,
  asOfDate,
}) {
  const exceptions =
    exceptionsBySupplier.get(supplierKey) || [];
  const projectionBySubject = new Map(
    safeArray(reviewProjections).map(
      (projection) => [
        projection.subject?.subjectId,
        projection,
      ],
    ),
  );
  const buckets = new Map();
  let unresolvedCount = 0;

  for (const exception of exceptions) {
    const projection = projectionBySubject.get(
      exception.exceptionId,
    );
    const terminal =
      projection &&
      [
        'CONFIRMED',
        'REJECTED',
        'NO_FINANCIAL_IMPACT',
        'ACKNOWLEDGED',
        'SIGNED_OFF',
      ].includes(projection.state);

    if (terminal) continue;

    unresolvedCount += 1;

    const originDate =
      exception.firstSeenAt ||
      exception.documentDate ||
      exception.createdAt ||
      null;
    const age = originDate
      ? daysBetweenIso(
          String(originDate).slice(0, 10),
          asOfDate,
        )
      : null;
    const bucket =
      age === null
        ? 'UNKNOWN_AGE'
        : age <= 30
          ? 'AGE_0_30'
          : age <= 60
            ? 'AGE_31_60'
            : age <= 90
              ? 'AGE_61_90'
              : 'AGE_OVER_90';
    const currency =
      optionalText(exception.currency) ||
      optionalText(exception.amount?.currency) ||
      'UNSPECIFIED';
    const key = [bucket, currency].join('::');

    if (!buckets.has(key)) {
      buckets.set(key, {
        bucket,
        currency,
        amountMinor: 0n,
        exceptionIds: [],
      });
    }

    const entry = buckets.get(key);
    const amountMinor = exception.amount?.amountMinor;

    if (
      amountMinor !== undefined &&
      amountMinor !== null &&
      currency !== 'UNSPECIFIED'
    ) {
      const value = BigInt(amountMinor);

      entry.amountMinor += value < 0n ? -value : value;
    }

    entry.exceptionIds.push(exception.exceptionId);
  }

  return deepFreeze({
    indicator: SUPPLIER_INDICATOR.UNRESOLVED_ITEM_AGING,
    supplierKey,
    kind: 'AGING',
    description:
      'Open reconciliation exceptions for this supplier by age bucket and currency.',
    asOfDate,
    unresolvedCount,
    sampleSize: exceptions.length,
    evidenceStrength: evidenceStrength(
      exceptions.length,
    ),
    reportable: true,
    rows: Object.freeze(
      [...buckets.values()]
        .sort((left, right) => {
          const bucketOrder =
            left.bucket.localeCompare(right.bucket);

          return bucketOrder !== 0
            ? bucketOrder
            : left.currency.localeCompare(
                right.currency,
              );
        })
        .map((entry) =>
          deepFreeze({
            bucket: entry.bucket,
            currency: entry.currency,
            absoluteAmount:
              entry.currency === 'UNSPECIFIED'
                ? null
                : moneySnapshot(
                    entry.amountMinor,
                    entry.currency,
                  ),
            exceptionCount:
              entry.exceptionIds.length,
            exceptionIds: Object.freeze(
              entry.exceptionIds.sort(),
            ),
          }),
        ),
    ),
    limitations: Object.freeze([
      'Amounts are absolute exception amounts and are not recoverable value.',
      'Age is measured from the earliest known date on the exception; unknown dates are reported separately.',
    ]),
  });
}

function varianceTrendIndicator({
  indicator,
  supplierKey,
  observations,
  measure,
}) {
  const relevant = safeArray(observations).filter(
    (observation) =>
      supplierKeyOf(observation) === supplierKey &&
      observation.measure === measure &&
      observation.observedDate &&
      observation.varianceBps !== undefined &&
      observation.varianceBps !== null,
  );
  const byMonth = new Map();

  for (const observation of relevant) {
    const month = String(
      observation.observedDate,
    ).slice(0, 7);

    if (!byMonth.has(month)) {
      byMonth.set(month, {
        month,
        count: 0,
        unfavourableCount: 0,
        varianceBpsValues: [],
        amountMinorByCurrency: new Map(),
        evidence: [],
      });
    }

    const entry = byMonth.get(month);
    const bps = Number(observation.varianceBps);

    entry.count += 1;
    entry.varianceBpsValues.push(bps);

    if (bps > 0) {
      entry.unfavourableCount += 1;
    }

    const currency = optionalText(
      observation.amount?.currency,
    );

    if (
      currency &&
      observation.amount?.amountMinor !== undefined
    ) {
      const current =
        entry.amountMinorByCurrency.get(currency) ||
        0n;

      entry.amountMinorByCurrency.set(
        currency,
        current + BigInt(observation.amount.amountMinor),
      );
    }

    entry.evidence.push(
      ...recordEvidenceRefs(observation),
    );
  }

  const months = [...byMonth.values()]
    .sort((left, right) =>
      left.month.localeCompare(right.month),
    )
    .map((entry) => {
      const sorted = [...entry.varianceBpsValues].sort(
        (left, right) => left - right,
      );
      const medianBps =
        sorted.length % 2 === 1
          ? sorted[(sorted.length - 1) / 2]
          : Math.round(
              (sorted[sorted.length / 2 - 1] +
                sorted[sorted.length / 2]) /
                2,
            );
      const unfavourable = wilsonInterval(
        entry.unfavourableCount,
        entry.count,
      );

      return deepFreeze({
        month: entry.month,
        observationCount: entry.count,
        medianVarianceBps: medianBps,
        unfavourableShare: unfavourable.point,
        unfavourableShareInterval95: {
          lower: unfavourable.lower,
          upper: unfavourable.upper,
        },
        evidenceStrength: evidenceStrength(
          entry.count,
        ),
        supportedVarianceAmounts: Object.freeze(
          [...entry.amountMinorByCurrency.entries()]
            .sort(([left], [right]) =>
              left.localeCompare(right),
            )
            .map(([currency, amountMinor]) =>
              moneySnapshot(amountMinor, currency),
            ),
        ),
        evidenceReferences: Object.freeze(
          entry.evidence.slice(0, 100),
        ),
      });
    });

  const total = relevant.length;
  const unfavourableTotal = relevant.filter(
    (observation) => Number(observation.varianceBps) > 0,
  ).length;
  const overall = wilsonInterval(
    unfavourableTotal,
    total,
  );
  const strength = evidenceStrength(total);

  let direction = 'INSUFFICIENT_DATA';

  if (months.length >= 3) {
    const first = months[0].medianVarianceBps;
    const last = months[months.length - 1].medianVarianceBps;

    direction =
      last > first + 50
        ? 'WORSENING_UNFAVOURABLE'
        : last < first - 50
          ? 'IMPROVING'
          : 'STABLE';
  }

  return deepFreeze({
    indicator,
    supplierKey,
    kind: 'VARIANCE_TREND',
    measure,
    description:
      measure === 'PRICE'
        ? 'Supported unit-price variance between invoiced and accepted PO/contract price, by month.'
        : 'Supported quantity variance between invoiced and received/ordered quantity, by month.',
    sampleSize: total,
    unfavourableShare: overall.point,
    unfavourableShareInterval95: {
      lower: overall.lower,
      upper: overall.upper,
    },
    evidenceStrength: strength,
    reportable:
      strength !==
      EVIDENCE_STRENGTH.INSUFFICIENT_SAMPLE,
    trendDirection: direction,
    months: Object.freeze(months),
    limitations: Object.freeze([
      'Variance observations require PO, receipt or contract evidence supplied with each observation; unsupported observations are excluded by the caller.',
      'A positive variance is an unsupported amount to review, not a confirmed overcharge.',
      'Trend direction uses monthly medians and requires at least three months.',
    ]),
  });
}

function recoveryResponsivenessIndicator({
  supplierKey,
  cases,
}) {
  const supplierCases = cases.filter(
    (caseRecord) =>
      supplierKeyOf(caseRecord.opportunity) ===
      supplierKey,
  );
  let requested = 0;
  let responded = 0;
  const responseDays = [];
  const evidence = [];

  for (const caseRecord of supplierCases) {
    const events = safeArray(caseRecord.events);
    const sent = events.find(
      (event) =>
        event.eventType ===
        'RECORD_MANUAL_SUPPLIER_QUERY_SENT',
    );

    if (!sent) continue;

    requested += 1;

    const response = events.find(
      (event) =>
        event.eventSequence > sent.eventSequence &&
        (event.eventType ===
          'RECORD_SUPPLIER_RESPONSE' ||
          event.eventType ===
            'RECORD_SUPPLIER_ACCEPTANCE' ||
          event.eventType ===
            'RECORD_SUPPLIER_REJECTION'),
    );

    if (response) {
      responded += 1;
      responseDays.push(
        daysBetweenIso(
          sent.occurredAt.slice(0, 10),
          response.occurredAt.slice(0, 10),
        ),
      );
      evidence.push(
        ...safeArray(response.evidenceReferences),
      );
    }
  }

  const sorted = responseDays
    .filter((value) => Number.isFinite(value))
    .sort((left, right) => left - right);
  const median =
    sorted.length === 0
      ? null
      : sorted.length % 2 === 1
        ? sorted[(sorted.length - 1) / 2]
        : Math.round(
            (sorted[sorted.length / 2 - 1] +
              sorted[sorted.length / 2]) /
              2,
          );
  const base = proportionIndicator({
    indicator:
      SUPPLIER_INDICATOR.RECOVERY_RESPONSIVENESS,
    supplierKey,
    successes: responded,
    trials: requested,
    description:
      'Share of manually sent recovery queries for which a supplier response was recorded.',
    evidenceReferences: evidence.slice(0, 100),
    periodCoverage: [],
  });

  return deepFreeze({
    ...base,
    medianResponseDays: median,
    openRequestCount: requested - responded,
  });
}

function caseValueSummary({ supplierKey, cases }) {
  const buckets = new Map();

  for (const caseRecord of cases) {
    if (
      supplierKeyOf(caseRecord.opportunity) !==
      supplierKey
    ) {
      continue;
    }

    for (const bucket of safeArray(
      caseRecord.currentProjection?.valueBuckets,
    )) {
      const key = [
        bucket.valueState,
        bucket.currency,
      ].join('::');

      if (!buckets.has(key)) {
        buckets.set(key, {
          valueState: bucket.valueState,
          currency: bucket.currency,
          amountMinor: 0n,
          caseIds: [],
        });
      }

      const entry = buckets.get(key);

      entry.amountMinor += BigInt(
        bucket.amount.amountMinor,
      );
      entry.caseIds.push(caseRecord.caseId);
    }
  }

  return Object.freeze(
    [...buckets.values()]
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
      .map((entry) =>
        deepFreeze({
          valueState: entry.valueState,
          currency: entry.currency,
          amount: moneySnapshot(
            entry.amountMinor,
            entry.currency,
          ),
          caseCount: sortedUnique(entry.caseIds)
            .length,
          caseIds: Object.freeze(
            sortedUnique(entry.caseIds),
          ),
        }),
      ),
  );
}

function discrepancyPatterns({
  supplierKey,
  exceptionsBySupplier,
}) {
  const exceptions =
    exceptionsBySupplier.get(supplierKey) || [];
  const byClass = new Map();

  for (const exception of exceptions) {
    const exceptionClass =
      optionalText(exception.exceptionClass) ||
      'UNCLASSIFIED';

    if (!byClass.has(exceptionClass)) {
      byClass.set(exceptionClass, {
        exceptionClass,
        count: 0,
        reconciliationIds: new Set(),
        sourceSystems: new Set(),
        exceptionIds: [],
        amountMinorByCurrency: new Map(),
      });
    }

    const entry = byClass.get(exceptionClass);

    entry.count += 1;
    entry.exceptionIds.push(exception.exceptionId);

    if (exception.reconciliationId) {
      entry.reconciliationIds.add(
        exception.reconciliationId,
      );
    }

    for (const reference of safeArray(
      exception.evidence,
    )) {
      if (reference.sourceSystem) {
        entry.sourceSystems.add(
          reference.sourceSystem,
        );
      }
    }

    const currency =
      optionalText(exception.currency) ||
      optionalText(exception.amount?.currency);

    if (
      currency &&
      exception.amount?.amountMinor !== undefined &&
      exception.amount?.amountMinor !== null
    ) {
      const value = BigInt(
        exception.amount.amountMinor,
      );
      const current =
        entry.amountMinorByCurrency.get(currency) ||
        0n;

      entry.amountMinorByCurrency.set(
        currency,
        current + (value < 0n ? -value : value),
      );
    }
  }

  return Object.freeze(
    [...byClass.values()]
      .sort((left, right) => right.count - left.count)
      .map((entry) =>
        deepFreeze({
          exceptionClass: entry.exceptionClass,
          count: entry.count,
          recurring:
            entry.reconciliationIds.size >= 2,
          reconciliationCount:
            entry.reconciliationIds.size,
          sourceSystems: Object.freeze(
            [...entry.sourceSystems].sort(),
          ),
          absoluteAmounts: Object.freeze(
            [...entry.amountMinorByCurrency.entries()]
              .sort(([left], [right]) =>
                left.localeCompare(right),
              )
              .map(([currency, amountMinor]) =>
                moneySnapshot(amountMinor, currency),
              ),
          ),
          exceptionIds: Object.freeze(
            entry.exceptionIds.sort(),
          ),
        }),
      ),
  );
}

export function buildSupplierIntelligenceProfile({
  scope,
  supplierKey,
  reconciliations = [],
  lines = [],
  cases = [],
  reviewProjections = [],
  varianceObservations = [],
  supplierAliases = [],
  asOfDate,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedSupplierKey = optionalText(
    supplierKey,
  );

  if (!normalizedSupplierKey) {
    fail(
      'ERR_SUPPLIER_INTELLIGENCE_SUPPLIER_KEY_REQUIRED',
    );
  }

  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_SUPPLIER_INTELLIGENCE_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const aliasIndex = buildAliasIndex(supplierAliases);
  const canonicalKey =
    aliasIndex.get(normalizedSupplierKey) ||
    normalizedSupplierKey;
  const normalizedReconciliations =
    normalizeReconciliations(
      normalizedScope,
      reconciliations,
    );
  const normalizedLines = normalizeLines(
    normalizedScope,
    lines,
  );
  const normalizedCases = normalizeCases(
    normalizedScope,
    cases,
  );

  const matchesBySupplier = new Map();
  const exceptionsBySupplier = new Map();

  for (const reconciliation of normalizedReconciliations) {
    for (const match of safeArray(
      reconciliation.matches,
    )) {
      const key =
        aliasIndex.get(supplierKeyOf(match)) ||
        supplierKeyOf(match) ||
        aliasIndex.get(
          supplierKeyOf(reconciliation),
        ) ||
        supplierKeyOf(reconciliation);

      if (!key) continue;

      if (!matchesBySupplier.has(key)) {
        matchesBySupplier.set(key, []);
      }

      matchesBySupplier.get(key).push({
        ...match,
        reconciliationId:
          reconciliation.reconciliationId,
      });
    }

    for (const exception of safeArray(
      reconciliation.exceptions,
    )) {
      const key =
        aliasIndex.get(supplierKeyOf(exception)) ||
        supplierKeyOf(exception) ||
        aliasIndex.get(
          supplierKeyOf(reconciliation),
        ) ||
        supplierKeyOf(reconciliation);

      if (!key) continue;

      if (!exceptionsBySupplier.has(key)) {
        exceptionsBySupplier.set(key, []);
      }

      exceptionsBySupplier.get(key).push({
        ...exception,
        reconciliationId:
          reconciliation.reconciliationId,
      });
    }
  }

  const supplierReconciliations =
    normalizedReconciliations.filter(
      (reconciliation) =>
        (matchesBySupplier.get(canonicalKey) || []).some(
          (match) =>
            match.reconciliationId ===
            reconciliation.reconciliationId,
        ) ||
        (exceptionsBySupplier.get(canonicalKey) || []).some(
          (exception) =>
            exception.reconciliationId ===
            reconciliation.reconciliationId,
        ),
    );

  const indicators = Object.freeze([
    statementAgreementIndicator({
      supplierKey: canonicalKey,
      reconciliations: supplierReconciliations,
      matchesBySupplier,
      exceptionsBySupplier,
    }),
    paymentTimelinessIndicator({
      supplierKey: canonicalKey,
      lines: normalizedLines,
      aliasIndex,
    }),
    creditFollowThroughIndicator({
      supplierKey: canonicalKey,
      exceptionsBySupplier,
      matchesBySupplier,
    }),
    duplicateFrequencyIndicator({
      supplierKey: canonicalKey,
      reconciliations: supplierReconciliations,
      exceptionsBySupplier,
      matchesBySupplier,
    }),
    unresolvedAgingIndicator({
      supplierKey: canonicalKey,
      exceptionsBySupplier,
      reviewProjections,
      asOfDate: normalizedAsOfDate,
    }),
    varianceTrendIndicator({
      indicator: SUPPLIER_INDICATOR.PRICE_VARIANCE_TREND,
      supplierKey: canonicalKey,
      observations: varianceObservations,
      measure: 'PRICE',
    }),
    varianceTrendIndicator({
      indicator:
        SUPPLIER_INDICATOR.QUANTITY_VARIANCE_TREND,
      supplierKey: canonicalKey,
      observations: varianceObservations,
      measure: 'QUANTITY',
    }),
    recoveryResponsivenessIndicator({
      supplierKey: canonicalKey,
      cases: normalizedCases,
    }),
  ]);

  const reconciliationHistory = Object.freeze(
    supplierReconciliations
      .map((reconciliation) =>
        deepFreeze({
          reconciliationId:
            reconciliation.reconciliationId,
          periodId: reconciliation.periodId || null,
          asOfDate: reconciliation.asOfDate || null,
          matchCount: (
            matchesBySupplier.get(canonicalKey) || []
          ).filter(
            (match) =>
              match.reconciliationId ===
              reconciliation.reconciliationId,
          ).length,
          exceptionCount: (
            exceptionsBySupplier.get(canonicalKey) ||
            []
          ).filter(
            (exception) =>
              exception.reconciliationId ===
              reconciliation.reconciliationId,
          ).length,
          coverage: reconciliation.coverage || [],
        }),
      )
      .sort((left, right) =>
        String(left.asOfDate || '').localeCompare(
          String(right.asOfDate || ''),
        ),
      ),
  );

  const evidenceCoverage = {
    reconciliationCount:
      supplierReconciliations.length,
    matchCount: (matchesBySupplier.get(canonicalKey) || [])
      .length,
    exceptionCount: (
      exceptionsBySupplier.get(canonicalKey) || []
    ).length,
    sourceLineCount: normalizedLines.filter(
      (line) =>
        lineSupplierKey(line, aliasIndex) === canonicalKey,
    ).length,
    caseCount: normalizedCases.filter(
      (caseRecord) =>
        supplierKeyOf(caseRecord.opportunity) ===
        canonicalKey,
    ).length,
    varianceObservationCount: safeArray(
      varianceObservations,
    ).filter(
      (observation) =>
        supplierKeyOf(observation) === canonicalKey,
    ).length,
    aliasKeysResolved: Object.freeze(
      [...aliasIndex.entries()]
        .filter(([, canonical]) => canonical === canonicalKey)
        .map(([key]) => key)
        .sort(),
    ),
  };

  return deepFreeze({
    supplierProfileId: stableRecoveryId(
      'SUPPLIERPROFILE',
      {
        scope: normalizedScope,
        supplierKey: canonicalKey,
        asOfDate: normalizedAsOfDate,
        reconciliationIds: supplierReconciliations
          .map((item) => item.reconciliationId)
          .sort(),
      },
    ),
    schemaVersion: '1.0.0',
    scope: normalizedScope,
    supplierKey: canonicalKey,
    requestedSupplierKey: normalizedSupplierKey,
    asOfDate: normalizedAsOfDate,
    evidenceCoverage,
    indicators,
    discrepancyPatterns: discrepancyPatterns({
      supplierKey: canonicalKey,
      exceptionsBySupplier,
    }),
    reconciliationHistory,
    recoveryValueByState: caseValueSummary({
      supplierKey: canonicalKey,
      cases: normalizedCases,
    }),
    compositeScore: null,
    compositeScorePolicy:
      'NO_COMPOSITE_SCORE_BY_DESIGN_EACH_INDICATOR_CARRIES_ITS_OWN_SAMPLE_AND_INTERVAL',
    dataIsolation:
      'TENANT_CLIENT_LEGAL_ENTITY_SCOPED_NO_CROSS_CLIENT_POOLING',
    limitations: Object.freeze([
      'Indicators use only data within the supplied scope; no benchmark or cross-client data is used.',
      'Sample sizes below the minimum are shown for transparency and flagged as insufficient.',
      'None of these indicators asserts supplier intent or fraud; they describe observed discrepancies and workflow outcomes.',
      'Supplier alias resolution is used only for grouping and never for payment, bank or value realization decisions.',
    ]),
  });
}

export function buildSupplierPortfolioOverview({
  scope,
  reconciliations = [],
  lines = [],
  cases = [],
  reviewProjections = [],
  varianceObservations = [],
  supplierAliases = [],
  asOfDate,
  supplierKeys = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const aliasIndex = buildAliasIndex(supplierAliases);
  const discovered = new Set();

  for (const reconciliation of normalizeReconciliations(
    normalizedScope,
    reconciliations,
  )) {
    const reconciliationKey = supplierKeyOf(
      reconciliation,
    );

    if (reconciliationKey) {
      discovered.add(
        aliasIndex.get(reconciliationKey) ||
          reconciliationKey,
      );
    }

    for (const record of [
      ...safeArray(reconciliation.matches),
      ...safeArray(reconciliation.exceptions),
    ]) {
      const key = supplierKeyOf(record);

      if (key) {
        discovered.add(aliasIndex.get(key) || key);
      }
    }
  }

  for (const caseRecord of normalizeCases(
    normalizedScope,
    cases,
  )) {
    const key = supplierKeyOf(caseRecord.opportunity);

    if (key) {
      discovered.add(aliasIndex.get(key) || key);
    }
  }

  const keys = (
    Array.isArray(supplierKeys)
      ? supplierKeys.map(
          (key) => aliasIndex.get(key) || key,
        )
      : [...discovered]
  )
    .filter(Boolean)
    .sort();

  const profiles = keys.map((supplierKey) =>
    buildSupplierIntelligenceProfile({
      scope: normalizedScope,
      supplierKey,
      reconciliations,
      lines,
      cases,
      reviewProjections,
      varianceObservations,
      supplierAliases,
      asOfDate,
    }),
  );

  return deepFreeze({
    portfolioOverviewId: stableRecoveryId(
      'SUPPLIERPORTFOLIO',
      {
        scope: normalizedScope,
        asOfDate,
        profileIds: profiles.map(
          (profile) => profile.supplierProfileId,
        ),
      },
    ),
    scope: normalizedScope,
    asOfDate,
    supplierCount: profiles.length,
    suppliers: Object.freeze(
      profiles.map((profile) =>
        deepFreeze({
          supplierKey: profile.supplierKey,
          supplierProfileId:
            profile.supplierProfileId,
          exceptionCount:
            profile.evidenceCoverage.exceptionCount,
          unresolvedCount:
            profile.indicators.find(
              (indicator) =>
                indicator.indicator ===
                SUPPLIER_INDICATOR
                  .UNRESOLVED_ITEM_AGING,
            )?.unresolvedCount || 0,
          recurringPatternCount:
            profile.discrepancyPatterns.filter(
              (pattern) => pattern.recurring,
            ).length,
          reportableIndicatorCount:
            profile.indicators.filter(
              (indicator) => indicator.reportable,
            ).length,
          recoveryValueByState:
            profile.recoveryValueByState,
        }),
      ),
    ),
    profiles: Object.freeze(profiles),
    limitations: Object.freeze([
      'Portfolio rows are per supplier within one scope; no cross-tenant or cross-client comparison exists.',
      'Ordering is alphabetical by supplier key to avoid implying a ranking of supplier quality.',
    ]),
  });
}
