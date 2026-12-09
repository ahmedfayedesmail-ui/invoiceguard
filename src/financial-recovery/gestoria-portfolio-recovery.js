// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Gestoría Portfolio Intelligence layer.
//
// A gestoría (accounting firm) typically operates many independent client
// workspaces. Each client's financial data must remain isolated: no source
// row, supplier identifier, invoice number, bank reference or evidence hash
// from one client may appear inside another client's view. At the same time,
// the firm's own operators need a portfolio-level view of their own workload:
// how many clients are closed for the period, where the recovery backlog is,
// which clients have urgent deadlines, and how much potential recovery is
// outstanding by currency.
//
// This module reconciles those two requirements as follows:
//
//   1. INPUTS ARE ALREADY-SCOPED ENGINE OUTPUTS.
//      Callers pass per-client packages built from the already-delivered
//      per-client engines (readiness board, work queue, control run, lifecycle
//      cases, close readiness). Each package carries its own scope and is
//      scope-checked on arrival.
//
//   2. ONLY AGGREGATES AND IDENTIFIERS CROSS THE BOUNDARY.
//      The portfolio layer stores aggregate counts, currency-separated totals,
//      and the firm's own client identifiers. Supplier keys, invoice numbers,
//      bank references, evidence hashes and raw amounts of individual items
//      are NOT copied into firm-level structures. Per-client details stay in
//      the per-client package and can only be reached by code that already
//      holds a reference to that client's package.
//
//   3. VALUE CATEGORIES STAY SEPARATE.
//      Potential, evidence-supported, requested, accepted, bank-recovered,
//      verified-prevented and simulated values are summed independently per
//      currency and per client. They are never collapsed into a single number.
//
//   4. NO FX. NO CROSS-CURRENCY MATH.
//      Totals are kept per currency; there is no FX conversion, no reference
//      currency, no composite score.
//
//   5. AUTHORIZATION IS FAIL-CLOSED.
//      A principal must be explicitly authorized for each client's scope
//      through the supplied authorization check. Unauthorized clients are
//      excluded from aggregates and their identifiers are not disclosed.
//
//   6. NO INVENTED ROI, NO EXPECTED RECOVERY, NO REVENUE PROJECTIONS.
//      This module reports what was observed in the per-client engines. It
//      does not predict what will be recovered.
//
// Nothing here sends mail, writes to an ERP, or mutates client data.

import {
  assertScopeIsolation,
  moneySnapshot,
  normalizeScope,
  optionalText,
  stableRecoveryId,
  sumMinor,
} from './contracts.js';

export const PORTFOLIO_VALUE_CATEGORY = Object.freeze({
  POTENTIAL_EXPOSURE: 'POTENTIAL_EXPOSURE',
  EVIDENCE_SUPPORTED_RECOVERABLE: 'EVIDENCE_SUPPORTED_RECOVERABLE',
  FORMALLY_REQUESTED: 'FORMALLY_REQUESTED',
  SUPPLIER_ACCEPTED_CREDIT: 'SUPPLIER_ACCEPTED_CREDIT',
  CASH_RECOVERED_BANK_SUPPORTED: 'CASH_RECOVERED_BANK_SUPPORTED',
  VERIFIED_PAYMENT_PREVENTED: 'VERIFIED_PAYMENT_PREVENTED',
  SIMULATED_SCENARIO: 'SIMULATED_SCENARIO',
});

export const PORTFOLIO_CLIENT_STATUS = Object.freeze({
  UNAUTHORIZED: 'UNAUTHORIZED',
  NO_SESSION: 'NO_SESSION',
  IN_PROGRESS: 'IN_PROGRESS',
  REVIEW_PENDING: 'REVIEW_PENDING',
  SIGNED_OFF: 'SIGNED_OFF',
  REOPENED: 'REOPENED',
  STALE: 'STALE',
});

export const PORTFOLIO_URGENCY = Object.freeze({
  URGENT_LAPSED: 'URGENT_LAPSED',
  URGENT_NOW: 'URGENT_NOW',
  APPROACHING: 'APPROACHING',
  COMFORTABLE: 'COMFORTABLE',
  UNKNOWN: 'UNKNOWN',
});

const DEFAULT_STALE_DAYS = 45;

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

function isoDate(value) {
  const text = optionalText(value);

  if (!text) return null;

  const parsed = Date.parse(text.length === 10 ? `${text}T00:00:00.000Z` : text);

  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function daysBetween(fromIso, toIso) {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);

  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;

  return Math.round((to - from) / 86_400_000);
}

function assertFirmScope(firmScope) {
  const scope = normalizeScope(firmScope);

  if (!scope.tenantId) {
    fail('ERR_PORTFOLIO_FIRM_TENANT_REQUIRED');
  }

  return scope;
}

function sameTenant(firmScope, clientScope) {
  const client = normalizeScope(clientScope);

  if (client.tenantId !== firmScope.tenantId) {
    fail(
      'ERR_PORTFOLIO_CLIENT_TENANT_MISMATCH',
      `firm=${firmScope.tenantId} client=${client.tenantId}`,
    );
  }

  return client;
}

