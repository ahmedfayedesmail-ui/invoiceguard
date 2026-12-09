// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// AP outflow, liquidity coverage and payment timing scenario engine.
//
// Financial truth invariants:
// - Scenario output is simulation only.
// - Imported cash balances are explicit inputs; if absent, the model reports
//   AP timing only and never implies liquidity availability.
// - No scenario executes a payment, blocks a payment or mutates ERP state.
// - Cross-currency conversion is not performed.
// - Disputed, blocked and recovery-held obligations remain visible and are not
//   optimized away.

import {
  assertScopeIsolation,
  daysBetweenIso,
  moneySnapshot,
  normalizeScope,
  optionalText,
  RECONCILIATION_VALUE_STATE,
  stableRecoveryId,
  sumMinor,
} from './contracts.js';
import {
  choosePaymentTimingOption,
  DISCOUNT_ELIGIBILITY,
  normalizePayableObligation,
  normalizePaymentTerms,
  PAYMENT_TIMING_OPTION,
} from './payment-terms-discounts.js';

export const WORKING_CAPITAL_SCENARIO_TYPE =
  Object.freeze({
    AP_OUTFLOW_BASELINE:
      'AP_OUTFLOW_BASELINE',
    PAY_ON_DUE_DATE: 'PAY_ON_DUE_DATE',
    CAPTURE_ELIGIBLE_DISCOUNTS:
      'CAPTURE_ELIGIBLE_DISCOUNTS',
    DEFER_WITHIN_TERMS:
      'DEFER_WITHIN_TERMS',
    REVIEW_AND_HOLD_DISPUTED:
      'REVIEW_AND_HOLD_DISPUTED',
    CUSTOM_PLANNED_PAYMENTS:
      'CUSTOM_PLANNED_PAYMENTS',
  });

export const LIQUIDITY_COVERAGE_STATE =
  Object.freeze({
    NOT_MODELLED_NO_CASH_INPUT:
      'NOT_MODELLED_NO_CASH_INPUT',
    COVERED_ABOVE_RESERVE:
      'COVERED_ABOVE_RESERVE',
    COVERED_BUT_RESERVE_BREACH:
      'COVERED_BUT_RESERVE_BREACH',
    CASH_SHORTFALL: 'CASH_SHORTFALL',
    DATE_CASH_BALANCE_MISSING:
      'DATE_CASH_BALANCE_MISSING',
  });

const SCENARIO_TYPES = new Set(
  Object.values(
    WORKING_CAPITAL_SCENARIO_TYPE,
  ),
);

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

function requiredText(value, code) {
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  return text;
}

function normalizeIsoDate(value, code) {
  const text = requiredText(value, code);
  const parsed = Date.parse(`${text}T00:00:00.000Z`);

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed)
    .toISOString()
    .slice(0, 10);
}

function maybeIsoDate(value, code) {
  if (value === null || value === undefined) {
    return null;
  }

  return normalizeIsoDate(value, code);
}

function addDaysIso(date, days) {
  const parsed = Date.parse(
    `${normalizeIsoDate(date, 'ERR_WORKING_CAPITAL_DATE_INVALID')}T00:00:00.000Z`,
  );
  const next = new Date(
    parsed + days * 86_400_000,
  );

  return next.toISOString().slice(0, 10);
}

function minIsoDate(dates) {
  const filtered = dates.filter(Boolean).sort();

  return filtered[0] || null;
}

