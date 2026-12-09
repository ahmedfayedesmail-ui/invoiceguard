// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Payment terms, due-date calendar and early-payment discount calculations.
//
// Financial truth invariants:
// - Discount benefits are simulated or eligible opportunities, not realized
//   savings.
// - Exact integer arithmetic is used for all money.
// - Missing supplier terms or cash inputs lower coverage and are disclosed.
// - Early-payment discounts are not executable unless the payment date,
//   obligation amount, terms and imported liquidity assumptions support them.
// - This module does not initiate payment, block payment or mutate ERP state.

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

export const PAYMENT_TERM_SOURCE =
  Object.freeze({
    SUPPLIER_MASTER: 'SUPPLIER_MASTER',
    INVOICE_TERMS: 'INVOICE_TERMS',
    CONTRACT_TERMS: 'CONTRACT_TERMS',
    PURCHASE_ORDER_TERMS:
      'PURCHASE_ORDER_TERMS',
    USER_CONFIGURED: 'USER_CONFIGURED',
    INFERRED_UNVERIFIED:
      'INFERRED_UNVERIFIED',
  });

export const DISCOUNT_ELIGIBILITY =
  Object.freeze({
    ELIGIBLE: 'ELIGIBLE',
    EXPIRED: 'EXPIRED',
    NOT_YET_PAYABLE: 'NOT_YET_PAYABLE',
    NO_DISCOUNT_TERMS:
      'NO_DISCOUNT_TERMS',
    TERMS_MISSING: 'TERMS_MISSING',
    DISPUTED_OR_BLOCKED:
      'DISPUTED_OR_BLOCKED',
    AMOUNT_NOT_POSITIVE:
      'AMOUNT_NOT_POSITIVE',
    DATE_INPUT_MISSING:
      'DATE_INPUT_MISSING',
  });

export const PAYMENT_TIMING_OPTION =
  Object.freeze({
    PAY_ON_DUE_DATE: 'PAY_ON_DUE_DATE',
    CAPTURE_EARLY_DISCOUNT:
      'CAPTURE_EARLY_DISCOUNT',
    PAY_ON_PLANNED_DATE:
      'PAY_ON_PLANNED_DATE',
    REQUEST_CLARIFICATION:
      'REQUEST_CLARIFICATION',
  });