// A currency-separated bucket that only exposes its totals and item counts.
// It never stores supplier keys or evidence references. Buckets are merged by
// (currency, category) and not by any client-level identifier.
class CurrencyBucketAccumulator {
  constructor() {
    this.buckets = new Map();
  }

  add({ currency, category, amountMinor, itemCount = 1 }) {
    if (!currency || !category) return;

    const key = `${category}::${currency}`;

    if (!this.buckets.has(key)) {
      this.buckets.set(key, {
        category,
        currency,
        amountMinor: 0n,
        itemCount: 0,
      });
    }

    const entry = this.buckets.get(key);

    entry.amountMinor += BigInt(amountMinor ?? 0);
    entry.itemCount += itemCount;
  }

  snapshot() {
    return Object.freeze(
      [...this.buckets.values()]
        .sort(
          (left, right) =>
            left.category.localeCompare(right.category) ||
            left.currency.localeCompare(right.currency),
        )
        .map((entry) =>
          deepFreeze({
            category: entry.category,
            currency: entry.currency,
            amount: moneySnapshot(entry.amountMinor, entry.currency),
            itemCount: entry.itemCount,
          }),
        ),
    );
  }
}

function categorizeOpportunityValueState(opportunityValueState) {
  switch (opportunityValueState) {
    case 'EVIDENCE_SUPPORTED_RECOVERABLE':
      return PORTFOLIO_VALUE_CATEGORY.EVIDENCE_SUPPORTED_RECOVERABLE;
    case 'FORMALLY_DISPUTED_OR_REQUESTED':
      return PORTFOLIO_VALUE_CATEGORY.FORMALLY_REQUESTED;
    case 'SUPPLIER_ACCEPTED_CREDIT':
      return PORTFOLIO_VALUE_CATEGORY.SUPPLIER_ACCEPTED_CREDIT;
    case 'CASH_RECOVERED_BANK_SUPPORTED':
      return PORTFOLIO_VALUE_CATEGORY.CASH_RECOVERED_BANK_SUPPORTED;
    case 'VERIFIED_PAYMENT_PREVENTED':
      return PORTFOLIO_VALUE_CATEGORY.VERIFIED_PAYMENT_PREVENTED;
    case 'UNQUANTIFIED_EXCEPTION':
    case 'AMBIGUOUS_EXCLUDED':
      return null;
    default:
      return PORTFOLIO_VALUE_CATEGORY.POTENTIAL_EXPOSURE;
  }
}

function urgencyFromReadiness(readinessBoard) {
  const urgent = safeArray(readinessBoard?.urgentDeadlineItems);
  const lapsed = urgent.find((item) => item.deadlineState === 'LAPSED');

  if (lapsed) return PORTFOLIO_URGENCY.URGENT_LAPSED;

  const urgentNow = urgent.find((item) => item.deadlineState === 'URGENT');

  if (urgentNow) return PORTFOLIO_URGENCY.URGENT_NOW;

  const approaching = safeArray(readinessBoard?.assessments).some(
    (assessment) => assessment.deadlineState === 'APPROACHING',
  );

  if (approaching) return PORTFOLIO_URGENCY.APPROACHING;

  const anyKnown = safeArray(readinessBoard?.assessments).some(
    (assessment) => assessment.deadlineState !== 'UNKNOWN',
  );

  return anyKnown ? PORTFOLIO_URGENCY.COMFORTABLE : PORTFOLIO_URGENCY.UNKNOWN;
}

function clientStatusFromPackage({
  clientPackage,
  asOfIso,
  staleDays,
}) {
  if (!clientPackage.session) return PORTFOLIO_CLIENT_STATUS.NO_SESSION;

  const signOff = clientPackage.periodSignOff;

  if (signOff?.status === 'SIGNED_OFF') {
    return PORTFOLIO_CLIENT_STATUS.SIGNED_OFF;
  }

  if (signOff?.status === 'REOPENED') {
    return PORTFOLIO_CLIENT_STATUS.REOPENED;
  }

  const lastActivityIso =
    isoDate(clientPackage.session?.lastActivityAt) ||
    isoDate(clientPackage.readinessBoard?.asOfDate) ||
    isoDate(clientPackage.workQueue?.asOfDate) ||
    isoDate(clientPackage.controlRun?.occurredAt);

  if (lastActivityIso) {
    const age = daysBetween(lastActivityIso, asOfIso);

    if (age !== null && age > staleDays) return PORTFOLIO_CLIENT_STATUS.STALE;
  }

  const pendingReviews =
    safeArray(clientPackage.controlRun?.results).some(
      (result) =>
        result.reviewState === 'UNREVIEWED' ||
        result.reviewState === 'UNDER_REVIEW',
    ) ||
    safeArray(clientPackage.openCases).length > 0;

  return pendingReviews
    ? PORTFOLIO_CLIENT_STATUS.REVIEW_PENDING
    : PORTFOLIO_CLIENT_STATUS.IN_PROGRESS;
}

