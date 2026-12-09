// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Session coordinator: Import → Map → Reconcile → Investigate → Recover →
// Optimize → Review → Export.
//
// Import contract for earlier Batch 1/2 modules delivered in this mission is
// resolved through `resolveExport` so a renamed export fails closed with an
// explicit error instead of a silent undefined call.
//
// Financial truth invariants:
// - Each stage records what it could and could not perform.
// - Prior review decisions and recovery cases are carried forward only when
//   stable identities and material signatures are compatible.
// - Nothing in a session executes payments, sends communications or mutates
//   external systems. Write-side integrations produce drafts only.
// - Every stage output stays within one scope.

import * as contracts from './contracts.js';
import * as sourceNormalizer from './source-normalizer.js';
import * as balanceRollForward from './balance-roll-forward.js';
import * as reconciliationEngine from './reconciliation-engine.js';
import * as recoveryOpportunityEngine from './recovery-opportunity-engine.js';
import {
  buildReviewQueue,
  buildReviewSignOffStatus,
  evaluateDecisionCarryForward,
  DECISION_CARRY_FORWARD_STATE,
} from './review-decisions.js';
import {
  buildRecoveryActionCenterDrafts,
  buildValueLedgerEntryDrafts,
  listRecoveryCases,
  openRecoveryCase,
} from './recovery-lifecycle.js';
import {
  buildEarlyPaymentDiscountOpportunities,
  buildPaymentDueCalendar,
} from './payment-terms-discounts.js';
import {
  buildWorkingCapitalScenarioAnalysis,
  summarizeOpenObligationAging,
} from './working-capital-scenarios.js';
import { buildSupplierPortfolioOverview } from './supplier-intelligence.js';
import { createUnavailableGraphAdapter } from './financial-truth-graph-adapter.js';

const {
  assertScopeIsolation,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} = contracts;

export const SESSION_STAGE = Object.freeze({
  IMPORT: 'IMPORT',
  MAP: 'MAP',
  RECONCILE: 'RECONCILE',
  INVESTIGATE: 'INVESTIGATE',
  RECOVER: 'RECOVER',
  OPTIMIZE: 'OPTIMIZE',
  REVIEW: 'REVIEW',
  EXPORT: 'EXPORT',
});