const VERIFIED_TERM_SOURCES = new Set([
  PAYMENT_TERM_SOURCE.SUPPLIER_MASTER,
  PAYMENT_TERM_SOURCE.INVOICE_TERMS,
  PAYMENT_TERM_SOURCE.CONTRACT_TERMS,
  PAYMENT_TERM_SOURCE
    .PURCHASE_ORDER_TERMS,
  PAYMENT_TERM_SOURCE.USER_CONFIGURED,
]);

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
  const normalized = normalizeIsoDate(
    date,
    'ERR_PAYMENT_TERMS_DATE_INVALID',
  );
  const parsed = Date.parse(
    `${normalized}T00:00:00.000Z`,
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

function normalizeEvidenceReference(reference) {
  if (!reference) return null;

  return Object.freeze({
    evidenceId:
      optionalText(reference.evidenceId),
    sourceId: optionalText(
      reference.sourceId,
    ),
    sourceSha256:
      optionalText(
        reference.sourceSha256,
      ),
    filename: optionalText(
      reference.filename,
    ),
    rowNumber:
      reference.rowNumber ?? null,
    lineId: optionalText(reference.lineId),
    sourceRecordId:
      optionalText(
        reference.sourceRecordId,
      ),
    fieldReferences: Object.freeze(
      sortedUnique(
        reference.fieldReferences || [],
      ),
    ),
    sourceKind:
      optionalText(reference.sourceKind),
    authenticityVerified:
      reference.authenticityVerified === true,
    integrityHashPresent:
      reference.integrityHashPresent === true ||
      Boolean(reference.sourceSha256),
  });
}

function normalizeEvidenceReferences(
  references = [],
) {
  return Object.freeze(
    safeArray(references)
      .map(normalizeEvidenceReference)
      .filter(Boolean),
  );
}

function normalizeDiscountTier(tier, index) {
  if (!tier || typeof tier !== 'object') {
    fail(
      'ERR_DISCOUNT_TIER_INVALID',
      String(index),
    );
  }

  const discountBps = Number(
    tier.discountBps,
  );

  if (
    !Number.isSafeInteger(discountBps) ||
    discountBps <= 0 ||
    discountBps >= 10_000
  ) {
    fail(
      'ERR_DISCOUNT_TIER_BPS_INVALID',
      String(index),
    );
  }

  const withinDays =
    tier.withinDays === null ||
    tier.withinDays === undefined
      ? null
      : Number(tier.withinDays);
  const explicitDate = maybeIsoDate(
    tier.discountDate,
    'ERR_DISCOUNT_TIER_DATE_INVALID',
  );

  if (
    explicitDate === null &&
    (!Number.isSafeInteger(withinDays) ||
      withinDays < 0)
  ) {
    fail(
      'ERR_DISCOUNT_TIER_WINDOW_REQUIRED',
      String(index),
    );
  }

  return deepFreeze({
    tierId:
      optionalText(tier.tierId) ||
      `tier-${index + 1}`,
    discountBps,
    withinDays,
    discountDate: explicitDate,
    minimumAmountMinor:
      tier.minimumAmountMinor === null ||
      tier.minimumAmountMinor === undefined
        ? null
        : BigInt(tier.minimumAmountMinor).toString(),
    notes: optionalText(tier.notes),
  });
}

export function normalizePaymentTerms(
  terms,
) {
  if (!terms) return null;

  if (typeof terms !== 'object') {
    fail('ERR_PAYMENT_TERMS_INVALID');
  }

  const source =
    optionalText(terms.source) ||
    PAYMENT_TERM_SOURCE.USER_CONFIGURED;

  if (
    !Object.values(PAYMENT_TERM_SOURCE).includes(
      source,
    )
  ) {
    fail(
      'ERR_PAYMENT_TERM_SOURCE_INVALID',
      source,
    );
  }

  const netDays =
    terms.netDays === null ||
    terms.netDays === undefined
      ? null
      : Number(terms.netDays);
  const explicitDueDate = maybeIsoDate(
    terms.dueDate,
    'ERR_PAYMENT_TERMS_DUE_DATE_INVALID',
  );

  if (
    explicitDueDate === null &&
    (netDays === null ||
      !Number.isSafeInteger(netDays) ||
      netDays < 0)
  ) {
    fail(
      'ERR_PAYMENT_TERMS_NET_DAYS_OR_DUE_DATE_REQUIRED',
    );
  }

  const discountTiers = safeArray(
    terms.discountTiers,
  )
    .map(normalizeDiscountTier)
    .sort((left, right) => {
      const leftDate = left.discountDate || '';
      const rightDate = right.discountDate || '';

      if (leftDate && rightDate) {
        return leftDate.localeCompare(rightDate);
      }

      if (left.withinDays !== right.withinDays) {
        return (
          (left.withinDays ?? 99999) -
          (right.withinDays ?? 99999)
        );
      }

      return right.discountBps - left.discountBps;
    });

  return deepFreeze({
    termsId:
      optionalText(terms.termsId) ||
      stableRecoveryId('PTERMS', {
        source,
        netDays,
        explicitDueDate,
        discountTiers,
        supplierKey:
          optionalText(terms.supplierKey),
      }),
    supplierKey:
      optionalText(terms.supplierKey),
    source,
    sourceVerified:
      VERIFIED_TERM_SOURCES.has(source),
    netDays,
    dueDate: explicitDueDate,
    discountTiers: Object.freeze(
      discountTiers,
    ),
    evidence: normalizeEvidenceReferences(
      terms.evidence,
    ),
    limitations: Object.freeze([
      ...(terms.limitations || []),
      ...(source ===
      PAYMENT_TERM_SOURCE
        .INFERRED_UNVERIFIED
        ? [
            'Terms are inferred and must be confirmed before treating a discount as executable.',
          ]
        : []),
    ]),
  });
}

function supplierKeyFromObligation(obligation) {
  if (obligation.supplierKey) {
    return obligation.supplierKey;
  }

  if (obligation.supplierAccountId) {
    return `ACCOUNT:${obligation.supplierAccountId}`;
  }

  if (obligation.supplierId) {
    return `SUPPLIER:${obligation.supplierId}`;
  }

  if (obligation.supplierTaxId) {
    return `TAX:${obligation.supplierTaxId}`;
  }

  return null;
}

export function normalizePayableObligation(
  obligation,
  scope,
) {
  if (!obligation || typeof obligation !== 'object') {
    fail('ERR_PAYABLE_OBLIGATION_INVALID');
  }

  if (obligation.scope) {
    assertScopeIsolation(
      scope,
      obligation.scope,
      `payable obligation ${obligation.obligationId || obligation.lineId || ''}`,
    );
  }

  const obligationId =
    optionalText(obligation.obligationId) ||
    optionalText(obligation.lineId) ||
    stableRecoveryId('PAYABLE', {
      scope,
      sourceRecordId:
        obligation.sourceRecordId,
      reference:
        obligation.normalizedReference ||
        obligation.reference,
      supplierKey:
        supplierKeyFromObligation(
          obligation,
        ),
      amountMinor:
        obligation.amount?.amountMinor ??
        obligation.amountMinor,
      currency:
        obligation.amount?.currency ??
        obligation.currency,
    });
  const currency = requiredText(
    obligation.amount?.currency ||
      obligation.currency,
    'ERR_PAYABLE_OBLIGATION_CURRENCY_REQUIRED',
  );
  const amountMinor = BigInt(
    obligation.amount?.amountMinor ??
      obligation.amountMinor ??
      0n,
  );

  return deepFreeze({
    obligationId,
    scope,
    sourceLineId:
      optionalText(obligation.lineId),
    sourceRecordId:
      optionalText(
        obligation.sourceRecordId,
      ),
    sourceKind:
      optionalText(obligation.sourceKind),
    supplierKey:
      supplierKeyFromObligation(
        obligation,
      ),
    legalEntityId:
      optionalText(
        obligation.legalEntityId ||
          obligation.scope?.legalEntityId,
      ),
    reference:
      optionalText(
        obligation.normalizedReference ||
          obligation.reference,
      ),
    documentDate: maybeIsoDate(
      obligation.documentDate,
      'ERR_PAYABLE_DOCUMENT_DATE_INVALID',
    ),
    postingDate: maybeIsoDate(
      obligation.postingDate,
      'ERR_PAYABLE_POSTING_DATE_INVALID',
    ),
    invoiceDate: maybeIsoDate(
      obligation.invoiceDate ||
        obligation.documentDate,
      'ERR_PAYABLE_INVOICE_DATE_INVALID',
    ),
    receiptDate: maybeIsoDate(
      obligation.receiptDate,
      'ERR_PAYABLE_RECEIPT_DATE_INVALID',
    ),
    dueDate: maybeIsoDate(
      obligation.dueDate,
      'ERR_PAYABLE_DUE_DATE_INVALID',
    ),
    plannedPaymentDate: maybeIsoDate(
      obligation.plannedPaymentDate,
      'ERR_PAYABLE_PLANNED_PAYMENT_DATE_INVALID',
    ),
    amount: moneySnapshot(
      amountMinor,
      currency,
    ),
    openAmount: moneySnapshot(
      BigInt(
        obligation.openAmount?.amountMinor ??
          obligation.openAmountMinor ??
          amountMinor,
      ),
      currency,
    ),
    blocked:
      obligation.blocked === true,
    disputed:
      obligation.disputed === true,
    recoveryHold:
      obligation.recoveryHold === true,
    paymentApproved:
      obligation.paymentApproved === true,
    evidence: normalizeEvidenceReferences(
      obligation.evidence,
    ),
    limitations: Object.freeze([
      ...(obligation.limitations || []),
    ]),
  });
}

export function calculateDueDate({
  obligation,
  terms = null,
} = {}) {
  const normalizedTerms =
    normalizePaymentTerms(terms);
  const invoiceDate =
    obligation.invoiceDate ||
    obligation.documentDate ||
    obligation.postingDate;

  if (obligation.dueDate) {
    return deepFreeze({
      dueDate: obligation.dueDate,
      basis: 'OBLIGATION_EXPLICIT_DUE_DATE',
      termsId:
        normalizedTerms?.termsId || null,
      sourceVerified: true,
      limitations: [],
    });
  }

  if (normalizedTerms?.dueDate) {
    return deepFreeze({
      dueDate: normalizedTerms.dueDate,
      basis: 'TERMS_EXPLICIT_DUE_DATE',
      termsId: normalizedTerms.termsId,
      sourceVerified:
        normalizedTerms.sourceVerified,
      limitations:
        normalizedTerms.limitations,
    });
  }

  if (
    normalizedTerms?.netDays !== null &&
    normalizedTerms?.netDays !==
      undefined &&
    invoiceDate
  ) {
    return deepFreeze({
      dueDate: addDaysIso(
        invoiceDate,
        normalizedTerms.netDays,
      ),
      basis: 'INVOICE_DATE_PLUS_NET_DAYS',
      termsId: normalizedTerms.termsId,
      sourceVerified:
        normalizedTerms.sourceVerified,
      limitations:
        normalizedTerms.limitations,
    });
  }

  return deepFreeze({
    dueDate: null,
    basis: 'DUE_DATE_NOT_DERIVABLE',
    termsId:
      normalizedTerms?.termsId || null,
    sourceVerified:
      normalizedTerms?.sourceVerified ||
      false,
    limitations: [
      'No explicit due date, invoice date or net-day term supports a due-date calculation.',
    ],
  });
}

function discountDateForTier(
  tier,
  obligation,
) {
  if (tier.discountDate) {
    return tier.discountDate;
  }

  const startDate =
    obligation.invoiceDate ||
    obligation.documentDate ||
    obligation.postingDate;

  if (!startDate || tier.withinDays === null) {
    return null;
  }

  return addDaysIso(startDate, tier.withinDays);
}

function conservativePercentAmount(
  amountMinor,
  bps,
) {
  const amount = BigInt(amountMinor);
  const numerator = amount * BigInt(bps);

  return numerator / 10_000n;
}

function conservativeInterestCost({
  amountMinor,
  annualCostBps,
  daysAccelerated,
}) {
  const amount = BigInt(amountMinor);
  const bps = BigInt(annualCostBps);
  const days = BigInt(Math.max(0, daysAccelerated));
  const numerator = amount * bps * days;
  const denominator = 10_000n * 365n;

  return (numerator + denominator - 1n) / denominator;
}

function eligibleTierForDate({
  obligation,
  terms,
  asOfDate,
  plannedPaymentDate,
}) {
  const tiers = safeArray(terms?.discountTiers);
  const eligible = [];

  for (const tier of tiers) {
    const discountDate =
      discountDateForTier(tier, obligation);

    if (!discountDate) continue;

    if (
      tier.minimumAmountMinor !== null &&
      BigInt(obligation.openAmount.amountMinor) <
        BigInt(tier.minimumAmountMinor)
    ) {
      continue;
    }

    if (
      asOfDate <= discountDate &&
      plannedPaymentDate <= discountDate
    ) {
      eligible.push({
        ...tier,
        discountDate,
      });
    }
  }

  return (
    eligible.sort((left, right) => {
      if (
        left.discountBps !==
        right.discountBps
      ) {
        return (
          right.discountBps -
          left.discountBps
        );
      }

      return left.discountDate.localeCompare(
        right.discountDate,
      );
    })[0] || null
  );
}

export function evaluateEarlyPaymentDiscount({
  scope,
  obligation,
  terms = null,
  asOfDate,
  plannedPaymentDate = null,
  annualCostOfCapitalBps = 0,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedObligation =
    normalizePayableObligation(
      obligation,
      normalizedScope,
    );
  const normalizedTerms =
    normalizePaymentTerms(terms);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_DISCOUNT_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const dueDateResult = calculateDueDate({
    obligation: normalizedObligation,
    terms: normalizedTerms,
  });
  const targetPaymentDate =
    maybeIsoDate(
      plannedPaymentDate ||
        normalizedObligation
          .plannedPaymentDate ||
        normalizedAsOfDate,
      'ERR_DISCOUNT_PLANNED_PAYMENT_DATE_INVALID',
    ) || normalizedAsOfDate;

  let eligibility =
    DISCOUNT_ELIGIBILITY.ELIGIBLE;
  const limitations = [];

  if (!normalizedTerms) {
    eligibility =
      DISCOUNT_ELIGIBILITY.TERMS_MISSING;
    limitations.push(
      'Supplier payment terms were not provided.',
    );
  } else if (
    normalizedTerms.discountTiers.length === 0
  ) {
    eligibility =
      DISCOUNT_ELIGIBILITY.NO_DISCOUNT_TERMS;
    limitations.push(
      'No early-payment discount tiers are represented in the verified terms.',
    );
  } else if (
    BigInt(
      normalizedObligation.openAmount
        .amountMinor,
    ) <= 0n
  ) {
    eligibility =
      DISCOUNT_ELIGIBILITY.AMOUNT_NOT_POSITIVE;
    limitations.push(
      'The obligation open amount is not positive.',
    );
  } else if (
    normalizedObligation.disputed ||
    normalizedObligation.blocked ||
    normalizedObligation.recoveryHold
  ) {
    eligibility =
      DISCOUNT_ELIGIBILITY
        .DISPUTED_OR_BLOCKED;
    limitations.push(
      'The obligation is disputed, blocked or under recovery hold.',
    );
  } else if (
    !normalizedAsOfDate ||
    !targetPaymentDate
  ) {
    eligibility =
      DISCOUNT_ELIGIBILITY.DATE_INPUT_MISSING;
    limitations.push(
      'As-of date or planned payment date is missing.',
    );
  }

  const selectedTier =
    eligibility ===
      DISCOUNT_ELIGIBILITY.ELIGIBLE
      ? eligibleTierForDate({
          obligation:
            normalizedObligation,
          terms: normalizedTerms,
          asOfDate: normalizedAsOfDate,
          plannedPaymentDate:
            targetPaymentDate,
        })
      : null;

  if (
    eligibility ===
      DISCOUNT_ELIGIBILITY.ELIGIBLE &&
    !selectedTier
  ) {
    eligibility =
      DISCOUNT_ELIGIBILITY.EXPIRED;
    limitations.push(
      'No discount tier remains available for the as-of and planned payment dates.',
    );
  }

  const dueDate = dueDateResult.dueDate;
  const daysAccelerated =
    dueDate && targetPaymentDate
      ? Math.max(
          0,
          daysBetweenIso(
            targetPaymentDate,
            dueDate,
          ) || 0,
        )
      : 0;
  const discountAmountMinor = selectedTier
    ? conservativePercentAmount(
        normalizedObligation.openAmount
          .amountMinor,
        selectedTier.discountBps,
      )
    : 0n;
  const opportunityCostMinor =
    selectedTier &&
    annualCostOfCapitalBps > 0
      ? conservativeInterestCost({
          amountMinor:
            normalizedObligation.openAmount
              .amountMinor,
          annualCostBps:
            annualCostOfCapitalBps,
          daysAccelerated,
        })
      : 0n;
  const netBenefitMinor =
    discountAmountMinor >
    opportunityCostMinor
      ? discountAmountMinor -
        opportunityCostMinor
      : 0n;

  return deepFreeze({
    discountEvaluationId:
      stableRecoveryId(
        'DISCOUNTEVAL',
        {
          scope: normalizedScope,
          obligationId:
            normalizedObligation
              .obligationId,
          termsId:
            normalizedTerms?.termsId ||
            null,
          asOfDate: normalizedAsOfDate,
          targetPaymentDate,
          annualCostOfCapitalBps,
        },
      ),
    scope: normalizedScope,
    obligationId:
      normalizedObligation.obligationId,
    supplierKey:
      normalizedObligation.supplierKey,
    currency:
      normalizedObligation.amount.currency,
    asOfDate: normalizedAsOfDate,
    targetPaymentDate,
    dueDate:
      dueDateResult.dueDate,
    dueDateBasis:
      dueDateResult.basis,
    termsId:
      normalizedTerms?.termsId || null,
    termSource:
      normalizedTerms?.source || null,
    termSourceVerified:
      normalizedTerms?.sourceVerified ||
      false,
    selectedTier: selectedTier
      ? deepFreeze(selectedTier)
      : null,
    eligibility,
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    openAmount:
      normalizedObligation.openAmount,
    grossDiscount: moneySnapshot(
      discountAmountMinor,
      normalizedObligation.amount.currency,
    ),
    opportunityCost: moneySnapshot(
      opportunityCostMinor,
      normalizedObligation.amount.currency,
    ),
    netSimulatedBenefit: moneySnapshot(
      netBenefitMinor,
      normalizedObligation.amount.currency,
    ),
    daysAccelerated,
    calculation: {
      formula:
        'floor(open_amount_minor * discount_bps / 10000) - ceil(open_amount_minor * annual_cost_bps * days_accelerated / (10000 * 365))',
      discountBps:
        selectedTier?.discountBps || 0,
      annualCostOfCapitalBps,
      rounding:
        'discount_floor_minor_unit_cost_ceil_minor_unit',
      discountAmountMinor:
        discountAmountMinor.toString(),
      opportunityCostMinor:
        opportunityCostMinor.toString(),
      netBenefitMinor:
        netBenefitMinor.toString(),
    },
    evidence: Object.freeze([
      ...normalizedObligation.evidence,
      ...(normalizedTerms?.evidence || []),
    ]),
    limitations: Object.freeze([
      ...limitations,
      ...safeArray(
        normalizedTerms?.limitations,
      ),
      ...safeArray(
        normalizedObligation.limitations,
      ),
      'Discount value is decision support only and is not realized savings.',
      'Actual execution requires payment authorization, supplier terms verification and liquidity checks outside this calculation.',
    ]),
  });
}

function termsForObligation(
  obligation,
  termsBySupplierKey,
  termsByObligationId,
) {
  return (
    termsByObligationId.get(
      obligation.obligationId,
    ) ||
    termsBySupplierKey.get(
      obligation.supplierKey,
    ) ||
    null
  );
}

export function buildPaymentDueCalendar({
  scope,
  obligations = [],
  terms = [],
  asOfDate,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_PAYMENT_CALENDAR_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const normalizedObligations =
    safeArray(obligations).map((obligation) =>
      normalizePayableObligation(
        obligation,
        normalizedScope,
      ),
    );
  const normalizedTerms = safeArray(terms)
    .map(normalizePaymentTerms)
    .filter(Boolean);
  const termsBySupplierKey = new Map();
  const termsByObligationId = new Map();

  for (const term of normalizedTerms) {
    if (term.supplierKey) {
      termsBySupplierKey.set(
        term.supplierKey,
        term,
      );
    }

    if (term.obligationId) {
      termsByObligationId.set(
        term.obligationId,
        term,
      );
    }
  }

  const items = normalizedObligations.map(
    (obligation) => {
      const obligationTerms =
        termsForObligation(
          obligation,
          termsBySupplierKey,
          termsByObligationId,
        );
      const due = calculateDueDate({
        obligation,
        terms: obligationTerms,
      });
      const discountEvaluations =
        safeArray(
          obligationTerms?.discountTiers,
        ).map((tier) =>
          evaluateEarlyPaymentDiscount({
            scope: normalizedScope,
            obligation,
            terms: {
              ...obligationTerms,
              discountTiers: [tier],
            },
            asOfDate: normalizedAsOfDate,
            plannedPaymentDate:
              minIsoDate([
                discountDateForTier(
                  tier,
                  obligation,
                ),
                due.dueDate,
              ]) ||
              normalizedAsOfDate,
          }),
        );
      const bestDiscount =
        discountEvaluations
          .filter(
            (evaluation) =>
              evaluation.eligibility ===
              DISCOUNT_ELIGIBILITY.ELIGIBLE,
          )
          .sort((left, right) => {
            const leftNet = BigInt(
              left.netSimulatedBenefit
                .amountMinor,
            );
            const rightNet = BigInt(
              right.netSimulatedBenefit
                .amountMinor,
            );

            if (leftNet > rightNet) return -1;
            if (leftNet < rightNet) return 1;

            return left.targetPaymentDate.localeCompare(
              right.targetPaymentDate,
            );
          })[0] || null;
      const daysUntilDue = due.dueDate
        ? daysBetweenIso(
            normalizedAsOfDate,
            due.dueDate,
          )
        : null;

      return deepFreeze({
        calendarItemId: stableRecoveryId(
          'PAYCAL',
          {
            scope: normalizedScope,
            obligationId:
              obligation.obligationId,
            asOfDate: normalizedAsOfDate,
            dueDate: due.dueDate,
          },
        ),
        scope: normalizedScope,
        obligationId:
          obligation.obligationId,
        supplierKey:
          obligation.supplierKey,
        legalEntityId:
          obligation.legalEntityId,
        reference: obligation.reference,
        currency:
          obligation.amount.currency,
        openAmount:
          obligation.openAmount,
        dueDate: due.dueDate,
        dueDateBasis: due.basis,
        daysUntilDue,
        timingBucket:
          daysUntilDue === null
            ? 'UNKNOWN_DUE_DATE'
            : daysUntilDue < 0
              ? 'OVERDUE'
              : daysUntilDue <= 7
                ? 'DUE_0_7_DAYS'
                : daysUntilDue <= 30
                  ? 'DUE_8_30_DAYS'
                  : 'DUE_AFTER_30_DAYS',
        bestDiscountEvaluationId:
          bestDiscount
            ?.discountEvaluationId || null,
        bestDiscountNetBenefit:
          bestDiscount
            ?.netSimulatedBenefit ||
          moneySnapshot(
            0n,
            obligation.amount.currency,
          ),
        blocked: obligation.blocked,
        disputed:
          obligation.disputed,
        recoveryHold:
          obligation.recoveryHold,
        evidence: obligation.evidence,
        limitations: Object.freeze([
          ...obligation.limitations,
          ...due.limitations,
          ...(obligationTerms
            ? obligationTerms.limitations
            : [
                'No supplier terms were available for this obligation.',
              ]),
        ]),
      });
    },
  );

  return deepFreeze({
    paymentCalendarId: stableRecoveryId(
      'PAYCALENDAR',
      {
        scope: normalizedScope,
        asOfDate: normalizedAsOfDate,
        obligationIds:
          normalizedObligations
            .map(
              (obligation) =>
                obligation.obligationId,
            )
            .sort(),
      },
    ),
    scope: normalizedScope,
    asOfDate: normalizedAsOfDate,
    items: Object.freeze(
      items.sort((left, right) => {
        const dueOrder = String(
          left.dueDate || '9999-12-31',
        ).localeCompare(
          String(
            right.dueDate ||
              '9999-12-31',
          ),
        );

        if (dueOrder !== 0) {
          return dueOrder;
        }

        return left.obligationId.localeCompare(
          right.obligationId,
        );
      }),
    ),
    currencySummaries:
      summarizeCalendarByCurrency(items),
    limitations: Object.freeze([
      'Calendar dates are derived only from represented obligations and terms.',
      'Missing supplier terms or due dates reduce coverage.',
      'Discount amounts are simulated decision support, not realized savings.',
    ]),
  });
}

function summarizeCalendarByCurrency(items) {
  const summaries = new Map();

  for (const item of items) {
    if (!summaries.has(item.currency)) {
      summaries.set(item.currency, {
        currency: item.currency,
        totalOpenMinor: 0n,
        overdueMinor: 0n,
        dueWithin7Minor: 0n,
        discountBenefitMinor: 0n,
        itemCount: 0,
        unknownDueDateCount: 0,
      });
    }

    const summary = summaries.get(
      item.currency,
    );
    const open = BigInt(
      item.openAmount.amountMinor,
    );

    summary.totalOpenMinor += open;
    summary.itemCount += 1;

    if (
      item.timingBucket === 'UNKNOWN_DUE_DATE'
    ) {
      summary.unknownDueDateCount += 1;
    }

    if (item.timingBucket === 'OVERDUE') {
      summary.overdueMinor += open;
    }

    if (
      item.timingBucket === 'DUE_0_7_DAYS'
    ) {
      summary.dueWithin7Minor += open;
    }

    summary.discountBenefitMinor += BigInt(
      item.bestDiscountNetBenefit
        .amountMinor,
    );
  }

  return Object.freeze(
    [...summaries.values()]
      .sort((left, right) =>
        left.currency.localeCompare(
          right.currency,
        ),
      )
      .map((summary) =>
        deepFreeze({
          currency: summary.currency,
          totalOpen: moneySnapshot(
            summary.totalOpenMinor,
            summary.currency,
          ),
          overdue: moneySnapshot(
            summary.overdueMinor,
            summary.currency,
          ),
          dueWithin7Days: moneySnapshot(
            summary.dueWithin7Minor,
            summary.currency,
          ),
          simulatedDiscountBenefit:
            moneySnapshot(
              summary.discountBenefitMinor,
              summary.currency,
            ),
          itemCount: summary.itemCount,
          unknownDueDateCount:
            summary.unknownDueDateCount,
        }),
      ),
  );
}

export function buildEarlyPaymentDiscountOpportunities({
  scope,
  obligations = [],
  terms = [],
  asOfDate,
  annualCostOfCapitalBps = 0,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedAsOfDate = normalizeIsoDate(
    asOfDate,
    'ERR_EARLY_PAYMENT_AS_OF_DATE_REQUIRED_OR_INVALID',
  );
  const normalizedObligations =
    safeArray(obligations).map((obligation) =>
      normalizePayableObligation(
        obligation,
        normalizedScope,
      ),
    );
  const normalizedTerms = safeArray(terms)
    .map(normalizePaymentTerms)
    .filter(Boolean);
  const termsBySupplierKey = new Map();
  const termsByObligationId = new Map();

  for (const term of normalizedTerms) {
    if (term.supplierKey) {
      termsBySupplierKey.set(
        term.supplierKey,
        term,
      );
    }

    if (term.obligationId) {
      termsByObligationId.set(
        term.obligationId,
        term,
      );
    }
  }

  const evaluations = [];

  for (const obligation of normalizedObligations) {
    const obligationTerms =
      termsForObligation(
        obligation,
        termsBySupplierKey,
        termsByObligationId,
      );

    if (!obligationTerms) {
      evaluations.push(
        evaluateEarlyPaymentDiscount({
          scope: normalizedScope,
          obligation,
          terms: null,
          asOfDate: normalizedAsOfDate,
          annualCostOfCapitalBps,
        }),
      );
      continue;
    }

    if (
      obligationTerms.discountTiers.length === 0
    ) {
      evaluations.push(
        evaluateEarlyPaymentDiscount({
          scope: normalizedScope,
          obligation,
          terms: obligationTerms,
          asOfDate: normalizedAsOfDate,
          annualCostOfCapitalBps,
        }),
      );
      continue;
    }

    for (const tier of obligationTerms.discountTiers) {
      const discountDate =
        discountDateForTier(
          tier,
          obligation,
        );
      evaluations.push(
        evaluateEarlyPaymentDiscount({
          scope: normalizedScope,
          obligation,
          terms: {
            ...obligationTerms,
            discountTiers: [tier],
          },
          asOfDate: normalizedAsOfDate,
          plannedPaymentDate:
            discountDate ||
            normalizedAsOfDate,
          annualCostOfCapitalBps,
        }),
      );
    }
  }

  const bestByObligation = new Map();

  for (const evaluation of evaluations) {
    const existing = bestByObligation.get(
      evaluation.obligationId,
    );
    const currentNet = BigInt(
      evaluation.netSimulatedBenefit
        .amountMinor,
    );
    const existingNet = existing
      ? BigInt(
          existing.netSimulatedBenefit
            .amountMinor,
        )
      : -1n;

    if (
      !existing ||
      currentNet > existingNet ||
      (currentNet === existingNet &&
        evaluation.targetPaymentDate <
          existing.targetPaymentDate)
    ) {
      bestByObligation.set(
        evaluation.obligationId,
        evaluation,
      );
    }
  }

  const opportunities = [
    ...bestByObligation.values(),
  ].map((evaluation) =>
    deepFreeze({
      discountOpportunityId:
        stableRecoveryId(
          'DISCOUNTOPP',
          {
            scope: normalizedScope,
            discountEvaluationId:
              evaluation.discountEvaluationId,
          },
        ),
      scope: normalizedScope,
      obligationId:
        evaluation.obligationId,
      supplierKey:
        evaluation.supplierKey,
      currency: evaluation.currency,
      valueState:
        RECONCILIATION_VALUE_STATE
          .SIMULATED_BENEFIT,
      eligibility:
        evaluation.eligibility,
      targetPaymentDate:
        evaluation.targetPaymentDate,
      dueDate: evaluation.dueDate,
      grossDiscount:
        evaluation.grossDiscount,
      opportunityCost:
        evaluation.opportunityCost,
      netSimulatedBenefit:
        evaluation.netSimulatedBenefit,
      sourceEvaluationId:
        evaluation.discountEvaluationId,
      evidence: evaluation.evidence,
      limitations:
        evaluation.limitations,
      includedInExecutableValue: false,
      warning:
        'This is a payment-timing simulation and not realized savings.',
    }),
  );

  return deepFreeze({
    discountAnalysisId: stableRecoveryId(
      'DISCOUNTANALYSIS',
      {
        scope: normalizedScope,
        asOfDate: normalizedAsOfDate,
        opportunityIds: opportunities
          .map(
            (opportunity) =>
              opportunity.discountOpportunityId,
          )
          .sort(),
      },
    ),
    scope: normalizedScope,
    asOfDate: normalizedAsOfDate,
    annualCostOfCapitalBps,
    opportunities: Object.freeze(
      opportunities.sort((left, right) => {
        const leftNet = BigInt(
          left.netSimulatedBenefit
            .amountMinor,
        );
        const rightNet = BigInt(
          right.netSimulatedBenefit
            .amountMinor,
        );

        if (leftNet > rightNet) return -1;
        if (leftNet < rightNet) return 1;

        return left.discountOpportunityId.localeCompare(
          right.discountOpportunityId,
        );
      }),
    ),
    currencySummaries:
      summarizeDiscountsByCurrency(
        opportunities,
      ),
    limitations: Object.freeze([
      'All discount value is simulated unless a later payment event and supplier terms evidence prove execution.',
      'No cash availability, payment authority or bank execution is implied by this analysis.',
      'Unverified terms, disputed obligations and blocked obligations are disclosed rather than optimized away.',
    ]),
  });
}

function summarizeDiscountsByCurrency(
  opportunities,
) {
  const summaries = new Map();

  for (const opportunity of opportunities) {
    if (!summaries.has(opportunity.currency)) {
      summaries.set(opportunity.currency, {
        currency: opportunity.currency,
        grossMinor: 0n,
        costMinor: 0n,
        netMinor: 0n,
        eligibleCount: 0,
        ineligibleCount: 0,
      });
    }

    const summary = summaries.get(
      opportunity.currency,
    );

    if (
      opportunity.eligibility ===
      DISCOUNT_ELIGIBILITY.ELIGIBLE
    ) {
      summary.eligibleCount += 1;
      summary.grossMinor += BigInt(
        opportunity.grossDiscount
          .amountMinor,
      );
      summary.costMinor += BigInt(
        opportunity.opportunityCost
          .amountMinor,
      );
      summary.netMinor += BigInt(
        opportunity.netSimulatedBenefit
          .amountMinor,
      );
    } else {
      summary.ineligibleCount += 1;
    }
  }

  return Object.freeze(
    [...summaries.values()]
      .sort((left, right) =>
        left.currency.localeCompare(
          right.currency,
        ),
      )
      .map((summary) =>
        deepFreeze({
          currency: summary.currency,
          grossDiscount: moneySnapshot(
            summary.grossMinor,
            summary.currency,
          ),
          opportunityCost:
            moneySnapshot(
              summary.costMinor,
              summary.currency,
            ),
          netSimulatedBenefit:
            moneySnapshot(
              summary.netMinor,
              summary.currency,
            ),
          eligibleCount:
            summary.eligibleCount,
          ineligibleCount:
            summary.ineligibleCount,
        }),
      ),
  );
}

export function choosePaymentTimingOption({
  scope,
  obligation,
  terms = null,
  asOfDate,
  plannedPaymentDate = null,
  annualCostOfCapitalBps = 0,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedObligation =
    normalizePayableObligation(
      obligation,
      normalizedScope,
    );
  const normalizedTerms =
    normalizePaymentTerms(terms);
  const discount =
    evaluateEarlyPaymentDiscount({
      scope: normalizedScope,
      obligation: normalizedObligation,
      terms: normalizedTerms,
      asOfDate,
      plannedPaymentDate,
      annualCostOfCapitalBps,
    });
  const due = calculateDueDate({
    obligation: normalizedObligation,
    terms: normalizedTerms,
  });

  let option =
    PAYMENT_TIMING_OPTION.PAY_ON_DUE_DATE;
  let reason =
    'No positive eligible discount was found. Pay on due date if the obligation is valid and approved.';

  if (
    normalizedObligation.disputed ||
    normalizedObligation.blocked ||
    normalizedObligation.recoveryHold
  ) {
    option =
      PAYMENT_TIMING_OPTION
        .REQUEST_CLARIFICATION;
    reason =
      'The obligation is disputed, blocked or under recovery hold.';
  } else if (
    discount.eligibility ===
      DISCOUNT_ELIGIBILITY.ELIGIBLE &&
    BigInt(
      discount.netSimulatedBenefit
        .amountMinor,
    ) > 0n
  ) {
    option =
      PAYMENT_TIMING_OPTION
        .CAPTURE_EARLY_DISCOUNT;
    reason =
      'An eligible discount has positive simulated net benefit under represented terms.';
  } else if (plannedPaymentDate) {
    option =
      PAYMENT_TIMING_OPTION
        .PAY_ON_PLANNED_DATE;
    reason =
      'A planned payment date was provided and no better eligible discount option was identified.';
  } else if (!due.dueDate) {
    option =
      PAYMENT_TIMING_OPTION
        .REQUEST_CLARIFICATION;
    reason =
      'Due date cannot be established from available terms and obligation dates.';
  }

  return deepFreeze({
    paymentTimingDecisionId:
      stableRecoveryId(
        'PAYTIMING',
        {
          scope: normalizedScope,
          obligationId:
            normalizedObligation
              .obligationId,
          asOfDate,
          plannedPaymentDate,
          discountEvaluationId:
            discount.discountEvaluationId,
        },
      ),
    scope: normalizedScope,
    obligationId:
      normalizedObligation.obligationId,
    supplierKey:
      normalizedObligation.supplierKey,
    currency:
      normalizedObligation.amount.currency,
    option,
    reason,
    dueDate: due.dueDate,
    recommendedPaymentDate:
      option ===
      PAYMENT_TIMING_OPTION
        .CAPTURE_EARLY_DISCOUNT
        ? discount.targetPaymentDate
        : option ===
            PAYMENT_TIMING_OPTION
              .PAY_ON_PLANNED_DATE
          ? plannedPaymentDate
          : due.dueDate,
    discountEvaluation: discount,
    valueState:
      RECONCILIATION_VALUE_STATE
        .SIMULATED_BENEFIT,
    limitations: Object.freeze([
      'This is decision support only and does not execute or approve payment.',
      'Payment authorization, supplier terms confirmation and liquidity constraints must be applied before action.',
    ]),
  });
}