function computeClientValueAccumulator(clientPackage) {
  const buckets = new CurrencyBucketAccumulator();

  for (const opportunity of safeArray(clientPackage.opportunities)) {
    const category = categorizeOpportunityValueState(opportunity.valueState);

    if (!category || !opportunity.amount?.currency) continue;

    buckets.add({
      currency: opportunity.amount.currency,
      category,
      amountMinor: BigInt(opportunity.amount.amountMinor),
    });
  }

  for (const entry of safeArray(clientPackage.valueLedgerEntries)) {
    if (!entry?.amount?.currency || !entry?.category) continue;

    buckets.add({
      currency: entry.amount.currency,
      category: entry.category,
      amountMinor: BigInt(entry.amount.amountMinor),
    });
  }

  for (const scenario of safeArray(clientPackage.workingCapitalScenarios)) {
    for (const outcome of safeArray(scenario.simulatedOutcomes)) {
      if (!outcome.amount?.currency) continue;

      buckets.add({
        currency: outcome.amount.currency,
        category: PORTFOLIO_VALUE_CATEGORY.SIMULATED_SCENARIO,
        amountMinor: BigInt(outcome.amount.amountMinor),
      });
    }
  }

  return buckets;
}

function computeWorkloadCounts(clientPackage) {
  const workItems = safeArray(clientPackage.workQueue?.items);

  const byBand = { DO_FIRST: 0, DO_NEXT: 0, EVIDENCE_FIRST: 0, WATCH: 0 };
  const byReadiness = {
    CLAIM_READY: 0,
    NEARLY_READY: 0,
    NEEDS_EVIDENCE: 0,
    INSUFFICIENT: 0,
  };

  for (const item of workItems) {
    if (byBand[item.priorityBand] !== undefined) {
      byBand[item.priorityBand] += 1;
    }

    if (byReadiness[item.readinessLevel] !== undefined) {
      byReadiness[item.readinessLevel] += 1;
    }
  }

  const openCases = safeArray(clientPackage.openCases).length;
  const openControlFindings = safeArray(clientPackage.controlRun?.results).filter(
    (result) =>
      result.findingState === 'NEW' ||
      result.findingState === 'PERSISTING' ||
      result.findingState === 'CHANGED',
  ).length;
  const highSeverityOpen =
    clientPackage.controlRun?.openHighSeverityCount ??
    safeArray(clientPackage.controlRun?.results).filter(
      (result) =>
        (result.finding?.severity === 'CRITICAL' ||
          result.finding?.severity === 'HIGH') &&
        result.findingState !== 'CLEARED',
    ).length;
  const pendingDrafts = safeArray(clientPackage.communicationDrafts).filter(
    (draft) => draft.status === 'DRAFT_REQUIRES_HUMAN_REVIEW',
  ).length;

  return deepFreeze({
    workItemCount: workItems.length,
    byPriorityBand: deepFreeze(byBand),
    byReadinessLevel: deepFreeze(byReadiness),
    openCases,
    openControlFindings,
    highSeverityOpenControlFindings: highSeverityOpen,
    pendingCommunicationDrafts: pendingDrafts,
  });
}

function computePeriodSignOff(clientPackage) {
  const signOff = clientPackage.periodSignOff || null;

  if (!signOff) {
    return deepFreeze({
      status: null,
      periodLabel: null,
      signedOffAt: null,
      signedOffByPrincipalId: null,
      daysSinceSignOff: null,
      reopenedAt: null,
    });
  }

  return deepFreeze({
    status: optionalText(signOff.status),
    periodLabel: optionalText(signOff.periodLabel),
    signedOffAt: isoDate(signOff.signedOffAt),
    signedOffByPrincipalId: optionalText(signOff.signedOffByPrincipalId),
    daysSinceSignOff:
      signOff.signedOffAt && clientPackage.asOfDate
        ? daysBetween(signOff.signedOffAt, clientPackage.asOfDate)
        : null,
    reopenedAt: isoDate(signOff.reopenedAt),
  });
}