export const STAGE_STATE = Object.freeze({
  PERFORMED: 'PERFORMED',
  PARTIAL: 'PARTIAL',
  SKIPPED_MISSING_INPUT: 'SKIPPED_MISSING_INPUT',
  FAILED: 'FAILED',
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

function resolveExport(module, candidates, label) {
  for (const name of candidates) {
    if (typeof module[name] === 'function') {
      return module[name];
    }
  }

  fail(
    'ERR_COORDINATOR_EXPECTED_EXPORT_MISSING',
    `${label}: expected one of ${candidates.join(', ')}`,
  );
}

const normalizeSourceBundle = () =>
  resolveExport(
    sourceNormalizer,
    [
      'normalizeSourceBundle',
      'normalizeSources',
      'normalizeFinancialSources',
      'normalizeSourceFiles',
    ],
    'source-normalizer',
  );

const discoverSourceSchema = () =>
  resolveExport(
    sourceNormalizer,
    [
      'discoverSourceSchema',
      'discoverSchema',
      'proposeColumnMapping',
      'proposeMapping',
    ],
    'source-normalizer schema discovery',
  );

const runRollForward = () =>
  resolveExport(
    balanceRollForward,
    [
      'buildBalanceRollForwards',
      'buildBalanceRollForward',
      'rollForwardBalances',
      'verifyBalanceRollForward',
    ],
    'balance-roll-forward',
  );

const runReconciliation = () =>
  resolveExport(
    reconciliationEngine,
    [
      'reconcileSupplierSources',
      'runReconciliation',
      'reconcile',
      'buildReconciliation',
    ],
    'reconciliation-engine',
  );

const discoverOpportunities = () =>
  resolveExport(
    recoveryOpportunityEngine,
    [
      'discoverRecoveryOpportunities',
      'buildRecoveryAnalysis',
      'analyzeRecoveryOpportunities',
      'runRecoveryOpportunityAnalysis',
    ],
    'recovery-opportunity-engine',
  );

function stageResult({
  stage,
  state,
  output = null,
  limitations = [],
  error = null,
  startedAt,
  finishedAt,
}) {
  return deepFreeze({
    stage,
    state,
    output,
    limitations: Object.freeze([...limitations]),
    error: error
      ? { code: error.code || 'ERR_UNKNOWN', message: error.message }
      : null,
    startedAt,
    finishedAt,
  });
}

function nowIso(clock) {
  const value = typeof clock === 'function' ? clock() : new Date();

  return new Date(value).toISOString();
}

function toObligations(normalizedLines, scope) {
  return safeArray(normalizedLines)
    .filter(
      (line) =>
        String(line.sourceKind || '').toUpperCase().includes('AP') &&
        String(line.lineKind || '').toUpperCase() === 'INVOICE' &&
        line.currency &&
        line.amountMinor !== undefined,
    )
    .map((line) => ({
      obligationId: line.lineId,
      lineId: line.lineId,
      scope,
      sourceRecordId: line.sourceRecordId,
      sourceKind: line.sourceKind,
      supplierId: line.supplierId,
      supplierAccountId: line.supplierAccountId,
      supplierTaxId: line.supplierTaxId,
      supplierKey: line.supplierKey || line.supplierIdentity?.key || null,
      normalizedReference: line.normalizedReference,
      documentDate: line.documentDate,
      postingDate: line.postingDate,
      dueDate: line.dueDate,
      currency: line.currency,
      amountMinor: line.amountMinor,
      openAmountMinor:
        line.openAmountMinor ?? line.amountMinor,
      disputed: line.disputed === true,
      blocked: line.blocked === true,
      evidence: safeArray(line.evidence ? [line.evidence] : []),
      limitations: safeArray(line.limitations),
    }));
}

function applyRecoveryHolds(obligations, opportunities) {
  const heldLineIds = new Set(
    safeArray(opportunities)
      .filter((opportunity) => opportunity.includedInTotals === true)
      .flatMap((opportunity) => safeArray(opportunity.relatedLineIds)),
  );

  return obligations.map((obligation) =>
    heldLineIds.has(obligation.lineId)
      ? {
          ...obligation,
          recoveryHold: true,
          limitations: [
            ...obligation.limitations,
            'A recovery opportunity references this obligation; it is held for review in payment scenarios.',
          ],
        }
      : obligation,
  );
}

async function runStage({ stage, clock, execute }) {
  const startedAt = nowIso(clock);

  try {
    const result = await execute();

    return stageResult({
      stage,
      state: result.state || STAGE_STATE.PERFORMED,
      output: result.output ?? null,
      limitations: result.limitations || [],
      startedAt,
      finishedAt: nowIso(clock),
    });
  } catch (error) {
    return stageResult({
      stage,
      state: STAGE_STATE.FAILED,
      error,
      limitations: [
        `Stage ${stage} failed and later stages depending on it were skipped.`,
      ],
      startedAt,
      finishedAt: nowIso(clock),
    });
  }
}

export async function runFinancialRecoverySession({
  scope,
  sources = [],
  mappingProfiles = [],
  confirmedMappings = [],
  supplierTerms = [],
  cashBalances = [],
  minimumReserves = [],
  varianceObservations = [],
  priorReviewHistory = [],
  priorCases = [],
  reconciliationOptions = {},
  recoveryOptions = {},
  asOfDate,
  periodId = null,
  annualCostOfCapitalBps = 0,
  actor,
  graphAdapter = null,
  clock = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const adapter = graphAdapter || createUnavailableGraphAdapter();
  const stages = [];
  const sessionStartedAt = nowIso(clock);
  const effectiveAsOfDate =
    optionalText(asOfDate) || sessionStartedAt.slice(0, 10);

  for (const caseRecord of safeArray(priorCases)) {
    assertScopeIsolation(
      normalizedScope,
      caseRecord.scope,
      `prior recovery case ${caseRecord.caseId}`,
    );
  }

  // IMPORT
  const importStage = await runStage({
    stage: SESSION_STAGE.IMPORT,
    clock,
    execute: async () => {
      if (safeArray(sources).length === 0) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          output: null,
          limitations: ['No source files were supplied.'],
        };
      }

      const schemaDiscovery = discoverSourceSchema();
      const discoveries = safeArray(sources).map((source) =>
        schemaDiscovery({ scope: normalizedScope, source }),
      );

      return {
        state: STAGE_STATE.PERFORMED,
        output: deepFreeze({
          sourceCount: safeArray(sources).length,
          discoveries,
        }),
        limitations: discoveries.flatMap(
          (discovery) => safeArray(discovery?.limitations),
        ),
      };
    },
  });
  stages.push(importStage);

  // MAP
  const mapStage = await runStage({
    stage: SESSION_STAGE.MAP,
    clock,
    execute: async () => {
      if (importStage.state === STAGE_STATE.FAILED) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['Import stage did not complete.'],
        };
      }

      if (importStage.state === STAGE_STATE.SKIPPED_MISSING_INPUT) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No sources to map.'],
        };
      }

      const normalize = normalizeSourceBundle();
      const bundle = normalize({
        scope: normalizedScope,
        sources,
        mappingProfiles,
        confirmedMappings,
      });
      const unmapped = safeArray(bundle?.unmappedSources);

      return {
        state:
          unmapped.length > 0
            ? STAGE_STATE.PARTIAL
            : STAGE_STATE.PERFORMED,
        output: bundle,
        limitations: [
          ...safeArray(bundle?.limitations),
          ...unmapped.map(
            (source) =>
              `Source ${source.sourceId || source.filename || ''} has no confirmed mapping and was excluded.`,
          ),
        ],
      };
    },
  });
  stages.push(mapStage);

  const normalizedLines = safeArray(mapStage.output?.lines);
  const supplierAliasResult = await adapter.readSupplierAliases({
    scope: normalizedScope,
  });

  // RECONCILE
  const reconcileStage = await runStage({
    stage: SESSION_STAGE.RECONCILE,
    clock,
    execute: async () => {
      if (normalizedLines.length === 0) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No normalized lines available for reconciliation.'],
        };
      }

      const rollForwards = runRollForward()({
        scope: normalizedScope,
        lines: normalizedLines,
        statements: safeArray(mapStage.output?.statements),
      });
      const reconciliation = runReconciliation()({
        scope: normalizedScope,
        lines: normalizedLines,
        rollForwards,
        supplierAliases: supplierAliasResult.aliases,
        priorReviewHistory,
        options: reconciliationOptions,
        asOfDate: effectiveAsOfDate,
        periodId,
      });
      const notPerformed = safeArray(reconciliation?.coverage).filter(
        (coverage) => coverage.state !== 'PERFORMED',
      );

      return {
        state:
          notPerformed.length > 0
            ? STAGE_STATE.PARTIAL
            : STAGE_STATE.PERFORMED,
        output: reconciliation,
        limitations: [
          ...safeArray(reconciliation?.limitations),
          ...(supplierAliasResult.available
            ? []
            : [supplierAliasResult.limitation]),
        ],
      };
    },
  });
  stages.push(reconcileStage);

  const reconciliation = reconcileStage.output;

  // INVESTIGATE
  const investigateStage = await runStage({
    stage: SESSION_STAGE.INVESTIGATE,
    clock,
    execute: async () => {
      if (!reconciliation) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No reconciliation output to investigate.'],
        };
      }

      const carryForward = evaluateDecisionCarryForward({
        scope: normalizedScope,
        history: priorReviewHistory,
        currentRecords: [
          ...safeArray(reconciliation.matches),
          ...safeArray(reconciliation.exceptions),
          ...safeArray(reconciliation.rollForwards),
        ],
      });
      const queue = buildReviewQueue({
        scope: normalizedScope,
        history: priorReviewHistory,
        reconciliation,
      });

      return {
        state: STAGE_STATE.PERFORMED,
        output: deepFreeze({
          reviewQueue: queue,
          carryForward,
          carriedForwardCount: carryForward.filter(
            (item) =>
              item.state ===
              DECISION_CARRY_FORWARD_STATE.CARRIED_FORWARD,
          ).length,
          materialChangeCount: carryForward.filter(
            (item) =>
              item.state ===
              DECISION_CARRY_FORWARD_STATE
                .MATERIAL_CHANGE_REQUIRES_REVIEW,
          ).length,
        }),
        limitations: [],
      };
    },
  });
  stages.push(investigateStage);

  // RECOVER
  const recoverStage = await runStage({
    stage: SESSION_STAGE.RECOVER,
    clock,
    execute: async () => {
      if (!reconciliation) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No reconciliation output for recovery analysis.'],
        };
      }

      const recoveryAnalysis = discoverOpportunities()({
        scope: normalizedScope,
        reconciliation,
        lines: normalizedLines,
        reviewHistory: priorReviewHistory,
        priorCases,
        options: recoveryOptions,
        asOfDate: effectiveAsOfDate,
      });
      const findings = await adapter.readLeakageFindings({
        scope: normalizedScope,
        economicKeys: safeArray(recoveryAnalysis?.opportunities)
          .map((opportunity) => opportunity.economicKey)
          .filter(Boolean),
      });
      const crossReference = adapter.crossReferenceOpportunities({
        scope: normalizedScope,
        opportunities: safeArray(recoveryAnalysis?.opportunities),
        findings: findings.findings,
      });
      const existingCaseByOpportunity = new Map(
        safeArray(priorCases).map((caseRecord) => [
          caseRecord.opportunity?.opportunityId,
          caseRecord,
        ]),
      );
      const caseDrafts = safeArray(recoveryAnalysis?.opportunities)
        .filter(
          (opportunity) =>
            opportunity.includedInTotals === true &&
            !opportunity.supersededByOpportunityId &&
            !existingCaseByOpportunity.has(opportunity.opportunityId),
        )
        .map((opportunity) =>
          openRecoveryCase({
            scope: normalizedScope,
            opportunity: {
              ...opportunity,
              recoveryAnalysisId:
                recoveryAnalysis.recoveryAnalysisId,
            },
            actor,
            openedAt: nowIso(clock),
            rationale:
              'Case draft proposed by the recovery session; requires human confirmation before it is persisted.',
          }),
        );

      return {
        state: findings.available
          ? STAGE_STATE.PERFORMED
          : STAGE_STATE.PARTIAL,
        output: deepFreeze({
          recoveryAnalysis,
          crossReference,
          proposedCaseDrafts: caseDrafts,
          existingCases: listRecoveryCases({
            cases: priorCases,
            scope: normalizedScope,
          }),
        }),
        limitations: [
          ...safeArray(recoveryAnalysis?.limitations),
          ...(findings.available ? [] : [findings.limitation]),
          'Proposed case drafts are not persisted until a human confirms them.',
        ],
      };
    },
  });
  stages.push(recoverStage);

  const opportunities = safeArray(
    recoverStage.output?.recoveryAnalysis?.opportunities,
  );

  // OPTIMIZE
  const optimizeStage = await runStage({
    stage: SESSION_STAGE.OPTIMIZE,
    clock,
    execute: async () => {
      const obligations = applyRecoveryHolds(
        toObligations(normalizedLines, normalizedScope),
        opportunities,
      );

      if (obligations.length === 0) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No AP invoice obligations available for payment timing analysis.'],
        };
      }

      const calendar = buildPaymentDueCalendar({
        scope: normalizedScope,
        obligations,
        terms: supplierTerms,
        asOfDate: effectiveAsOfDate,
      });
      const discounts = buildEarlyPaymentDiscountOpportunities({
        scope: normalizedScope,
        obligations,
        terms: supplierTerms,
        asOfDate: effectiveAsOfDate,
        annualCostOfCapitalBps,
      });
      const scenarios = buildWorkingCapitalScenarioAnalysis({
        scope: normalizedScope,
        obligations,
        terms: supplierTerms,
        cashBalances,
        minimumReserves,
        asOfDate: effectiveAsOfDate,
        annualCostOfCapitalBps,
      });
      const aging = summarizeOpenObligationAging({
        scope: normalizedScope,
        obligations,
        terms: supplierTerms,
        asOfDate: effectiveAsOfDate,
      });

      return {
        state:
          safeArray(supplierTerms).length === 0
            ? STAGE_STATE.PARTIAL
            : STAGE_STATE.PERFORMED,
        output: deepFreeze({
          paymentCalendar: calendar,
          discountAnalysis: discounts,
          scenarioAnalysis: scenarios,
          obligationAging: aging,
        }),
        limitations: [
          ...safeArray(scenarios.limitations),
          ...(safeArray(supplierTerms).length === 0
            ? ['No supplier terms supplied; discount analysis is limited to disclosure of missing terms.']
            : []),
        ],
      };
    },
  });
  stages.push(optimizeStage);

  // REVIEW
  const reviewStage = await runStage({
    stage: SESSION_STAGE.REVIEW,
    clock,
    execute: async () => {
      if (!reconciliation) {
        return {
          state: STAGE_STATE.SKIPPED_MISSING_INPUT,
          limitations: ['No reconciliation output to review.'],
        };
      }

      const signOff = buildReviewSignOffStatus({
        scope: normalizedScope,
        history: priorReviewHistory,
        reconciliation,
        recoveryAnalysis: recoverStage.output?.recoveryAnalysis || null,
        scenarioAnalysis: optimizeStage.output?.scenarioAnalysis || null,
      });
      const supplierPortfolio = buildSupplierPortfolioOverview({
        scope: normalizedScope,
        reconciliations: [reconciliation],
        lines: normalizedLines,
        cases: priorCases,
        varianceObservations,
        supplierAliases: supplierAliasResult.aliases,
        asOfDate: effectiveAsOfDate,
      });
      const actionDrafts = safeArray(priorCases).flatMap((caseRecord) =>
        buildRecoveryActionCenterDrafts({
          scope: normalizedScope,
          caseRecord,
          now: nowIso(clock),
        }),
      );
      const ledgerDrafts = safeArray(priorCases).flatMap((caseRecord) =>
        buildValueLedgerEntryDrafts({
          scope: normalizedScope,
          caseRecord,
        }),
      );

      return {
        state: STAGE_STATE.PERFORMED,
        output: deepFreeze({
          signOffStatus: signOff,
          supplierPortfolio,
          actionCenterDrafts: actionDrafts,
          valueLedgerDrafts: ledgerDrafts,
        }),
        limitations: safeArray(signOff.limitations),
      };
    },
  });
  stages.push(reviewStage);

  const sessionFinishedAt = nowIso(clock);
  const sessionId = stableRecoveryId('RSESSION', {
    scope: normalizedScope,
    periodId,
    asOfDate: effectiveAsOfDate,
    reconciliationId: reconciliation?.reconciliationId || null,
    recoveryAnalysisId:
      recoverStage.output?.recoveryAnalysis?.recoveryAnalysisId || null,
    scenarioAnalysisId:
      optimizeStage.output?.scenarioAnalysis?.scenarioAnalysisId || null,
  });

  return deepFreeze({
    sessionId,
    schemaVersion: '1.0.0',
    scope: normalizedScope,
    periodId,
    asOfDate: effectiveAsOfDate,
    startedAt: sessionStartedAt,
    finishedAt: sessionFinishedAt,
    actorPrincipalId: optionalText(actor?.principalId) || null,
    graphAdapterCapabilities: adapter.capabilities,
    stages: Object.freeze(stages),
    stageStates: Object.freeze(
      Object.fromEntries(stages.map((stage) => [stage.stage, stage.state])),
    ),
    reconciliation,
    reviewQueue: investigateStage.output?.reviewQueue || [],
    recoveryAnalysis: recoverStage.output?.recoveryAnalysis || null,
    proposedCaseDrafts: recoverStage.output?.proposedCaseDrafts || [],
    paymentCalendar: optimizeStage.output?.paymentCalendar || null,
    discountAnalysis: optimizeStage.output?.discountAnalysis || null,
    scenarioAnalysis: optimizeStage.output?.scenarioAnalysis || null,
    obligationAging: optimizeStage.output?.obligationAging || null,
    signOffStatus: reviewStage.output?.signOffStatus || null,
    supplierPortfolio: reviewStage.output?.supplierPortfolio || null,
    actionCenterDrafts: reviewStage.output?.actionCenterDrafts || [],
    valueLedgerDrafts: reviewStage.output?.valueLedgerDrafts || [],
    exportReady:
      reconcileStage.state !== STAGE_STATE.FAILED &&
      reconcileStage.state !== STAGE_STATE.SKIPPED_MISSING_INPUT,
    limitations: Object.freeze([
      ...new Set(stages.flatMap((stage) => stage.limitations)),
      'The session is local-first; no data left the workspace.',
      'All value is reported by financial truth state; nothing here is realized savings.',
    ]),
  });
}

