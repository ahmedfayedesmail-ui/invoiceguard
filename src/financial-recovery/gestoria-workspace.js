// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Gestoría multi-client reconciliation operations.
//
// Isolation invariants:
// - Each client has its own scope (tenant + client + legal entity).
// - Sessions, queues, cases and sign-off history are stored per client scope.
// - Portfolio views contain counts and state-separated totals only; never a
//   client's source rows, lines, evidence or supplier names.
// - No cross-client pooling or benchmarking exists in this module.

import {
  assertScopeIsolation,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';
import {
  runFinancialRecoverySession,
  summarizeSessionForPortfolio,
} from './coordinator.js';
import {
  appendReviewDecision,
  REVIEW_DECISION_ACTION,
  REVIEW_SUBJECT_TYPE,
} from './review-decisions.js';

export const PERIOD_CLOSE_STATE = Object.freeze({
  NOT_STARTED: 'NOT_STARTED',
  IN_PROGRESS: 'IN_PROGRESS',
  BLOCKED: 'BLOCKED',
  READY_FOR_SIGN_OFF: 'READY_FOR_SIGN_OFF',
  SIGNED_OFF_LIMITED_COVERAGE:
    'SIGNED_OFF_LIMITED_COVERAGE',
  SIGNED_OFF: 'SIGNED_OFF',
  REOPENED: 'REOPENED',
});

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

function scopeKey(scope) {
  return [
    scope.tenantId,
    scope.clientId || '',
    scope.legalEntityId || '',
  ].join('::');
}

function normalizeClientProfile(profile, firmTenantId) {
  if (!profile || typeof profile !== 'object') {
    fail('ERR_GESTORIA_CLIENT_PROFILE_INVALID');
  }

  const scope = normalizeScope(profile.scope);

  if (scope.tenantId !== firmTenantId) {
    fail(
      'ERR_GESTORIA_CLIENT_SCOPE_TENANT_MISMATCH',
      scope.tenantId,
    );
  }

  if (!scope.clientId) {
    fail('ERR_GESTORIA_CLIENT_SCOPE_CLIENT_ID_REQUIRED');
  }

  return deepFreeze({
    clientProfileId:
      optionalText(profile.clientProfileId) ||
      stableRecoveryId('GCLIENT', { scope }),
    scope,
    displayName:
      optionalText(profile.displayName) || scope.clientId,
    locale: optionalText(profile.locale) || 'es',
    mappingProfiles: Object.freeze(
      safeArray(profile.mappingProfiles),
    ),
    supplierTerms: Object.freeze(safeArray(profile.supplierTerms)),
    reconciliationOptions: deepFreeze({
      ...(profile.reconciliationOptions || {}),
    }),
    recoveryOptions: deepFreeze({
      ...(profile.recoveryOptions || {}),
    }),
    annualCostOfCapitalBps: Number.isSafeInteger(
      profile.annualCostOfCapitalBps,
    )
      ? profile.annualCostOfCapitalBps
      : 0,
    reconciliationCadence:
      optionalText(profile.reconciliationCadence) || 'MONTHLY',
  });
}

export function createGestoriaWorkspace({
  firmTenantId,
  clientProfiles = [],
} = {}) {
  const tenantId = optionalText(firmTenantId);

  if (!tenantId) {
    fail('ERR_GESTORIA_FIRM_TENANT_ID_REQUIRED');
  }

  const clients = new Map();

  for (const profile of safeArray(clientProfiles)) {
    const normalized = normalizeClientProfile(profile, tenantId);

    clients.set(scopeKey(normalized.scope), normalized);
  }

  const state = new Map();

  function clientState(scope) {
    const key = scopeKey(scope);

    if (!clients.has(key)) {
      fail('ERR_GESTORIA_CLIENT_NOT_REGISTERED', key);
    }

    if (!state.has(key)) {
      state.set(key, {
        sessions: [],
        reviewHistory: [],
        cases: [],
        signOffHistory: [],
      });
    }

    return state.get(key);
  }

  function requireClient(scope) {
    const normalized = normalizeScope(scope);

    if (normalized.tenantId !== tenantId) {
      fail('ERR_GESTORIA_SCOPE_TENANT_MISMATCH');
    }

    const client = clients.get(scopeKey(normalized));

    if (!client) {
      fail('ERR_GESTORIA_CLIENT_NOT_REGISTERED', scopeKey(normalized));
    }

    return client;
  }

  function registerClient(profile) {
    const normalized = normalizeClientProfile(profile, tenantId);
    const key = scopeKey(normalized.scope);

    if (clients.has(key)) {
      fail('ERR_GESTORIA_CLIENT_ALREADY_REGISTERED', key);
    }

    clients.set(key, normalized);

    return normalized;
  }

  function listClients() {
    return Object.freeze(
      [...clients.values()]
        .map((client) =>
          deepFreeze({
            clientProfileId: client.clientProfileId,
            scope: client.scope,
            displayName: client.displayName,
            locale: client.locale,
            reconciliationCadence: client.reconciliationCadence,
          }),
        )
        .sort((left, right) =>
          left.displayName.localeCompare(right.displayName),
        ),
    );
  }

  async function runClientSession({
    scope,
    sources,
    confirmedMappings = [],
    cashBalances = [],
    minimumReserves = [],
    varianceObservations = [],
    asOfDate,
    periodId,
    actor,
    graphAdapter = null,
    clock = null,
  } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const session = await runFinancialRecoverySession({
      scope: client.scope,
      sources,
      mappingProfiles: client.mappingProfiles,
      confirmedMappings,
      supplierTerms: client.supplierTerms,
      cashBalances,
      minimumReserves,
      varianceObservations,
      priorReviewHistory: current.reviewHistory,
      priorCases: current.cases,
      reconciliationOptions: client.reconciliationOptions,
      recoveryOptions: client.recoveryOptions,
      asOfDate,
      periodId,
      annualCostOfCapitalBps: client.annualCostOfCapitalBps,
      actor,
      graphAdapter,
      clock,
    });

    current.sessions.push(session);

    return session;
  }

  function recordReviewDecision({ scope, ...decision } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const result = appendReviewDecision({
      scope: client.scope,
      history: current.reviewHistory,
      ...decision,
    });

    current.reviewHistory = [...result.history];

    return result;
  }

  function persistConfirmedCase({ scope, caseRecord } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);

    assertScopeIsolation(
      client.scope,
      caseRecord?.scope,
      `recovery case ${caseRecord?.caseId}`,
    );

    const index = current.cases.findIndex(
      (existing) => existing.caseId === caseRecord.caseId,
    );

    if (index >= 0) {
      const existing = current.cases[index];

      if (
        safeArray(caseRecord.events).length <
        safeArray(existing.events).length
      ) {
        fail(
          'ERR_GESTORIA_CASE_UPDATE_WOULD_DROP_EVENTS',
          caseRecord.caseId,
        );
      }

      for (let position = 0; position < existing.events.length; position += 1) {
        if (
          existing.events[position].eventId !==
          caseRecord.events[position]?.eventId
        ) {
          fail(
            'ERR_GESTORIA_CASE_UPDATE_REWRITES_HISTORY',
            caseRecord.caseId,
          );
        }
      }

      current.cases[index] = caseRecord;
    } else {
      current.cases.push(caseRecord);
    }

    return caseRecord;
  }

  function periodCloseStatus({ scope, periodId } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const normalizedPeriod = optionalText(periodId);

    if (!normalizedPeriod) {
      fail('ERR_GESTORIA_PERIOD_ID_REQUIRED');
    }

    const sessions = current.sessions.filter(
      (session) => session.periodId === normalizedPeriod,
    );
    const latest = sessions[sessions.length - 1] || null;
    const signOffs = current.signOffHistory.filter(
      (entry) => entry.periodId === normalizedPeriod,
    );
    const latestSignOff = signOffs[signOffs.length - 1] || null;

    let closeState = PERIOD_CLOSE_STATE.NOT_STARTED;

    if (latestSignOff?.reopened) {
      closeState = PERIOD_CLOSE_STATE.REOPENED;
    } else if (latestSignOff) {
      closeState = latestSignOff.limitedCoverage
        ? PERIOD_CLOSE_STATE.SIGNED_OFF_LIMITED_COVERAGE
        : PERIOD_CLOSE_STATE.SIGNED_OFF;
    } else if (latest) {
      const signOffStatus = latest.signOffStatus;

      if (!signOffStatus) {
        closeState = PERIOD_CLOSE_STATE.IN_PROGRESS;
      } else if (signOffStatus.blockingItemCount > 0) {
        closeState = PERIOD_CLOSE_STATE.BLOCKED;
      } else {
        closeState = PERIOD_CLOSE_STATE.READY_FOR_SIGN_OFF;
      }
    }

    return deepFreeze({
      periodCloseId: stableRecoveryId('GPERIOD', {
        scope: client.scope,
        periodId: normalizedPeriod,
      }),
      scope: client.scope,
      periodId: normalizedPeriod,
      closeState,
      sessionCount: sessions.length,
      latestSessionId: latest?.sessionId || null,
      blockingItems: latest?.signOffStatus?.blockingItems || [],
      coverageComplete:
        latest?.signOffStatus?.coverageComplete === true,
      coverageLimitations:
        latest?.signOffStatus?.coverageLimitations || [],
      signOffHistory: Object.freeze(signOffs),
    });
  }

  function signOffPeriod({
    scope,
    periodId,
    actor,
    occurredAt,
    rationale,
    acceptLimitedCoverage = false,
  } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const status = periodCloseStatus({ scope: client.scope, periodId });

    if (
      status.closeState !== PERIOD_CLOSE_STATE.READY_FOR_SIGN_OFF &&
      status.closeState !== PERIOD_CLOSE_STATE.REOPENED
    ) {
      fail('ERR_GESTORIA_PERIOD_NOT_READY_FOR_SIGN_OFF', status.closeState);
    }

    const limitedCoverage = !status.coverageComplete;

    if (limitedCoverage && !acceptLimitedCoverage) {
      fail('ERR_GESTORIA_LIMITED_COVERAGE_MUST_BE_ACKNOWLEDGED');
    }

    const decision = appendReviewDecision({
      scope: client.scope,
      history: current.reviewHistory,
      subject: {
        subjectType: REVIEW_SUBJECT_TYPE.PERIOD_CLOSE,
        subjectId: status.periodCloseId,
        periodId: status.periodId,
      },
      subjectRecord: {
        periodId: status.periodCloseId,
        scope: client.scope,
        blockingItems: status.blockingItems,
        coverageComplete: status.coverageComplete,
      },
      action: REVIEW_DECISION_ACTION.SIGN_OFF_PERIOD,
      rationale,
      actor,
      occurredAt,
      decisionData: {
        classification: limitedCoverage
          ? 'LIMITED_COVERAGE_ACCEPTED'
          : 'FULL_COVERAGE',
      },
    });

    current.reviewHistory = [...decision.history];

    const entry = deepFreeze({
      signOffId: decision.event.decisionId,
      periodId: status.periodId,
      sessionId: status.latestSessionId,
      actorPrincipalId: decision.event.actor.principalId,
      occurredAt: decision.event.occurredAt,
      limitedCoverage,
      coverageLimitations: status.coverageLimitations,
      reopened: false,
    });

    current.signOffHistory.push(entry);

    return entry;
  }

  function reopenPeriod({ scope, periodId, actor, occurredAt, rationale } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const status = periodCloseStatus({ scope: client.scope, periodId });

    if (
      status.closeState !== PERIOD_CLOSE_STATE.SIGNED_OFF &&
      status.closeState !==
        PERIOD_CLOSE_STATE.SIGNED_OFF_LIMITED_COVERAGE
    ) {
      fail('ERR_GESTORIA_PERIOD_NOT_SIGNED_OFF', status.closeState);
    }

    const decision = appendReviewDecision({
      scope: client.scope,
      history: current.reviewHistory,
      subject: {
        subjectType: REVIEW_SUBJECT_TYPE.PERIOD_CLOSE,
        subjectId: status.periodCloseId,
        periodId: status.periodId,
      },
      action: REVIEW_DECISION_ACTION.REOPEN_REVIEW,
      rationale,
      actor,
      occurredAt,
    });

    current.reviewHistory = [...decision.history];

    const entry = deepFreeze({
      signOffId: decision.event.decisionId,
      periodId: status.periodId,
      sessionId: status.latestSessionId,
      actorPrincipalId: decision.event.actor.principalId,
      occurredAt: decision.event.occurredAt,
      limitedCoverage: false,
      coverageLimitations: [],
      reopened: true,
    });

    current.signOffHistory.push(entry);

    return entry;
  }

  function clientQueue({ scope } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);
    const latest = current.sessions[current.sessions.length - 1] || null;

    return deepFreeze({
      scope: client.scope,
      sessionId: latest?.sessionId || null,
      reviewQueue: latest?.reviewQueue || [],
      openCases: current.cases
        .map((caseRecord) => caseRecord.currentProjection)
        .filter((projection) => projection?.isOpen),
    });
  }

  function portfolioOverview({ periodId = null } = {}) {
    const rows = [];

    for (const client of clients.values()) {
      const current = clientState(client.scope);
      const sessions = periodId
        ? current.sessions.filter((session) => session.periodId === periodId)
        : current.sessions;
      const latest = sessions[sessions.length - 1] || null;

      rows.push(
        deepFreeze({
          clientProfileId: client.clientProfileId,
          displayName: client.displayName,
          closeState: periodId
            ? periodCloseStatus({ scope: client.scope, periodId }).closeState
            : null,
          latestSession: latest
            ? summarizeSessionForPortfolio(latest)
            : null,
          openCaseCount: current.cases.filter(
            (caseRecord) => caseRecord.currentProjection?.isOpen,
          ).length,
          sourceRecordsIncluded: false,
        }),
      );
    }

    return deepFreeze({
      portfolioId: stableRecoveryId('GPORTFOLIO', {
        tenantId,
        periodId,
        clientIds: [...clients.keys()].sort(),
      }),
      firmTenantId: tenantId,
      periodId,
      clientCount: rows.length,
      rows: Object.freeze(
        rows.sort((left, right) =>
          left.displayName.localeCompare(right.displayName),
        ),
      ),
      limitations: Object.freeze([
        'Portfolio rows contain workload counts and state-separated totals only.',
        'No client source records, supplier names or evidence are exposed across clients.',
        'No cross-client benchmarking is computed.',
      ]),
    });
  }

  function exportClientState({ scope } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);

    return deepFreeze({
      scope: client.scope,
      sessions: [...current.sessions],
      reviewHistory: [...current.reviewHistory],
      cases: [...current.cases],
      signOffHistory: [...current.signOffHistory],
    });
  }

  function importClientState({ scope, snapshot } = {}) {
    const client = requireClient(scope);
    const current = clientState(client.scope);

    assertScopeIsolation(client.scope, snapshot?.scope, 'client state snapshot');

    for (const session of safeArray(snapshot.sessions)) {
      assertScopeIsolation(client.scope, session.scope, `session ${session.sessionId}`);
    }

    for (const caseRecord of safeArray(snapshot.cases)) {
      assertScopeIsolation(client.scope, caseRecord.scope, `case ${caseRecord.caseId}`);
    }

    current.sessions = [...safeArray(snapshot.sessions)];
    current.reviewHistory = [...safeArray(snapshot.reviewHistory)];
    current.cases = [...safeArray(snapshot.cases)];
    current.signOffHistory = [...safeArray(snapshot.signOffHistory)];
  }

  return Object.freeze({
    firmTenantId: tenantId,
    registerClient,
    listClients,
    runClientSession,
    recordReviewDecision,
    persistConfirmedCase,
    periodCloseStatus,
    signOffPeriod,
    reopenPeriod,
    clientQueue,
    portfolioOverview,
    exportClientState,
    importClientState,
  });
}