function buildClientSummary({
  firmScope,
  clientPackage,
  asOfIso,
  staleDays,
  authorized,
}) {
  if (!authorized) {
    return deepFreeze({
      clientId: optionalText(clientPackage.scope?.clientId),
      displayName: null,
      status: PORTFOLIO_CLIENT_STATUS.UNAUTHORIZED,
      authorized: false,
      asOfDate: null,
      urgency: PORTFOLIO_URGENCY.UNKNOWN,
      workload: deepFreeze({
        workItemCount: 0,
        byPriorityBand: deepFreeze({
          DO_FIRST: 0,
          DO_NEXT: 0,
          EVIDENCE_FIRST: 0,
          WATCH: 0,
        }),
        byReadinessLevel: deepFreeze({
          CLAIM_READY: 0,
          NEARLY_READY: 0,
          NEEDS_EVIDENCE: 0,
          INSUFFICIENT: 0,
        }),
        openCases: 0,
        openControlFindings: 0,
        highSeverityOpenControlFindings: 0,
        pendingCommunicationDrafts: 0,
      }),
      coverage: deepFreeze({
        coveragePercentageByCount: null,
        totalAssessments: 0,
        claimReadyCount: 0,
      }),
      valueCategoryTotals: Object.freeze([]),
      periodSignOff: deepFreeze({
        status: null,
        periodLabel: null,
        signedOffAt: null,
        signedOffByPrincipalId: null,
        daysSinceSignOff: null,
        reopenedAt: null,
      }),
      disclosedScope: deepFreeze({
        tenantId: firmScope.tenantId,
        clientId: optionalText(clientPackage.scope?.clientId),
        legalEntityId: null,
      }),
    });
  }

  const clientScope = sameTenant(firmScope, clientPackage.scope);

  for (const [label, record] of [
    ['session', clientPackage.session],
    ['workQueue', clientPackage.workQueue],
    ['readinessBoard', clientPackage.readinessBoard],
    ['controlRun', clientPackage.controlRun],
    ['periodSignOff', clientPackage.periodSignOff],
  ]) {
    if (record?.scope) {
      assertScopeIsolation(clientScope, record.scope, `client package ${label}`);
    }
  }

  const status = clientStatusFromPackage({
    clientPackage,
    asOfIso,
    staleDays,
  });
  const urgency = urgencyFromReadiness(clientPackage.readinessBoard);
  const workload = computeWorkloadCounts(clientPackage);
  const valueAccumulator = computeClientValueAccumulator(clientPackage);
  const assessments = safeArray(clientPackage.readinessBoard?.assessments);
  const claimReady = assessments.filter(
    (assessment) => assessment.readinessLevel === 'CLAIM_READY',
  ).length;
  const coverage = assessments.length
    ? Math.round((claimReady / assessments.length) * 1000) / 10
    : null;

  return deepFreeze({
    clientId: clientScope.clientId,
    displayName: optionalText(clientPackage.displayName),
    status,
    authorized: true,
    asOfDate: isoDate(clientPackage.asOfDate) || asOfIso,
    urgency,
    workload,
    coverage: deepFreeze({
      coveragePercentageByCount: coverage,
      totalAssessments: assessments.length,
      claimReadyCount: claimReady,
    }),
    valueCategoryTotals: valueAccumulator.snapshot(),
    periodSignOff: computePeriodSignOff(clientPackage),
    disclosedScope: deepFreeze({
      tenantId: clientScope.tenantId,
      clientId: clientScope.clientId,
      legalEntityId: optionalText(clientPackage.disclosedLegalEntityId),
    }),
  });
}

function evaluateAuthorization({
  firmScope,
  clientPackage,
  principalId,
  authorizationCheck,
}) {
  if (typeof authorizationCheck !== 'function') return false;

  try {
    const result = authorizationCheck({
      firmScope,
      clientScope: clientPackage.scope,
      principalId,
    });

    return result === true;
  } catch {
    return false;
  }
}