function maxIsoDate(dates) {
  const filtered = dates.filter(Boolean).sort();

  return (
    filtered[filtered.length - 1] || null
  );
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

function normalizeScenarioType(value) {
  const type = requiredText(
    value,
    'ERR_WORKING_CAPITAL_SCENARIO_TYPE_REQUIRED',
  );

  if (!SCENARIO_TYPES.has(type)) {
    fail(
      'ERR_WORKING_CAPITAL_SCENARIO_TYPE_INVALID',
      type,
    );
  }

  return type;
}

function normalizeCashBalance(balance, scope) {
  if (!balance || typeof balance !== 'object') {
    fail(
      'ERR_WORKING_CAPITAL_CASH_BALANCE_INVALID',
    );
  }

  if (balance.scope) {
    assertScopeIsolation(
      scope,
      balance.scope,
      `cash balance ${balance.balanceId || ''}`,
    );
  }

  const currency = requiredText(
    balance.amount?.currency ||
      balance.currency,
    'ERR_WORKING_CAPITAL_CASH_BALANCE_CURRENCY_REQUIRED',
  );
  const amountMinor = BigInt(
    balance.amount?.amountMinor ??
      balance.amountMinor ??
      0n,
  );

  if (amountMinor < 0n) {
    fail(
      'ERR_WORKING_CAPITAL_CASH_BALANCE_NEGATIVE',
    );
  }

  return deepFreeze({
    balanceId:
      optionalText(balance.balanceId) ||
      stableRecoveryId('CASHBAL', {
        scope,
        currency,
        amountMinor: amountMinor.toString(),
        availableDate:
          balance.availableDate ||
          balance.asOfDate,
        legalEntityId:
          balance.legalEntityId ||
          balance.scope?.legalEntityId,
      }),
    scope,
    currency,
    legalEntityId:
      optionalText(
        balance.legalEntityId ||
          balance.scope?.legalEntityId,
      ),
    availableDate: normalizeIsoDate(
      balance.availableDate ||
        balance.asOfDate,
      'ERR_WORKING_CAPITAL_CASH_BALANCE_DATE_REQUIRED_OR_INVALID',
    ),
    amount: moneySnapshot(
      amountMinor,
      currency,
    ),
    sourceKind:
      optionalText(balance.sourceKind),
    evidence: Object.freeze(
      safeArray(balance.evidence || []),
    ),
    limitations: Object.freeze([
      ...(balance.limitations || []),
      'Imported cash balance is an input assumption and is not independently verified by this scenario engine.',
    ]),
  });
}

function normalizeReserve(reserve, scope) {
  if (!reserve || typeof reserve !== 'object') {
    fail(
      'ERR_WORKING_CAPITAL_RESERVE_INVALID',
    );
  }

  if (reserve.scope) {
    assertScopeIsolation(
      scope,
      reserve.scope,
      `minimum reserve ${reserve.reserveId || ''}`,
    );
  }

  const currency = requiredText(
    reserve.amount?.currency ||
      reserve.currency,
    'ERR_WORKING_CAPITAL_RESERVE_CURRENCY_REQUIRED',
  );
  const amountMinor = BigInt(
    reserve.amount?.amountMinor ??
      reserve.amountMinor ??
      0n,
  );

  if (amountMinor < 0n) {
    fail(
      'ERR_WORKING_CAPITAL_RESERVE_NEGATIVE',
    );
  }

  return deepFreeze({
    reserveId:
      optionalText(reserve.reserveId) ||
      stableRecoveryId('LIQRESERVE', {
        scope,
        currency,
        amountMinor: amountMinor.toString(),
        legalEntityId:
          reserve.legalEntityId ||
          reserve.scope?.legalEntityId,
      }),
    scope,
    currency,
    legalEntityId:
      optionalText(
        reserve.legalEntityId ||
          reserve.scope?.legalEntityId,
      ),
    amount: moneySnapshot(
      amountMinor,
      currency,
    ),
    source:
      optionalText(reserve.source) ||
      'USER_CONFIGURED',
    evidence: Object.freeze(
      safeArray(reserve.evidence || []),
    ),
  });
}

function buildTermsIndexes(terms) {
  const bySupplier = new Map();
  const byObligation = new Map();

  for (const raw of safeArray(terms)) {
    const term = normalizePaymentTerms(raw);

    if (!term) continue;

    if (term.supplierKey) {
      bySupplier.set(term.supplierKey, term);
    }

    if (term.obligationId) {
      byObligation.set(
        term.obligationId,
        term,
      );
    }
  }

  return Object.freeze({
    bySupplier,
    byObligation,
  });
}

function termsForObligation(
  obligation,
  indexes,
) {
  return (
    indexes.byObligation.get(
      obligation.obligationId,
    ) ||
    indexes.bySupplier.get(
      obligation.supplierKey,
    ) ||
    null
  );
}

function obligationDueDateFallback(
  obligation,
  terms,
) {
  if (obligation.dueDate) {
    return obligation.dueDate;
  }

  if (terms?.dueDate) {
    return terms.dueDate;
  }

  if (
    terms?.netDays !== null &&
    terms?.netDays !== undefined
  ) {
    const base =
      obligation.invoiceDate ||
      obligation.documentDate ||
      obligation.postingDate;

    if (base) {
      return addDaysIso(base, terms.netDays);
    }
  }

  return (
    obligation.plannedPaymentDate ||
    obligation.invoiceDate ||
    obligation.documentDate ||
    obligation.postingDate ||
    null
  );
}

function latestCashByCurrencyDate(
  balances,
) {
  const byCurrency = new Map();

  for (const balance of balances) {
    if (!byCurrency.has(balance.currency)) {
      byCurrency.set(balance.currency, []);
    }

    byCurrency
      .get(balance.currency)
      .push(balance);
  }

  for (const list of byCurrency.values()) {
    list.sort((left, right) =>
      left.availableDate.localeCompare(
        right.availableDate,
      ),
    );
  }

  return byCurrency;
}

function availableCashOnDate({
  cashIndex,
  currency,
  date,
}) {
  const balances =
    cashIndex.get(currency) || [];
  const eligible = balances.filter(
    (balance) =>
      balance.availableDate <= date,
  );

  if (eligible.length === 0) {
    return null;
  }

  return eligible[eligible.length - 1];
}

function reserveForCurrency(
  reserves,
  currency,
) {
  const reserve = reserves.find(
    (item) => item.currency === currency,
  );

  return reserve || null;
}

function paymentPlanLine({
  scope,
  obligation,
  paymentDate,
  scenarioType,
  option,
  discountEvaluation = null,
  reason,
}) {
  const amount = BigInt(
    obligation.openAmount.amountMinor,
  );

  return deepFreeze({
    paymentPlanLineId:
      stableRecoveryId('PAYPLANLINE', {
        scope,
        obligationId:
          obligation.obligationId,
        paymentDate,
        scenarioType,
        option,
      }),
    scope,
    obligationId:
      obligation.obligationId,
    sourceLineId:
      obligation.sourceLineId,
    supplierKey:
      obligation.supplierKey,
    legalEntityId:
      obligation.legalEntityId,
    reference: obligation.reference,
    currency:
      obligation.openAmount.currency,
    plannedPaymentDate:
      paymentDate,
    option,
    amount: moneySnapshot(
      amount,
      obligation.openAmount.currency,
    ),
    grossDiscount:
      discountEvaluation?.grossDiscount ||
      moneySnapshot(
        0n,
        obligation.openAmount.currency,
      ),
    netSimulatedBenefit:
      discountEvaluation
        ?.netSimulatedBenefit ||
      moneySnapshot(
        0n,
        obligation.openAmount.currency,
      ),
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    blocked: obligation.blocked,
    disputed:
      obligation.disputed,
    recoveryHold:
      obligation.recoveryHold,
    reason,
    evidence: obligation.evidence,
  });
}

function plannedPaymentDateForScenario({
  scenarioType,
  obligation,
  terms,
  asOfDate,
  annualCostOfCapitalBps,
  deferDays,
  customPlanByObligationId,
}) {
  if (
    scenarioType ===
    WORKING_CAPITAL_SCENARIO_TYPE
      .CUSTOM_PLANNED_PAYMENTS
  ) {
    return (
      customPlanByObligationId.get(
        obligation.obligationId,
      ) ||
      obligation.plannedPaymentDate ||
      obligationDueDateFallback(
        obligation,
        terms,
      ) ||
      asOfDate
    );
  }

  if (
    scenarioType ===
    WORKING_CAPITAL_SCENARIO_TYPE
      .REVIEW_AND_HOLD_DISPUTED &&
    (obligation.disputed ||
      obligation.blocked ||
      obligation.recoveryHold)
  ) {
    return null;
  }

  if (
    scenarioType ===
    WORKING_CAPITAL_SCENARIO_TYPE
      .CAPTURE_ELIGIBLE_DISCOUNTS
  ) {
    const decision = choosePaymentTimingOption({
      scope: obligation.scope,
      obligation,
      terms,
      asOfDate,
      annualCostOfCapitalBps,
    });

    if (
      decision.option ===
      PAYMENT_TIMING_OPTION
        .CAPTURE_EARLY_DISCOUNT
    ) {
      return decision.recommendedPaymentDate;
    }
  }

  if (
    scenarioType ===
    WORKING_CAPITAL_SCENARIO_TYPE
      .DEFER_WITHIN_TERMS
  ) {
    const due =
      obligationDueDateFallback(
        obligation,
        terms,
      ) || asOfDate;

    return addDaysIso(
      due,
      Math.max(0, deferDays),
    );
  }

  if (
    scenarioType ===
    WORKING_CAPITAL_SCENARIO_TYPE
      .AP_OUTFLOW_BASELINE
  ) {
    return (
      obligation.plannedPaymentDate ||
      obligationDueDateFallback(
        obligation,
        terms,
      ) ||
      asOfDate
    );
  }

  return (
    obligationDueDateFallback(
      obligation,
      terms,
    ) || asOfDate
  );
}

function buildPaymentPlan({
  scope,
  obligations,
  termsIndex,
  asOfDate,
  scenarioType,
  annualCostOfCapitalBps,
  deferDays,
  customPlanByObligationId,
}) {
  const lines = [];

  for (const obligation of obligations) {
    const terms = termsForObligation(
      obligation,
      termsIndex,
    );
    const paymentDate =
      plannedPaymentDateForScenario({
        scenarioType,
        obligation,
        terms,
        asOfDate,
        annualCostOfCapitalBps,
        deferDays,
        customPlanByObligationId,
      });

    if (!paymentDate) {
      lines.push(
        paymentPlanLine({
          scope,
          obligation,
          paymentDate: null,
          scenarioType,
          option:
            PAYMENT_TIMING_OPTION
              .REQUEST_CLARIFICATION,
          reason:
            'Payment held for review because the obligation is disputed, blocked or under recovery hold.',
        }),
      );
      continue;
    }

    const decision = choosePaymentTimingOption({
      scope,
      obligation,
      terms,
      asOfDate,
      plannedPaymentDate: paymentDate,
      annualCostOfCapitalBps,
    });

    lines.push(
      paymentPlanLine({
        scope,
        obligation,
        paymentDate,
        scenarioType,
        option: decision.option,
        discountEvaluation:
          decision.discountEvaluation,
        reason: decision.reason,
      }),
    );
  }

  return Object.freeze(lines);
}

function outflowSeries(planLines) {
  const byDateCurrency = new Map();

  for (const line of planLines) {
    if (!line.plannedPaymentDate) continue;

    const key = [
      line.plannedPaymentDate,
      line.currency,
    ].join('::');

    if (!byDateCurrency.has(key)) {
      byDateCurrency.set(key, {
        date: line.plannedPaymentDate,
        currency: line.currency,
        amountMinor: 0n,
        obligationIds: [],
        supplierKeys: new Set(),
      });
    }

    const item = byDateCurrency.get(key);

    item.amountMinor += BigInt(
      line.amount.amountMinor,
    );
    item.obligationIds.push(
      line.obligationId,
    );

    if (line.supplierKey) {
      item.supplierKeys.add(line.supplierKey);
    }
  }

  return Object.freeze(
    [...byDateCurrency.values()]
      .sort((left, right) => {
        const dateOrder =
          left.date.localeCompare(right.date);

        return dateOrder !== 0
          ? dateOrder
          : left.currency.localeCompare(
              right.currency,
            );
      })
      .map((item) =>
        deepFreeze({
          date: item.date,
          currency: item.currency,
          outflow: moneySnapshot(
            item.amountMinor,
            item.currency,
          ),
          obligationIds: Object.freeze(
            item.obligationIds.sort(),
          ),
          supplierKeys: Object.freeze(
            [...item.supplierKeys].sort(),
          ),
        }),
      ),
  );
}

function liquidityTrace({
  scenarioId,
  scope,
  planLines,
  cashBalances,
  reserves,
}) {
  if (cashBalances.length === 0) {
    return Object.freeze({
      coverageState:
        LIQUIDITY_COVERAGE_STATE
          .NOT_MODELLED_NO_CASH_INPUT,
      dates: Object.freeze([]),
      limitations: Object.freeze([
        'No imported cash balances were supplied. Liquidity feasibility was not modelled.',
      ]),
    });
  }

  const series = outflowSeries(planLines);
  const cashIndex =
    latestCashByCurrencyDate(cashBalances);
  const runningByCurrency = new Map();
  const results = [];

  for (const item of series) {
    const cash = availableCashOnDate({
      cashIndex,
      currency: item.currency,
      date: item.date,
    });
    const reserve =
      reserveForCurrency(
        reserves,
        item.currency,
      );
    const reserveAmount = BigInt(
      reserve?.amount.amountMinor || '0',
    );

    if (!cash) {
      results.push(
        deepFreeze({
          liquidityTraceId:
            stableRecoveryId(
              'LIQTRACE',
              {
                scenarioId,
                date: item.date,
                currency:
                  item.currency,
                state:
                  LIQUIDITY_COVERAGE_STATE
                    .DATE_CASH_BALANCE_MISSING,
              },
            ),
          date: item.date,
          currency: item.currency,
          outflow: item.outflow,
          importedAvailableCash: null,
          minimumReserve:
            moneySnapshot(
              reserveAmount,
              item.currency,
            ),
          projectedBalanceAfterOutflow:
            null,
          coverageState:
            LIQUIDITY_COVERAGE_STATE
              .DATE_CASH_BALANCE_MISSING,
          obligationIds:
            item.obligationIds,
        }),
      );
      continue;
    }

    if (!runningByCurrency.has(item.currency)) {
      runningByCurrency.set(
        item.currency,
        BigInt(cash.amount.amountMinor),
      );
    }

    const before =
      runningByCurrency.get(item.currency);
    const after =
      before -
      BigInt(item.outflow.amountMinor);

    runningByCurrency.set(
      item.currency,
      after,
    );

    let coverageState =
      LIQUIDITY_COVERAGE_STATE
        .COVERED_ABOVE_RESERVE;

    if (after < 0n) {
      coverageState =
        LIQUIDITY_COVERAGE_STATE
          .CASH_SHORTFALL;
    } else if (after < reserveAmount) {
      coverageState =
        LIQUIDITY_COVERAGE_STATE
          .COVERED_BUT_RESERVE_BREACH;
    }

    results.push(
      deepFreeze({
        liquidityTraceId:
          stableRecoveryId(
            'LIQTRACE',
            {
              scenarioId,
              date: item.date,
              currency: item.currency,
              cashBalanceId:
                cash.balanceId,
              outflowMinor:
                item.outflow.amountMinor,
              afterMinor:
                after.toString(),
              reserveMinor:
                reserveAmount.toString(),
            },
          ),
        date: item.date,
        currency: item.currency,
        outflow: item.outflow,
        importedAvailableCash:
          cash.amount,
        minimumReserve:
          moneySnapshot(
            reserveAmount,
            item.currency,
          ),
        projectedBalanceAfterOutflow:
          moneySnapshot(
            after,
            item.currency,
          ),
        coverageState,
        obligationIds:
          item.obligationIds,
      }),
    );
  }

  const worst = results.find(
    (item) =>
      item.coverageState ===
      LIQUIDITY_COVERAGE_STATE
        .CASH_SHORTFALL,
  )
    ? LIQUIDITY_COVERAGE_STATE.CASH_SHORTFALL
    : results.find(
          (item) =>
            item.coverageState ===
            LIQUIDITY_COVERAGE_STATE
              .COVERED_BUT_RESERVE_BREACH,
        )
      ? LIQUIDITY_COVERAGE_STATE
          .COVERED_BUT_RESERVE_BREACH
      : results.find(
            (item) =>
              item.coverageState ===
              LIQUIDITY_COVERAGE_STATE
                .DATE_CASH_BALANCE_MISSING,
          )
        ? LIQUIDITY_COVERAGE_STATE
            .DATE_CASH_BALANCE_MISSING
        : LIQUIDITY_COVERAGE_STATE
            .COVERED_ABOVE_RESERVE;

  return Object.freeze({
    coverageState: worst,
    dates: Object.freeze(results),
    limitations: Object.freeze([
      'Liquidity trace uses imported balances only and does not fetch bank balances.',
      'Projected balances are decision-support calculations, not treasury confirmations.',
    ]),
  });
}

function summarizeScenarioCurrency(
  planLines,
) {
  const map = new Map();

  for (const line of planLines) {
    if (!map.has(line.currency)) {
      map.set(line.currency, {
        currency: line.currency,
        outflowMinor: 0n,
        discountMinor: 0n,
        obligationCount: 0,
        heldForReviewCount: 0,
      });
    }

    const current = map.get(line.currency);
    current.obligationCount += 1;

    if (line.plannedPaymentDate) {
      current.outflowMinor += BigInt(
        line.amount.amountMinor,
      );
    } else {
      current.heldForReviewCount += 1;
    }

    current.discountMinor += BigInt(
      line.netSimulatedBenefit.amountMinor,
    );
  }

  return Object.freeze(
    [...map.values()]
      .sort((left, right) =>
        left.currency.localeCompare(
          right.currency,
        ),
      )
      .map((item) =>
        deepFreeze({
          currency: item.currency,
          projectedOutflow:
            moneySnapshot(
              item.outflowMinor,
              item.currency,
            ),
          simulatedDiscountBenefit:
            moneySnapshot(
              item.discountMinor,
              item.currency,
            ),
          obligationCount:
            item.obligationCount,
          heldForReviewCount:
            item.heldForReviewCount,
        }),
      ),
  );
}

function normalizeCustomPlan(customPlans = []) {
  const map = new Map();

  for (const item of safeArray(customPlans)) {
    const obligationId = requiredText(
      item.obligationId,
      'ERR_CUSTOM_PAYMENT_PLAN_OBLIGATION_ID_REQUIRED',
    );
    const paymentDate = normalizeIsoDate(
      item.paymentDate,
      'ERR_CUSTOM_PAYMENT_PLAN_DATE_REQUIRED_OR_INVALID',
    );

    map.set(obligationId, paymentDate);
  }

  return map;
}

function buildScenario({
  scope,
  obligations,
  termsIndex,
  scenarioType,
  asOfDate,
  annualCostOfCapitalBps,
  deferDays,
  customPlanByObligationId,
  cashBalances,
  reserves,
}) {
  const normalizedScenarioType =
    normalizeScenarioType(scenarioType);
  const planLines = buildPaymentPlan({
    scope,
    obligations,
    termsIndex,
    asOfDate,
    scenarioType: normalizedScenarioType,
    annualCostOfCapitalBps,
    deferDays,
    customPlanByObligationId,
  });
  const scenarioId = stableRecoveryId(
    'WCSCENARIO',
    {
      scope,
      scenarioType:
        normalizedScenarioType,
      asOfDate,
      annualCostOfCapitalBps,
      deferDays,
      planLineIds: planLines
        .map((line) => line.paymentPlanLineId)
        .sort(),
    },
  );
  const liquidity = liquidityTrace({
    scenarioId,
    scope,
    planLines,
    cashBalances,
    reserves,
  });

  return deepFreeze({
    scenarioId,
    scope,
    scenarioType:
      normalizedScenarioType,
    asOfDate,
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    assumptions: {
      annualCostOfCapitalBps,
      deferDays:
        normalizedScenarioType ===
        WORKING_CAPITAL_SCENARIO_TYPE
          .DEFER_WITHIN_TERMS
          ? deferDays
          : 0,
      cashBalancesImported:
        cashBalances.length > 0,
      crossCurrencyConversion:
        'NOT_PERFORMED',
      paymentExecution:
        'NOT_EXECUTED',
    },
    paymentPlanLines: planLines,
    outflowSeries:
      outflowSeries(planLines),
    liquidity,
    currencySummaries:
      summarizeScenarioCurrency(planLines),
    earliestPaymentDate: minIsoDate(
      planLines
        .map(
          (line) =>
            line.plannedPaymentDate,
        )
        .filter(Boolean),
    ),
    latestPaymentDate: maxIsoDate(
      planLines
        .map(
          (line) =>
            line.plannedPaymentDate,
        )
        .filter(Boolean),
    ),
    limitations: Object.freeze([
      'Scenario output is simulated decision support, not actual payment execution or realized savings.',
      'Disputed, blocked and recovery-held obligations are preserved as review items.',
      'Cross-currency conversion is not performed.',
      ...liquidity.limitations,
    ]),
  });
}

export function buildWorkingCapitalScenarioAnalysis({
  scope,
  obligations = [],
  terms = [],
  cashBalances = [],
  minimumReserves = [],
  asOfDate,
  scenarioTypes = [
    WORKING_CAPITAL_SCENARIO_TYPE
      .AP_OUTFLOW_BASELINE,
    WORKING_CAPITAL_SCENARIO_TYPE
      .PAY_ON_DUE_DATE,
    WORKING_CAPITAL_SCENARIO_TYPE
      .CAPTURE_ELIGIBLE_DISCOUNTS,
    WORKING_CAPITAL_SCENARIO_TYPE
      .REVIEW_AND_HOLD_DISPUTED,
  ],
  annualCostOfCapitalBps = 0,
  deferDays = 0,
  customPaymentPlan = [],
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_WORKING_CAPITAL_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const normalizedObligations =
    safeArray(obligations).map((obligation) =>
      normalizePayableObligation(
       
        obligation,
        normalizedScope,
      ),
    );
  const termsIndex = buildTermsIndexes(terms);
  const normalizedCash = safeArray(
    cashBalances,
  ).map((balance) =>
    normalizeCashBalance(
      balance,
      normalizedScope,
    ),
  );
  const normalizedReserves = safeArray(
    minimumReserves,
  ).map((reserve) =>
    normalizeReserve(reserve, normalizedScope),
  );
  const customPlanByObligationId =
    normalizeCustomPlan(customPaymentPlan);

  const requestedTypes = [
    ...new Set(
      safeArray(scenarioTypes).map(
        normalizeScenarioType,
      ),
    ),
  ];

  if (
    customPlanByObligationId.size > 0 &&
    !requestedTypes.includes(
      WORKING_CAPITAL_SCENARIO_TYPE
        .CUSTOM_PLANNED_PAYMENTS,
    )
  ) {
    requestedTypes.push(
      WORKING_CAPITAL_SCENARIO_TYPE
        .CUSTOM_PLANNED_PAYMENTS,
    );
  }

  if (requestedTypes.length === 0) {
    fail(
      'ERR_WORKING_CAPITAL_SCENARIO_TYPES_REQUIRED',
    );
  }

  const safeDeferDays = Number.isSafeInteger(
    deferDays,
  )
    ? Math.max(0, deferDays)
    : 0;
  const safeCostBps = Number.isSafeInteger(
    annualCostOfCapitalBps,
  )
    ? Math.max(0, annualCostOfCapitalBps)
    : 0;

  const scenarios = requestedTypes.map(
    (scenarioType) =>
      buildScenario({
        scope: normalizedScope,
        obligations: normalizedObligations,
        termsIndex,
        scenarioType,
        asOfDate: normalizedAsOfDate,
        annualCostOfCapitalBps: safeCostBps,
        deferDays: safeDeferDays,
        customPlanByObligationId,
        cashBalances: normalizedCash,
        reserves: normalizedReserves,
      }),
  );

  const obligationsWithTerms =
    normalizedObligations.filter((obligation) =>
      Boolean(
        termsForObligation(
          obligation,
          termsIndex,
        ),
      ),
    ).length;
  const obligationsWithDueDate =
    normalizedObligations.filter((obligation) =>
      Boolean(
        obligationDueDateFallback(
          obligation,
          termsForObligation(
            obligation,
            termsIndex,
          ),
        ),
      ),
    ).length;
  const obligationsUnderReview =
    normalizedObligations.filter(
      (obligation) =>
        obligation.disputed ||
        obligation.blocked ||
        obligation.recoveryHold,
    ).length;

  const comparison = compareScenarios({
    scenarios,
  });

  return deepFreeze({
    scenarioAnalysisId: stableRecoveryId(
      'WCANALYSIS',
      {
        scope: normalizedScope,
        asOfDate: normalizedAsOfDate,
        scenarioIds: scenarios
          .map((scenario) => scenario.scenarioId)
          .sort(),
      },
    ),
    scope: normalizedScope,
    asOfDate: normalizedAsOfDate,
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    inputCoverage: {
      obligationCount:
        normalizedObligations.length,
      obligationsWithTerms,
      obligationsWithoutTerms:
        normalizedObligations.length -
        obligationsWithTerms,
      obligationsWithDerivableDueDate:
        obligationsWithDueDate,
      obligationsUnderReview,
      cashBalanceCount:
        normalizedCash.length,
      reserveCount:
        normalizedReserves.length,
      liquidityModelled:
        normalizedCash.length > 0,
      currencies: Object.freeze(
        [
          ...new Set(
            normalizedObligations.map(
              (obligation) =>
                obligation.amount.currency,
            ),
          ),
        ].sort(),
      ),
    },
    assumptions: {
      annualCostOfCapitalBps: safeCostBps,
      deferDays: safeDeferDays,
      customPlannedPaymentCount:
        customPlanByObligationId.size,
      cashBalancesAreImportedInputs: true,
      noExternalBankOrErpAccess: true,
    },
    scenarios: Object.freeze(scenarios),
    comparison,
    limitations: Object.freeze([
      'Every scenario is a simulation; nothing here is executed, approved or realized.',
      normalizedCash.length === 0
        ? 'No cash balances were imported, so the analysis is limited to AP obligation timing and does not imply cash availability.'
        : 'Cash availability is based solely on imported balances supplied as inputs.',
      obligationsWithTerms <
      normalizedObligations.length
        ? `${normalizedObligations.length - obligationsWithTerms} obligation(s) have no represented supplier terms; discount and due-date coverage is reduced.`
        : 'All obligations have represented supplier terms.',
      'Cross-currency aggregation and FX conversion are not performed.',
    ]),
  });
}

function compareScenarios({ scenarios }) {
  const currencies = [
    ...new Set(
      scenarios.flatMap((scenario) =>
        scenario.currencySummaries.map(
          (summary) => summary.currency,
        ),
      ),
    ),
  ].sort();
  const baseline =
    scenarios.find(
      (scenario) =>
        scenario.scenarioType ===
        WORKING_CAPITAL_SCENARIO_TYPE
          .AP_OUTFLOW_BASELINE,
    ) || scenarios[0];

  const rows = [];

  for (const currency of currencies) {
    const baselineSummary =
      baseline.currencySummaries.find(
        (summary) =>
          summary.currency === currency,
      );
    const baselineOutflow = BigInt(
      baselineSummary?.projectedOutflow
        .amountMinor || '0',
    );
    const baselineDiscount = BigInt(
      baselineSummary
        ?.simulatedDiscountBenefit
        .amountMinor || '0',
    );

    for (const scenario of scenarios) {
      const summary =
        scenario.currencySummaries.find(
          (item) => item.currency === currency,
        );
      const outflow = BigInt(
        summary?.projectedOutflow
          .amountMinor || '0',
      );
      const discount = BigInt(
        summary?.simulatedDiscountBenefit
          .amountMinor || '0',
      );
      const shortfallDates =
        scenario.liquidity.dates
          .filter(
            (item) =>
              item.currency === currency &&
              item.coverageState ===
                LIQUIDITY_COVERAGE_STATE
                  .CASH_SHORTFALL,
          )
          .map((item) => item.date);
      const reserveBreachDates =
        scenario.liquidity.dates
          .filter(
            (item) =>
              item.currency === currency &&
              item.coverageState ===
                LIQUIDITY_COVERAGE_STATE
                  .COVERED_BUT_RESERVE_BREACH,
          )
          .map((item) => item.date);

      rows.push(
        deepFreeze({
          scenarioId: scenario.scenarioId,
          scenarioType:
            scenario.scenarioType,
          currency,
          projectedOutflow: moneySnapshot(
            outflow,
            currency,
          ),
          simulatedDiscountBenefit:
            moneySnapshot(discount, currency),
          outflowDeltaVsBaseline:
            moneySnapshot(
              outflow - baselineOutflow,
              currency,
            ),
          discountDeltaVsBaseline:
            moneySnapshot(
              discount - baselineDiscount,
              currency,
            ),
          heldForReviewCount:
            summary?.heldForReviewCount || 0,
          earliestPaymentDate:
            scenario.earliestPaymentDate,
          latestPaymentDate:
            scenario.latestPaymentDate,
          liquidityCoverageState:
            scenario.liquidity.coverageState,
          firstShortfallDate:
            minIsoDate(shortfallDates),
          firstReserveBreachDate:
            minIsoDate(reserveBreachDates),
          isBaseline:
            scenario.scenarioId ===
            baseline.scenarioId,
        }),
      );
    }
  }

  const candidatesForConsideration =
    currencies.map((currency) => {
      const feasible = rows.filter(
        (row) =>
          row.currency === currency &&
          row.liquidityCoverageState !==
            LIQUIDITY_COVERAGE_STATE
              .CASH_SHORTFALL,
      );
      const ranked = [...feasible].sort(
        (left, right) => {
          const leftNet = BigInt(
            left.simulatedDiscountBenefit
              .amountMinor,
          );
          const rightNet = BigInt(
            right.simulatedDiscountBenefit
              .amountMinor,
          );

          if (leftNet > rightNet) return -1;
          if (leftNet < rightNet) return 1;

          return String(
            left.latestPaymentDate || '',
          ).localeCompare(
            String(right.latestPaymentDate || ''),
          ) * -1;
        },
      );

      return deepFreeze({
        currency,
        candidateScenarioId:
          ranked[0]?.scenarioId || null,
        candidateScenarioType:
          ranked[0]?.scenarioType || null,
        basis:
          'Highest simulated discount benefit among scenarios without a modelled cash shortfall. This is a human decision aid, not a recommendation to pay.',
        feasibleScenarioCount:
          feasible.length,
      });
    });

  return deepFreeze({
    baselineScenarioId:
      baseline.scenarioId,
    rows: Object.freeze(rows),
    candidatesForConsideration:
      Object.freeze(
        candidatesForConsideration,
      ),
    limitations: Object.freeze([
      'Comparison rows are per currency; no cross-currency totals are produced.',
      'A candidate scenario is only a human-review aid and does not approve, schedule or execute payments.',
    ]),
  });
}

export function buildApOutflowProjection({
  scope,
  scenario,
  groupBy = 'SUPPLIER',
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!scenario?.scenarioId) {
    fail(
      'ERR_AP_OUTFLOW_PROJECTION_SCENARIO_REQUIRED',
    );
  }

  assertScopeIsolation(
    normalizedScope,
    scenario.scope,
    `scenario ${scenario.scenarioId}`,
  );

  const grouping = String(groupBy).toUpperCase();

  if (
    grouping !== 'SUPPLIER' &&
    grouping !== 'LEGAL_ENTITY' &&
    grouping !== 'DATE' &&
    grouping !== 'WEEK'
  ) {
    fail(
      'ERR_AP_OUTFLOW_PROJECTION_GROUP_BY_INVALID',
      grouping,
    );
  }

  function groupKeyFor(line) {
    if (grouping === 'SUPPLIER') {
      return line.supplierKey || 'UNKNOWN_SUPPLIER';
    }

    if (grouping === 'LEGAL_ENTITY') {
      return (
        line.legalEntityId ||
        normalizedScope.legalEntityId ||
        'UNKNOWN_LEGAL_ENTITY'
      );
    }

    if (grouping === 'WEEK') {
      const date = line.plannedPaymentDate;
      const parsed = new Date(
        `${date}T00:00:00.000Z`,
      );
      const day = parsed.getUTCDay();
      const mondayOffset =
        day === 0 ? -6 : 1 - day;

      return addDaysIso(date, mondayOffset);
    }

    return line.plannedPaymentDate;
  }

  const groups = new Map();
  const unscheduled = [];

  for (const line of safeArray(
    scenario.paymentPlanLines,
  )) {
    if (!line.plannedPaymentDate) {
      unscheduled.push(line);
      continue;
    }

    const key = [
      groupKeyFor(line),
      line.currency,
    ].join('::');

    if (!groups.has(key)) {
      groups.set(key, {
        groupKey: groupKeyFor(line),
        currency: line.currency,
        amountMinor: 0n,
        discountMinor: 0n,
        obligationIds: [],
        earliestDate: null,
        latestDate: null,
        unverifiedTermsCount: 0,
      });
    }

    const group = groups.get(key);

    group.amountMinor += BigInt(
      line.amount.amountMinor,
    );
    group.discountMinor += BigInt(
      line.netSimulatedBenefit.amountMinor,
    );
    group.obligationIds.push(line.obligationId);
    group.earliestDate = minIsoDate([
      group.earliestDate,
      line.plannedPaymentDate,
    ]);
    group.latestDate = maxIsoDate([
      group.latestDate,
      line.plannedPaymentDate,
    ]);
  }

  const rows = [...groups.values()]
    .sort((left, right) => {
      const keyOrder = String(
        left.groupKey,
      ).localeCompare(String(right.groupKey));

      return keyOrder !== 0
        ? keyOrder
        : left.currency.localeCompare(
            right.currency,
          );
    })
    .map((group) =>
      deepFreeze({
        groupBy: grouping,
        groupKey: group.groupKey,
        currency: group.currency,
        projectedOutflow: moneySnapshot(
          group.amountMinor,
          group.currency,
        ),
        simulatedDiscountBenefit:
          moneySnapshot(
            group.discountMinor,
            group.currency,
          ),
        obligationCount:
          group.obligationIds.length,
        obligationIds: Object.freeze(
          group.obligationIds.sort(),
        ),
        earliestPaymentDate:
          group.earliestDate,
        latestPaymentDate:
          group.latestDate,
      }),
    );

  return deepFreeze({
    apOutflowProjectionId:
      stableRecoveryId('APOUTFLOW', {
        scope: normalizedScope,
        scenarioId: scenario.scenarioId,
        grouping,
      }),
    scope: normalizedScope,
    scenarioId: scenario.scenarioId,
    scenarioType: scenario.scenarioType,
    groupBy: grouping,
    rows: Object.freeze(rows),
    unscheduledForReview: Object.freeze(
      unscheduled.map((line) =>
        deepFreeze({
          obligationId: line.obligationId,
          supplierKey: line.supplierKey,
          currency: line.currency,
          amount: line.amount,
          reason: line.reason,
        }),
      ),
    ),
    coverage: {
      scheduledObligationCount:
        safeArray(scenario.paymentPlanLines)
          .length - unscheduled.length,
      unscheduledObligationCount:
        unscheduled.length,
      liquidityCoverageState:
        scenario.liquidity?.coverageState ||
        LIQUIDITY_COVERAGE_STATE
          .NOT_MODELLED_NO_CASH_INPUT,
    },
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    limitations: Object.freeze([
      'Projection reflects one simulated scenario and the obligations represented in it.',
      'Obligations held for review are listed separately and excluded from outflow totals.',
      ...safeArray(scenario.limitations),
    ]),
  });
}

function applyObligationVariation({
  obligations,
  variation,
}) {
  return obligations
    .filter((obligation) => {
      if (
        variation.excludeDisputed &&
        (obligation.disputed ||
          obligation.blocked ||
          obligation.recoveryHold)
      ) {
        return false;
      }

      return true;
    })
    .map((obligation) => {
      let next = obligation;

      if (
        variation.receiptDateShiftDays &&
        !obligation.dueDate
      ) {
        const base =
          obligation.invoiceDate ||
          obligation.documentDate ||
          obligation.postingDate;

        if (base) {
          next = {
            ...next,
            invoiceDate: addDaysIso(
              base,
              variation.receiptDateShiftDays,
            ),
            limitations: [
              ...next.limitations,
              `Sensitivity: invoice/receipt date shifted by ${variation.receiptDateShiftDays} day(s).`,
            ],
          };
        }
      }

      if (variation.pendingCreditsBySupplier) {
        const credit =
          variation.pendingCreditsBySupplier.get(
            [
              obligation.supplierKey,
              obligation.openAmount.currency,
            ].join('::'),
          );

        if (credit && credit.remaining > 0n) {
          const open = BigInt(
            obligation.openAmount.amountMinor,
          );
          const applied =
            credit.remaining >= open
              ? open
              : credit.remaining;

          credit.remaining -= applied;
          next = {
            ...next,
            openAmount: moneySnapshot(
              open - applied,
              obligation.openAmount.currency,
            ),
            limitations: [
              ...next.limitations,
              `Sensitivity: ${applied.toString()} minor units of unapplied supplier credit assumed applied. This is an assumption, not a posted credit.`,
            ],
          };
        }
      }

      return next;
    });
}

function applyTermsVariation({
  terms,
  variation,
}) {
  if (!variation.verifiedTermsOnly) {
    return terms;
  }

  return safeArray(terms).filter((raw) => {
    const normalized = normalizePaymentTerms(raw);

    return normalized?.sourceVerified === true;
  });
}

function applyCashVariation({
  cashBalances,
  variation,
}) {
  if (!variation.cashHaircutBps) {
    return cashBalances;
  }

  return safeArray(cashBalances).map(
    (balance) => {
      const currency =
        balance.amount?.currency ||
        balance.currency;
      const amount = BigInt(
        balance.amount?.amountMinor ??
          balance.amountMinor ??
          0n,
      );
      const haircut =
        (amount * BigInt(variation.cashHaircutBps) +
          9_999n) /
        10_000n;

      return {
        ...balance,
        currency,
        amount: moneySnapshot(
          amount - haircut,
          currency,
        ),
        limitations: [
          ...safeArray(balance.limitations),
          `Sensitivity: cash balance reduced by ${variation.cashHaircutBps} bps.`,
        ],
      };
    },
  );
}

function normalizePendingCredits(
  pendingCredits,
) {
  if (!Array.isArray(pendingCredits)) {
    return null;
  }

  const map = new Map();

  for (const credit of pendingCredits) {
    const supplierKey = requiredText(
      credit.supplierKey,
      'ERR_SENSITIVITY_PENDING_CREDIT_SUPPLIER_KEY_REQUIRED',
    );
    const currency = requiredText(
      credit.amount?.currency ||
        credit.currency,
      'ERR_SENSITIVITY_PENDING_CREDIT_CURRENCY_REQUIRED',
    );
    const amount = BigInt(
      credit.amount?.amountMinor ??
        credit.amountMinor ??
        0n,
    );

    if (amount <= 0n) continue;

    const key = [supplierKey, currency].join(
      '::',
    );

    if (!map.has(key)) {
      map.set(key, { remaining: 0n });
    }

    map.get(key).remaining += amount;
  }

  return map;
}

export function buildWorkingCapitalSensitivity({
  scope,
  obligations = [],
  terms = [],
  cashBalances = [],
  minimumReserves = [],
  asOfDate,
  annualCostOfCapitalBps = 0,
  receiptDateShiftDays = 7,
  cashHaircutBps = 1_000,
  pendingSupplierCredits = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_WORKING_CAPITAL_SENSITIVITY_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const normalizedObligations =
    safeArray(obligations).map((obligation) =>
      normalizePayableObligation(
        obligation,
        normalizedScope,
      ),
    );
  const scenarioTypes = [
    WORKING_CAPITAL_SCENARIO_TYPE
      .PAY_ON_DUE_DATE,
    WORKING_CAPITAL_SCENARIO_TYPE
      .CAPTURE_ELIGIBLE_DISCOUNTS,
  ];

  const variations = [
    {
      caseKey: 'BASE',
      description:
        'All represented obligations, terms and imported cash as supplied.',
    },
    {
      caseKey: 'DISPUTED_EXCLUDED',
      description:
        'Disputed, blocked and recovery-held obligations removed from outflows.',
      excludeDisputed: true,
    },
    {
      caseKey: 'UNVERIFIED_TERMS_IGNORED',
      description:
        'Only terms from verified sources are used; inferred terms are ignored.',
      verifiedTermsOnly: true,
    },
    {
      caseKey: 'RECEIPT_DATES_LATER',
      description: `Invoice/receipt dates for obligations without an explicit due date shifted ${receiptDateShiftDays} day(s) later.`,
      receiptDateShiftDays: Math.max(
        0,
        Number(receiptDateShiftDays) || 0,
      ),
    },
    {
      caseKey: 'CASH_HAIRCUT',
      description: `Imported cash balances reduced by ${cashHaircutBps} bps.`,
      cashHaircutBps: Math.max(
        0,
        Number(cashHaircutBps) || 0,
      ),
    },
  ];

  if (Array.isArray(pendingSupplierCredits)) {
    variations.push({
      caseKey: 'PENDING_CREDITS_APPLIED',
      description:
        'Unapplied supplier credits assumed applied against open obligations of the same supplier and currency.',
      pendingCredits: pendingSupplierCredits,
    });
  }

  const cases = variations.map((variation) => {
    const pendingCreditsBySupplier =
      variation.pendingCredits
        ? normalizePendingCredits(
            variation.pendingCredits,
          )
        : null;
    const variedObligations =
      applyObligationVariation({
        obligations: normalizedObligations,
        variation: {
          ...variation,
          pendingCreditsBySupplier,
        },
      });
    const variedTerms = applyTermsVariation({
      terms,
      variation,
    });
    const variedCash = applyCashVariation({
      cashBalances,
      variation,
    });
    const analysis =
      buildWorkingCapitalScenarioAnalysis({
        scope: normalizedScope,
        obligations: variedObligations,
        terms: variedTerms,
        cashBalances: variedCash,
        minimumReserves,
        asOfDate: normalizedAsOfDate,
        scenarioTypes,
        annualCostOfCapitalBps,
      });

    return deepFreeze({
      caseKey: variation.caseKey,
      description: variation.description,
      scenarioAnalysisId:
        analysis.scenarioAnalysisId,
      obligationCount:
        variedObligations.length,
      scenarios: analysis.scenarios.map(
        (scenario) =>
          deepFreeze({
            scenarioId: scenario.scenarioId,
            scenarioType:
              scenario.scenarioType,
            currencySummaries:
              scenario.currencySummaries,
            liquidityCoverageState:
              scenario.liquidity.coverageState,
            latestPaymentDate:
              scenario.latestPaymentDate,
          }),
      ),
    });
  });

  const base = cases[0];
  const deltas = [];

  for (const sensitivityCase of cases.slice(1)) {
    for (const scenario of sensitivityCase.scenarios) {
      const baseScenario = base.scenarios.find(
        (item) =>
          item.scenarioType ===
          scenario.scenarioType,
      );

      for (const summary of scenario.currencySummaries) {
        const baseSummary =
          baseScenario?.currencySummaries.find(
            (item) =>
              item.currency ===
              summary.currency,
          );
        const baseOutflow = BigInt(
          baseSummary?.projectedOutflow
            .amountMinor || '0',
        );
        const baseDiscount = BigInt(
          baseSummary
            ?.simulatedDiscountBenefit
            .amountMinor || '0',
        );

        deltas.push(
          deepFreeze({
            caseKey: sensitivityCase.caseKey,
            scenarioType:
              scenario.scenarioType,
            currency: summary.currency,
            outflowDelta: moneySnapshot(
              BigInt(
                summary.projectedOutflow
                  .amountMinor,
              ) - baseOutflow,
              summary.currency,
            ),
            discountBenefitDelta:
              moneySnapshot(
                BigInt(
                  summary
                    .simulatedDiscountBenefit
                    .amountMinor,
                ) - baseDiscount,
                summary.currency,
              ),
            liquidityCoverageChanged:
              baseScenario
                ?.liquidityCoverageState !==
              scenario.liquidityCoverageState,
            liquidityCoverageState:
              scenario.liquidityCoverageState,
          }),
        );
      }
    }
  }

  return deepFreeze({
    sensitivityAnalysisId:
      stableRecoveryId('WCSENSITIVITY', {
        scope: normalizedScope,
        asOfDate: normalizedAsOfDate,
        caseIds: cases.map(
          (item) => item.scenarioAnalysisId,
        ),
      }),
    scope: normalizedScope,
    asOfDate: normalizedAsOfDate,
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    cases: Object.freeze(cases),
    deltasVsBase: Object.freeze(deltas),
    limitations: Object.freeze([
      'Sensitivity cases are explicit assumption changes applied to simulated scenarios.',
      'Assumed credit application is not a posted credit, supplier acceptance or recovered cash.',
      'Results remain per currency and are never converted or pooled across currencies.',
    ]),
  });
}

export function summarizeOpenObligationAging({
  scope,
  obligations = [],
  terms = [],
  asOfDate,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_OBLIGATION_AGING_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const termsIndex = buildTermsIndexes(terms);
  const buckets = new Map();

  function bucketFor(daysPastDue) {
    if (daysPastDue === null) {
      return 'UNKNOWN_DUE_DATE';
    }

    if (daysPastDue <= 0) return 'NOT_YET_DUE';
    if (daysPastDue <= 30) return 'PAST_DUE_1_30';
    if (daysPastDue <= 60) return 'PAST_DUE_31_60';
    if (daysPastDue <= 90) return 'PAST_DUE_61_90';

    return 'PAST_DUE_OVER_90';
  }

  for (const raw of safeArray(obligations)) {
    const obligation = normalizePayableObligation(
      raw,
      normalizedScope,
    );
    const dueDate = obligationDueDateFallback(
      obligation,
      termsForObligation(obligation, termsIndex),
    );
    const daysPastDue = dueDate
      ? daysBetweenIso(dueDate, normalizedAsOfDate)
      : null;
    const bucket = bucketFor(daysPastDue);
    const key = [
      bucket,
      obligation.openAmount.currency,
    ].join('::');

    if (!buckets.has(key)) {
      buckets.set(key, {
        bucket,
        currency: obligation.openAmount.currency,
        amountMinor: 0n,
        obligationIds: [],
      });
    }

    const entry = buckets.get(key);

    entry.amountMinor += BigInt(
      obligation.openAmount.amountMinor,
    );
    entry.obligationIds.push(
      obligation.obligationId,
    );
  }

  return deepFreeze({
    agingSummaryId: stableRecoveryId(
      'APAGING',
      {
        scope: normalizedScope,
        asOfDate: normalizedAsOfDate,
        keys: [...buckets.keys()].sort(),
      },
    ),
    scope: normalizedScope,
    asOfDate: normalizedAsOfDate,
    rows: Object.freeze(
      [...buckets.values()]
        .sort((left, right) => {
          const bucketOrder =
            left.bucket.localeCompare(
              right.bucket,
            );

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
            openAmount: moneySnapshot(
              entry.amountMinor,
              entry.currency,
            ),
            obligationCount:
              entry.obligationIds.length,
            obligationIds: Object.freeze(
              entry.obligationIds.sort(),
            ),
          }),
        ),
    ),
    limitations: Object.freeze([
      'Aging uses derived due dates; obligations without a derivable due date are reported separately.',
      'Open amounts are taken from represented obligations and are not confirmed against supplier statements by this function.',
    ]),
  });
}