export function summarizeSessionForPortfolio(session) {
  if (!session?.sessionId) {
    fail('ERR_COORDINATOR_SESSION_REQUIRED');
  }

  const valueByState = new Map();

  for (const summary of safeArray(
    session.recoveryAnalysis?.currencySummaries,
  )) {
    for (const bucket of safeArray(summary.byValueState)) {
      const key = [bucket.valueState, summary.currency].join('::');

      valueByState.set(key, {
        valueState: bucket.valueState,
        currency: summary.currency,
        amount: bucket.amount,
      });
    }
  }

  return deepFreeze({
    sessionId: session.sessionId,
    scope: session.scope,
    periodId: session.periodId,
    asOfDate: session.asOfDate,
    stageStates: session.stageStates,
    openReviewItemCount: safeArray(session.reviewQueue).length,
    blockingItemCount: session.signOffStatus?.blockingItemCount || 0,
    eligibleForUnqualifiedSignOff:
      session.signOffStatus?.eligibleForUnqualifiedSignOff === true,
    opportunityCount: safeArray(
      session.recoveryAnalysis?.opportunities,
    ).length,
    valueByState: Object.freeze([...valueByState.values()]),
    containsSourceRecords: false,
    limitations: Object.freeze([
      'Portfolio summary contains counts and state-separated totals only; no source rows or line detail.',
    ]),
  });
}