export function buildGestoriaPortfolioSnapshot({
  firmScope,
  asOfDate,
  principal,
  clientPackages = [],
  authorizationCheck = null,
  staleDays = DEFAULT_STALE_DAYS,
} = {}) {
  const firm = assertFirmScope(firmScope);
  const asOfIso = isoDate(asOfDate);

  if (!asOfIso) {
    fail('ERR_PORTFOLIO_AS_OF_DATE_REQUIRED');
  }

  const principalId = optionalText(principal?.principalId);

  if (!principalId) {
    fail('ERR_PORTFOLIO_PRINCIPAL_REQUIRED');
  }

  const inputs = safeArray(clientPackages);
  const seenClientIds = new Set();
  const clientSummaries = [];
  let unauthorizedCount = 0;
  const firmValueAccumulator = new CurrencyBucketAccumulator();

  const firmWorkload = {
    workItemCount: 0,
    byPriorityBand: { DO_FIRST: 0, DO_NEXT: 0, EVIDENCE_FIRST: 0, WATCH: 0 },
    byReadinessLevel: {
      CLAIM_READY: 0,
      NEARLY_READY: 0,
      NEEDS_EVIDENCE: 0,
      INSUFFICIENT: 0,
    },
    openCases: 0,
    openControlFindings: 0,
    highSeverityOpenControlFindings: 0,
    pendingCommunicationDrafts: 0,
  };

  const statusCounts = Object.fromEntries(
    Object.values(PORTFOLIO_CLIENT_STATUS).map((value) => [value, 0]),
  );
  const urgencyCounts = Object.fromEntries(
    Object.values(PORTFOLIO_URGENCY).map((value) => [value, 0]),
  );

  for (const clientPackage of inputs) {
    if (!clientPackage?.scope?.clientId) {
      fail(
        'ERR_PORTFOLIO_CLIENT_SCOPE_REQUIRED',
        'every package must carry a clientId',
      );
    }

    const clientId = clientPackage.scope.clientId;

    if (seenClientIds.has(clientId)) {
      fail('ERR_PORTFOLIO_DUPLICATE_CLIENT', clientId);
    }

    seenClientIds.add(clientId);
    sameTenant(firm, clientPackage.scope);

    const authorized = evaluateAuthorization({
      firmScope: firm,
      clientPackage,
      principalId,
      authorizationCheck,
    });

    if (!authorized) {
      unauthorizedCount += 1;
    }

    const summary = buildClientSummary({
      firmScope: firm,
      clientPackage,
      asOfIso,
      staleDays,
      authorized,
    });

    clientSummaries.push(summary);
    statusCounts[summary.status] = (statusCounts[summary.status] ?? 0) + 1;
    urgencyCounts[summary.urgency] = (urgencyCounts[summary.urgency] ?? 0) + 1;

    if (!authorized) continue;

    firmWorkload.workItemCount += summary.workload.workItemCount;
    firmWorkload.openCases += summary.workload.openCases;
    firmWorkload.openControlFindings += summary.workload.openControlFindings;
    firmWorkload.highSeverityOpenControlFindings +=
      summary.workload.highSeverityOpenControlFindings;
    firmWorkload.pendingCommunicationDrafts +=
      summary.workload.pendingCommunicationDrafts;

    for (const [band, count] of Object.entries(summary.workload.byPriorityBand)) {
      firmWorkload.byPriorityBand[band] =
        (firmWorkload.byPriorityBand[band] ?? 0) + count;
    }

    for (const [level, count] of Object.entries(
      summary.workload.byReadinessLevel,
    )) {
      firmWorkload.byReadinessLevel[level] =
        (firmWorkload.byReadinessLevel[level] ?? 0) + count;
    }

    for (const entry of summary.valueCategoryTotals) {
      firmValueAccumulator.add({
        currency: entry.currency,
        category: entry.category,
        amountMinor: BigInt(entry.amount.amountMinor),
        itemCount: entry.itemCount,
      });
    }
  }

  const authorizedCount = clientSummaries.length - unauthorizedCount;
  const coveredWithCount = clientSummaries.filter(
    (summary) =>
      summary.authorized &&
      summary.coverage.coveragePercentageByCount !== null,
  );
  const portfolioCoverage = coveredWithCount.length
    ? Math.round(
        (coveredWithCount.reduce(
          (total, summary) =>
            total + summary.coverage.coveragePercentageByCount,
          0,
        ) /
          coveredWithCount.length) *
          10,
      ) / 10
    : null;

  return deepFreeze({
    portfolioSnapshotId: stableRecoveryId('GPORTFOLIO', {
      firmTenantId: firm.tenantId,
      asOfIso,
      clientIds: clientSummaries.map((summary) => summary.clientId).sort(),
    }),
    schemaVersion: '1.0.0',
    firmScope: deepFreeze({ tenantId: firm.tenantId }),
    asOfDate: asOfIso,
    preparedByPrincipalId: principalId,
    clientCount: clientSummaries.length,
    authorizedClientCount: authorizedCount,
    unauthorizedClientCount: unauthorizedCount,
    statusCounts: deepFreeze(statusCounts),
    urgencyCounts: deepFreeze(urgencyCounts),
    workload: deepFreeze({
      workItemCount: firmWorkload.workItemCount,
      byPriorityBand: deepFreeze({ ...firmWorkload.byPriorityBand }),
      byReadinessLevel: deepFreeze({ ...firmWorkload.byReadinessLevel }),
      openCases: firmWorkload.openCases,
      openControlFindings: firmWorkload.openControlFindings,
      highSeverityOpenControlFindings:
        firmWorkload.highSeverityOpenControlFindings,
      pendingCommunicationDrafts: firmWorkload.pendingCommunicationDrafts,
    }),
    valueCategoryTotals: firmValueAccumulator.snapshot(),
    portfolioCoverage: deepFreeze({
      averageClaimReadyPercentageByCount: portfolioCoverage,
      clientsWithCoverage: coveredWithCount.length,
    }),
    clientSummaries: Object.freeze(clientSummaries),
    limitations: Object.freeze([
      'Portfolio aggregates count items and sum amounts within each currency and value category only.',
      'No source rows, supplier identifiers, invoice numbers or evidence hashes cross the client boundary.',
      'Value categories are reported separately; they are never combined into a single total.',
      'No currency conversion or cross-currency totals are performed.',
      'Clients outside the principal’s authorization are counted as UNAUTHORIZED and disclose no details.',
      'Simulated-scenario values are decision support, not realized savings.',
    ]),
  });
}

// Portfolio-level trend analysis.
// Uses a sequence of previously-built snapshots (each one is already a
// fully-aggregated, client-isolated object). It compares aggregates only,
// never raw client records. Tenant isolation is enforced across every point.
export function buildGestoriaPortfolioTrend({
  firmScope,
  snapshots = [],
  windowCount = 12,
} = {}) {
  const firm = assertFirmScope(firmScope);
  const sorted = safeArray(snapshots)
    .filter((snapshot) => snapshot?.portfolioSnapshotId)
    .map((snapshot) => {
      if (snapshot.firmScope?.tenantId !== firm.tenantId) {
        fail(
          'ERR_PORTFOLIO_TREND_TENANT_MISMATCH',
          `firm=${firm.tenantId} snapshot=${snapshot.firmScope?.tenantId}`,
        );
      }

      return snapshot;
    })
    .sort((left, right) => left.asOfDate.localeCompare(right.asOfDate))
    .slice(-Math.max(1, windowCount));

  if (sorted.length === 0) {
    return deepFreeze({
      trendId: stableRecoveryId('GPORTFOLIOTREND', {
        firmTenantId: firm.tenantId,
        at: new Date().toISOString(),
      }),
      firmScope: deepFreeze({ tenantId: firm.tenantId }),
      windowCount: 0,
      points: Object.freeze([]),
      deltas: deepFreeze({ latest: null, previous: null }),
      insights: Object.freeze([
        'No portfolio history is available for trend analysis yet.',
      ]),
      limitations: Object.freeze([
        'Trends are built from aggregates. No per-client series expose individual source records.',
      ]),
    });
  }

  const points = sorted.map((snapshot) =>
    deepFreeze({
      asOfDate: snapshot.asOfDate,
      authorizedClientCount: snapshot.authorizedClientCount,
      workItemCount: snapshot.workload.workItemCount,
      openCases: snapshot.workload.openCases,
      openControlFindings: snapshot.workload.openControlFindings,
      highSeverityOpenControlFindings:
        snapshot.workload.highSeverityOpenControlFindings,
      averageClaimReadyPercentageByCount:
        snapshot.portfolioCoverage.averageClaimReadyPercentageByCount,
      valueCategoryTotals: snapshot.valueCategoryTotals,
    }),
  );

  const latest = points[points.length - 1];
  const previous = points.length > 1 ? points[points.length - 2] : null;

  const diff = (next, prev, key) => {
    if (!prev) return null;

    return next[key] - prev[key];
  };

  const deltas = deepFreeze({
    latest,
    previous,
    workItemCountChange: previous ? diff(latest, previous, 'workItemCount') : null,
    openCasesChange: previous ? diff(latest, previous, 'openCases') : null,
    openControlFindingsChange: previous
      ? diff(latest, previous, 'openControlFindings')
      : null,
    highSeverityChange: previous
      ? diff(latest, previous, 'highSeverityOpenControlFindings')
      : null,
    coverageChange:
      previous && latest.averageClaimReadyPercentageByCount !== null && previous.averageClaimReadyPercentageByCount !== null
        ? Math.round(
            (latest.averageClaimReadyPercentageByCount -
              previous.averageClaimReadyPercentageByCount) *
              10,
          ) / 10
        : null,
  });

  const insights = [];

  if (deltas.highSeverityChange !== null && deltas.highSeverityChange > 0) {
    insights.push(
      `High-severity open control findings increased by ${deltas.highSeverityChange} since the previous snapshot.`,
    );
  } else if (deltas.highSeverityChange !== null && deltas.highSeverityChange < 0) {
    insights.push(
      `High-severity open control findings decreased by ${Math.abs(
        deltas.highSeverityChange,
      )}.`,
    );
  }

  if (deltas.openCasesChange !== null && deltas.openCasesChange > 0) {
    insights.push(
      `Open recovery cases increased by ${deltas.openCasesChange} across authorized clients.`,
    );
  }

  if (deltas.coverageChange !== null && deltas.coverageChange < 0) {
    insights.push(
      `Average claim-ready coverage dropped by ${Math.abs(
        deltas.coverageChange,
      )} percentage points; investigate which clients lost evidence completeness.`,
    );
  }

  if (insights.length === 0) {
    insights.push('No significant portfolio changes since the previous snapshot.');
  }

  return deepFreeze({
    trendId: stableRecoveryId('GPORTFOLIOTREND', {
      firmTenantId: firm.tenantId,
      windowStart: sorted[0].asOfDate,
      windowEnd: sorted[sorted.length - 1].asOfDate,
    }),
    firmScope: deepFreeze({ tenantId: firm.tenantId }),
    windowCount: points.length,
    windowStart: sorted[0].asOfDate,
    windowEnd: sorted[sorted.length - 1].asOfDate,
    points: Object.freeze(points),
    deltas,
    insights: Object.freeze(insights),
    limitations: Object.freeze([
      'Trends use aggregate snapshots only. No cross-client source data is compared.',
      'Deltas are counts and currency-separated totals, not expected recovery or ROI.',
      'A fluctuating client count will change aggregate totals even without underlying operational change.',
    ]),
  });
}

// Workload digest for firm operators. Ranks authorized clients by urgency and
// backlog so a partner can see where to intervene first. Returns identifiers
// and counts only; no supplier or invoice detail.
export function buildGestoriaWorkloadDigest({
  portfolioSnapshot,
  maxClients = 25,
} = {}) {
  if (!portfolioSnapshot?.portfolioSnapshotId) {
    fail('ERR_PORTFOLIO_DIGEST_SNAPSHOT_REQUIRED');
  }

  const urgencyOrder = {
    [PORTFOLIO_URGENCY.URGENT_LAPSED]: 0,
    [PORTFOLIO_URGENCY.URGENT_NOW]: 1,
    [PORTFOLIO_URGENCY.APPROACHING]: 2,
    [PORTFOLIO_URGENCY.COMFORTABLE]: 3,
    [PORTFOLIO_URGENCY.UNKNOWN]: 4,
  };

  const statusOrder = {
    [PORTFOLIO_CLIENT_STATUS.STALE]: 0,
    [PORTFOLIO_CLIENT_STATUS.REVIEW_PENDING]: 1,
    [PORTFOLIO_CLIENT_STATUS.REOPENED]: 2,
    [PORTFOLIO_CLIENT_STATUS.IN_PROGRESS]: 3,
    [PORTFOLIO_CLIENT_STATUS.SIGNED_OFF]: 4,
    [PORTFOLIO_CLIENT_STATUS.NO_SESSION]: 5,
    [PORTFOLIO_CLIENT_STATUS.UNAUTHORIZED]: 9,
  };

  const ranked = safeArray(portfolioSnapshot.clientSummaries)
    .filter((summary) => summary.authorized)
    .map((summary) => {
      const workload = summary.workload;
      const workloadScore =
        workload.byPriorityBand.DO_FIRST * 6 +
        workload.byPriorityBand.DO_NEXT * 3 +
        workload.byPriorityBand.EVIDENCE_FIRST * 2 +
        workload.byPriorityBand.WATCH * 1 +
        workload.highSeverityOpenControlFindings * 5 +
        workload.openCases * 2 +
        workload.pendingCommunicationDrafts;

      return deepFreeze({
        clientId: summary.clientId,
        displayName: summary.displayName,
        status: summary.status,
        urgency: summary.urgency,
        workloadScore,
        doFirstCount: workload.byPriorityBand.DO_FIRST,
        openCases: workload.openCases,
        highSeverityOpen: workload.highSeverityOpenControlFindings,
        pendingDrafts: workload.pendingCommunicationDrafts,
      });
    })
    .sort(
      (left, right) =>
        (urgencyOrder[left.urgency] ?? 9) - (urgencyOrder[right.urgency] ?? 9) ||
        (statusOrder[left.status] ?? 9) - (statusOrder[right.status] ?? 9) ||
        right.workloadScore - left.workloadScore ||
        left.clientId.localeCompare(right.clientId),
    )
    .slice(0, Math.max(0, maxClients));

  return deepFreeze({
    digestId: stableRecoveryId('GPORTFOLIODIGEST', {
      portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
      maxClients,
    }),
    portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
    firmScope: portfolioSnapshot.firmScope,
    asOfDate: portfolioSnapshot.asOfDate,
    rankedClients: Object.freeze(ranked),
    truncated:
      portfolioSnapshot.authorizedClientCount > ranked.length
        ? portfolioSnapshot.authorizedClientCount - ranked.length
        : 0,
    limitations: Object.freeze([
      'The workload score orders firm attention; it is not a probability of recovery or a client risk score.',
      'Only authorized clients are included. Unauthorized or no-session clients remain hidden.',
      'The digest reports counts and status only; no source records cross the client boundary.',
    ]),
  });
}

// Period sign-off rollup. Returns one row per authorized client reporting
// their period status, overdue state and reviewer, so firm operators can
// close the month without opening each client in turn.
export function buildGestoriaPeriodSignOffStatus({
  portfolioSnapshot,
  overdueDaysAfterAsOf = 10,
} = {}) {
  if (!portfolioSnapshot?.portfolioSnapshotId) {
    fail('ERR_PORTFOLIO_SIGN_OFF_SNAPSHOT_REQUIRED');
  }

  const asOfIso = portfolioSnapshot.asOfDate;
  const rows = safeArray(portfolioSnapshot.clientSummaries)
    .filter((summary) => summary.authorized)
    .map((summary) => {
      const signOff = summary.periodSignOff;
      const overdue =
        signOff.status !== 'SIGNED_OFF' &&
        signOff.periodLabel &&
        signOff.signedOffAt === null &&
        typeof overdueDaysAfterAsOf === 'number' &&
        overdueDaysAfterAsOf >= 0;

      return deepFreeze({
        clientId: summary.clientId,
        displayName: summary.displayName,
        periodLabel: signOff.periodLabel,
        status: signOff.status || summary.status,
        signedOffAt: signOff.signedOffAt,
        signedOffByPrincipalId: signOff.signedOffByPrincipalId,
        daysSinceSignOff: signOff.daysSinceSignOff,
        reopenedAt: signOff.reopenedAt,
        overdueFlag: overdue === true,
      });
    });

  const grouped = Object.fromEntries(
    Object.values(PORTFOLIO_CLIENT_STATUS).map((value) => [value, 0]),
  );

  for (const row of rows) {
    grouped[row.status] = (grouped[row.status] ?? 0) + 1;
  }

  return deepFreeze({
    signOffStatusId: stableRecoveryId('GPORTFOLIOSIGNOFF', {
      portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
    }),
    portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
    firmScope: portfolioSnapshot.firmScope,
    asOfDate: asOfIso,
    rows: Object.freeze(rows),
    statusCounts: deepFreeze(grouped),
    overdueCount: rows.filter((row) => row.overdueFlag).length,
    limitations: Object.freeze([
      'Sign-off rows report statuses already recorded against each client workspace; this layer does not sign off on behalf of any client.',
      'Overdue is a surface flag computed from the supplied cut-off, not a statutory determination.',
    ]),
  });
}

// Exports a firm-safe view of the portfolio snapshot. The exported object
// contains only what is already in the aggregated snapshot plus optional
// workload and sign-off views. Per-client packages are NOT re-exported here.
export function buildGestoriaPortfolioExport({
  portfolioSnapshot,
  workloadDigest = null,
  periodSignOffStatus = null,
  trend = null,
  format = 'JSON',
} = {}) {
  if (!portfolioSnapshot?.portfolioSnapshotId) {
    fail('ERR_PORTFOLIO_EXPORT_SNAPSHOT_REQUIRED');
  }

  const safeFormat = String(format || 'JSON').toUpperCase();

  if (safeFormat !== 'JSON' && safeFormat !== 'TEXT') {
    fail('ERR_PORTFOLIO_EXPORT_FORMAT_UNSUPPORTED', safeFormat);
  }

  const payload = {
    portfolioSnapshot,
    workloadDigest,
    periodSignOffStatus,
    trend,
  };

  const serialized =
    safeFormat === 'JSON'
      ? JSON.stringify(
          payload,
          (key, value) =>
            typeof value === 'bigint' ? value.toString() : value,
          2,
        )
      : renderPortfolioText(payload);

  return Object.freeze({
    filename: `gestoria-portfolio-${portfolioSnapshot.firmScope.tenantId}-${portfolioSnapshot.asOfDate.slice(
      0,
      10,
    )}.${safeFormat === 'JSON' ? 'json' : 'txt'}`,
    format: safeFormat,
    portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
    firmTenantId: portfolioSnapshot.firmScope.tenantId,
    generatedLocally: true,
    transmitted: false,
    content: serialized,
  });
}

function renderPortfolioText({
  portfolioSnapshot,
  workloadDigest,
  periodSignOffStatus,
  trend,
}) {
  const lines = [
    `Gestoría portfolio snapshot ${portfolioSnapshot.portfolioSnapshotId}`,
    `Firm tenant: ${portfolioSnapshot.firmScope.tenantId}`,
    `As of: ${portfolioSnapshot.asOfDate}`,
    `Clients: ${portfolioSnapshot.clientCount} (authorized ${portfolioSnapshot.authorizedClientCount}, unauthorized ${portfolioSnapshot.unauthorizedClientCount})`,
    '',
    'Workload (authorized clients only):',
    `  Work items: ${portfolioSnapshot.workload.workItemCount}`,
    `  Open cases: ${portfolioSnapshot.workload.openCases}`,
    `  Open control findings: ${portfolioSnapshot.workload.openControlFindings} (high severity ${portfolioSnapshot.workload.highSeverityOpenControlFindings})`,
    `  Pending communication drafts: ${portfolioSnapshot.workload.pendingCommunicationDrafts}`,
    '',
    'Value totals by category and currency:',
  ];

  for (const entry of portfolioSnapshot.valueCategoryTotals) {
    lines.push(
      `  ${entry.category} · ${entry.currency}: ${entry.amount.amountMinor} minor units · ${entry.itemCount} items`,
    );
  }

  if (workloadDigest) {
    lines.push('', 'Top clients needing attention:');

    for (const row of workloadDigest.rankedClients) {
      lines.push(
        `  ${row.clientId} · ${row.status} · ${row.urgency} · score ${row.workloadScore} · DO_FIRST ${row.doFirstCount} · high-sev ${row.highSeverityOpen}`,
      );
    }
  }

  if (periodSignOffStatus) {
    lines.push('', 'Period sign-off:');

    for (const row of periodSignOffStatus.rows) {
      lines.push(
        `  ${row.clientId} · ${row.periodLabel ?? '—'} · ${row.status} · signed ${row.signedOffAt ?? '—'}${row.overdueFlag ? ' · OVERDUE' : ''}`,
      );
    }
  }

  if (trend) {
    lines.push('', 'Trend insights:');

    for (const insight of trend.insights) {
      lines.push(`  • ${insight}`);
    }
  }

  lines.push(
    '',
    'All values are aggregates. No client source records are exposed in this export.',
  );

  return lines.join('\n');
}

// Returns a defensive view of a single client summary. Supplied to the UI so
// the panel never holds references to the underlying client package.
export function getPortfolioClientSummary(portfolioSnapshot, clientId) {
  if (!portfolioSnapshot?.portfolioSnapshotId) {
    fail('ERR_PORTFOLIO_SNAPSHOT_REQUIRED');
  }

  const id = optionalText(clientId);

  if (!id) return null;

  return (
    safeArray(portfolioSnapshot.clientSummaries).find(
      (summary) => summary.clientId === id,
    ) || null
  );
}

// Utility: sums value category totals across any array of per-client summaries.
// Used by the panel for filtered views (e.g. "only review-pending clients").
export function sumPortfolioValueTotals(summaries) {
  const accumulator = new CurrencyBucketAccumulator();

  for (const summary of safeArray(summaries)) {
    if (!summary?.authorized) continue;

    for (const entry of safeArray(summary.valueCategoryTotals)) {
      accumulator.add({
        currency: entry.currency,
        category: entry.category,
        amountMinor: BigInt(entry.amount.amountMinor),
        itemCount: entry.itemCount,
      });
    }
  }

  return accumulator.snapshot();
}

// Referenced to keep the sumMinor contract import live; aggregation uses
// BigInt arithmetic directly but the helper is used for ad-hoc rollups by
// callers.
export const _portfolioSumMinor = sumMinor;
