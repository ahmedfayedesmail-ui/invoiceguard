// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Continuous Financial Control Engine.
//
// PURPOSE
// Re-evaluate financial controls when new evidence or imports arrive, detect
// newly emerging discrepancies and changes to existing cases, track recurring
// exceptions and supplier-level patterns over time, and keep an evidence-linked
// append-only control history with review states.
//
// HONESTY ABOUT "CONTINUOUS"
// This engine is run-on-demand by default. It only describes itself as
// event-driven when a real event source (integration-contract eventSource with
// subscribe) is supplied. It NEVER claims real-time monitoring otherwise.
//
// SAFETY INVARIANTS
// - Append-only control runs; a run is never rewritten. Change is expressed as a
//   later run with explicit deltas.
// - No external payment, ERP mutation, bank action or send occurs here.
// - All write-side graph/case/ledger/action integrations go through the
//   isolated adapter and produce drafts only, fail-closed when unavailable.
// - Every control result links to evidence and keeps its own review state.
// - Scope isolation is enforced on every record.

import {
  assertScopeIsolation,
  moneySnapshot,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';
import {
  validateIntegrationDependencies,
} from './integration-contract.js';

export const CONTROL_DOMAIN = Object.freeze({
  RECONCILIATION_COVERAGE: 'RECONCILIATION_COVERAGE',
  BALANCE_INTEGRITY: 'BALANCE_INTEGRITY',
  DUPLICATE_OBLIGATION: 'DUPLICATE_OBLIGATION',
  UNAPPLIED_CREDIT: 'UNAPPLIED_CREDIT',
  OVERBILLING: 'OVERBILLING',
  AGED_UNRESOLVED: 'AGED_UNRESOLVED',
  RECOVERY_CASE_PROGRESS: 'RECOVERY_CASE_PROGRESS',
  EVIDENCE_REQUEST_OPEN: 'EVIDENCE_REQUEST_OPEN',
  SUPPLIER_PATTERN: 'SUPPLIER_PATTERN',
});

export const CONTROL_SEVERITY = Object.freeze({
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
  INFORMATIONAL: 'INFORMATIONAL',
});

export const CONTROL_FINDING_STATE = Object.freeze({
  NEW: 'NEW',
  PERSISTING: 'PERSISTING',
  CHANGED: 'CHANGED',
  IMPROVED: 'IMPROVED',
  CLEARED: 'CLEARED',
  SUPPRESSED_REVIEWED: 'SUPPRESSED_REVIEWED',
});

export const CONTROL_REVIEW_STATE = Object.freeze({
  UNREVIEWED: 'UNREVIEWED',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  ACCEPTED_RISK: 'ACCEPTED_RISK',
  RESOLVED: 'RESOLVED',
});

export const CONTROL_RUN_TRIGGER = Object.freeze({
  ON_DEMAND: 'ON_DEMAND',
  NEW_IMPORT: 'NEW_IMPORT',
  NEW_EVIDENCE: 'NEW_EVIDENCE',
  CASE_EVENT: 'CASE_EVENT',
  SCHEDULED_LOCAL: 'SCHEDULED_LOCAL',
  EVENT_SOURCE: 'EVENT_SOURCE',
});

const SEVERITY_RANK = Object.freeze({
  CRITICAL: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 2,
  INFORMATIONAL: 1,
});

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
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
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function requiredText(value, code) {
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  return text;
}

function normalizeIsoInstant(value, code) {
  const text = requiredText(value, code);
  const parsed = Date.parse(text.length === 10 ? `${text}T00:00:00.000Z` : text);

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed).toISOString();
}

function absMinor(value) {
  const amount = BigInt(value);

  return amount < 0n ? -amount : amount;
}

function normalizeEvidenceReference(reference) {
  if (!reference || typeof reference !== 'object') {
    return null;
  }

  const evidenceId = optionalText(reference.evidenceId);
  const sourceId = optionalText(reference.sourceId);
  const lineId = optionalText(reference.lineId);
  const exceptionId = optionalText(reference.exceptionId);
  const opportunityId = optionalText(reference.opportunityId);
  const caseId = optionalText(reference.caseId);

  if (!evidenceId && !sourceId && !lineId && !exceptionId && !opportunityId && !caseId) {
    return null;
  }

  return Object.freeze({
    evidenceId,
    sourceId,
    sourceSha256: optionalText(reference.sourceSha256),
    rowNumber: reference.rowNumber ?? null,
    lineId,
    exceptionId,
    opportunityId,
    caseId,
    integrityHashPresent:
      reference.integrityHashPresent === true || Boolean(reference.sourceSha256),
    authenticityVerified: reference.authenticityVerified === true,
  });
}

function normalizeEvidenceReferences(references) {
  return Object.freeze(
    safeArray(references).map(normalizeEvidenceReference).filter(Boolean),
  );
}

// A control finding is a deterministic signature over a control domain and a
// subject. The signature is what lets consecutive runs recognise the same
// underlying issue so NEW / PERSISTING / CHANGED / CLEARED can be computed.
function controlFinding({
  scope,
  domain,
  subjectType,
  subjectId,
  severity,
  supplierKey,
  currency,
  amountMinor,
  measureMinor,
  description,
  evidenceReferences,
  nextAction,
}) {
  const signature = [domain, subjectType, subjectId].join('::');
  const amount =
    currency && amountMinor !== undefined && amountMinor !== null
      ? moneySnapshot(amountMinor, currency)
      : null;

  return deepFreeze({
    findingId: stableRecoveryId('CTRLFIND', {
      scope,
      signature,
    }),
    signature,
    scope,
    domain,
    subjectType,
    subjectId,
    severity,
    supplierKey: optionalText(supplierKey),
    currency: optionalText(currency),
    amount,
    // measureMinor is the comparable magnitude used for CHANGED/IMPROVED
    // detection (absolute difference, open amount, age days * 1 etc.).
    measureMinor:
      measureMinor === undefined || measureMinor === null
        ? null
        : BigInt(measureMinor).toString(),
    description,
    evidenceReferences: normalizeEvidenceReferences(evidenceReferences),
    nextAction,
  });
}

function coverageFindings(scope, session) {
  const findings = [];

  for (const coverage of safeArray(session?.reconciliation?.coverage)) {
    if (coverage.state === 'PERFORMED') continue;

    findings.push(
      controlFinding({
        scope,
        domain: CONTROL_DOMAIN.RECONCILIATION_COVERAGE,
        subjectType: 'RECONCILIATION_LAYER',
        subjectId: coverage.layer,
        severity:
          coverage.state === 'NOT_PERFORMED'
            ? CONTROL_SEVERITY.HIGH
            : CONTROL_SEVERITY.MEDIUM,
        description:
          coverage.reason || `Layer ${coverage.layer} is ${coverage.state}.`,
        nextAction:
          'Import and map the missing source, or accept limited coverage in sign-off.',
      }),
    );
  }

  return findings;
}

function balanceFindings(scope, session) {
  const findings = [];

  for (const roll of safeArray(session?.reconciliation?.rollForwards)) {
    const stated = roll.closingBalance?.amountMinor;
    const calculated = roll.calculatedClosingBalance?.amountMinor;

    if (stated === undefined || stated === null || calculated === undefined || calculated === null) {
      continue;
    }

    const difference = BigInt(stated) - BigInt(calculated);

    if (difference === 0n) continue;

    const currency =
      optionalText(roll.currency) || optionalText(roll.closingBalance?.currency);

    findings.push(
      controlFinding({
        scope,
        domain: CONTROL_DOMAIN.BALANCE_INTEGRITY,
        subjectType: 'BALANCE_ROLL_FORWARD',
        subjectId: roll.rollForwardId,
        severity: CONTROL_SEVERITY.HIGH,
        supplierKey: roll.supplierKey,
        currency,
        amountMinor: difference,
        measureMinor: absMinor(difference),
        description:
          'Stated closing balance does not agree with the calculated roll-forward.',
        evidenceReferences: safeArray(roll.evidence),
        nextAction:
          'Investigate opening balance, period lines and statement closing balance.',
      }),
    );
  }

  return findings;
}

function opportunityDomain(opportunityType) {
  const type = String(opportunityType || '').toUpperCase();

  if (type.includes('DUPLICATE')) return CONTROL_DOMAIN.DUPLICATE_OBLIGATION;
  if (type.includes('CREDIT')) return CONTROL_DOMAIN.UNAPPLIED_CREDIT;
  if (type.includes('OVERBILLING')) return CONTROL_DOMAIN.OVERBILLING;
  if (type.includes('AGED')) return CONTROL_DOMAIN.AGED_UNRESOLVED;

  return CONTROL_DOMAIN.OVERBILLING;
}

function opportunityFindings(scope, session) {
  const findings = [];

  for (const opportunity of safeArray(session?.recoveryAnalysis?.opportunities)) {
    if (opportunity.includedInTotals !== true) continue;

    const amountMinor = opportunity.amount?.amountMinor;

    findings.push(
      controlFinding({
        scope,
        domain: opportunityDomain(opportunity.type),
        subjectType: 'RECOVERY_OPPORTUNITY',
        subjectId: opportunity.opportunityId,
        severity:
          opportunity.valueState === 'EVIDENCE_SUPPORTED_RECOVERABLE'
            ? CONTROL_SEVERITY.HIGH
            : CONTROL_SEVERITY.MEDIUM,
        supplierKey: opportunity.supplierKey,
        currency: opportunity.currency,
        amountMinor,
        measureMinor: amountMinor !== undefined ? absMinor(amountMinor) : null,
        description: `${opportunity.type} (${opportunity.valueState}).`,
        evidenceReferences: safeArray(opportunity.evidence),
        nextAction:
          'Confirm the opportunity, open or update a recovery case, and gather supplier evidence.',
      }),
    );
  }

  return findings;
}

function evidenceRequestFindings(scope, session) {
  const findings = [];

  for (const item of safeArray(session?.reviewQueue)) {
    if (item.reviewState !== 'EVIDENCE_REQUESTED') continue;

    findings.push(
      controlFinding({
        scope,
        domain: CONTROL_DOMAIN.EVIDENCE_REQUEST_OPEN,
        subjectType: item.subject?.subjectType || 'REVIEW_ITEM',
        subjectId: item.subject?.subjectId || item.queueItemId,
        severity: CONTROL_SEVERITY.MEDIUM,
        supplierKey: item.supplierKey,
        currency: item.currency,
        amountMinor: item.amount?.amountMinor,
        description: 'An evidence request remains open for this item.',
        evidenceReferences: safeArray(item.evidenceReferences),
        nextAction: 'Provide requested evidence or accept the coverage limitation.',
      }),
    );
  }

  return findings;
}

function caseProgressFindings(scope, cases) {
  const findings = [];

  for (const caseRecord of safeArray(cases)) {
    const projection = caseRecord.currentProjection || caseRecord;

    if (!projection?.isOpen) continue;

    const requested = projection.caseFinancialTruth?.requestedFromSupplier;
    const dueAt = projection.dueAt;
    const stalled =
      projection.movementFlags?.hasFormalRequest === true &&
      projection.movementFlags?.hasSupplierAcceptance !== true &&
      projection.movementFlags?.hasBankRecovery !== true;

    findings.push(
      controlFinding({
        scope,
        domain: CONTROL_DOMAIN.RECOVERY_CASE_PROGRESS,
        subjectType: 'FINANCIAL_RECOVERY_CASE',
        subjectId: projection.caseId,
        severity: stalled ? CONTROL_SEVERITY.HIGH : CONTROL_SEVERITY.LOW,
        supplierKey: projection.supplierKey,
        currency: projection.currency,
        amountMinor: requested?.amountMinor,
        measureMinor: requested?.amountMinor ? absMinor(requested.amountMinor) : null,
        description: stalled
          ? 'A recovery request has no recorded supplier acceptance or bank recovery.'
          : `Recovery case is open in status ${projection.status}.`,
        evidenceReferences: [{ caseId: projection.caseId }],
        nextAction: dueAt
          ? `Follow up before ${dueAt}.`
          : 'Set a due date and follow up with the supplier.',
      }),
    );
  }

  return findings;
}

function evaluateControls({ scope, session, cases }) {
  return [
    ...coverageFindings(scope, session),
    ...balanceFindings(scope, session),
    ...opportunityFindings(scope, session),
    ...evidenceRequestFindings(scope, session),
    ...caseProgressFindings(scope, cases),
  ];
}

function indexBySignature(findings) {
  const map = new Map();

  for (const finding of findings) {
    map.set(finding.signature, finding);
  }

  return map;
}

function reviewStateBySignature(priorRun) {
  const map = new Map();

  for (const result of safeArray(priorRun?.results)) {
    map.set(result.finding.signature, result.reviewState);
  }

  return map;
}

function measureChanged(previous, current) {
  const previousMeasure =
    previous.measureMinor === null ? null : BigInt(previous.measureMinor);
  const currentMeasure =
    current.measureMinor === null ? null : BigInt(current.measureMinor);

  if (previousMeasure === null || currentMeasure === null) {
    return {
      changed:
        previous.severity !== current.severity ||
        previous.description !== current.description,
      improved: false,
      deltaMinor: null,
    };
  }

  const delta = currentMeasure - previousMeasure;

  return {
    changed: delta !== 0n || previous.severity !== current.severity,
    improved: delta < 0n,
    deltaMinor: delta.toString(),
  };
}

function classifyFinding({ current, previous, carriedReviewState }) {
  if (!previous) {
    return {
      state: CONTROL_FINDING_STATE.NEW,
      deltaMinor: null,
      reviewState: CONTROL_REVIEW_STATE.UNREVIEWED,
    };
  }

  const { changed, improved, deltaMinor } = measureChanged(previous, current);
  // A reviewed suppression is preserved across runs unless the measure changes
  // materially, in which case it reverts to requiring review.
  const reviewedTerminal =
    carriedReviewState === CONTROL_REVIEW_STATE.ACCEPTED_RISK ||
    carriedReviewState === CONTROL_REVIEW_STATE.RESOLVED;

  if (!changed) {
    return {
      state: reviewedTerminal
        ? CONTROL_FINDING_STATE.SUPPRESSED_REVIEWED
        : CONTROL_FINDING_STATE.PERSISTING,
      deltaMinor,
      reviewState: carriedReviewState || CONTROL_REVIEW_STATE.UNREVIEWED,
    };
  }

  return {
    state: improved ? CONTROL_FINDING_STATE.IMPROVED : CONTROL_FINDING_STATE.CHANGED,
    deltaMinor,
    // Material change re-opens review even if previously accepted.
    reviewState: reviewedTerminal
      ? CONTROL_REVIEW_STATE.UNDER_REVIEW
      : carriedReviewState || CONTROL_REVIEW_STATE.UNREVIEWED,
  };
}

function controlResult({ finding, state, deltaMinor, reviewState }) {
  return deepFreeze({
    controlResultId: stableRecoveryId('CTRLRESULT', {
      scope: finding.scope,
      signature: finding.signature,
      state,
      measureMinor: finding.measureMinor,
    }),
    finding,
    findingState: state,
    deltaMinor,
    reviewState,
  });
}

// Runs one control pass. Append-only: returns a new run record; the prior run is
// never mutated. Change detection is relative to priorRun.
export function runContinuousControlPass({
  scope,
  session,
  cases = [],
  priorRun = null,
  trigger = CONTROL_RUN_TRIGGER.ON_DEMAND,
  occurredAt,
  integrationDependencies = null,
  triggerReference = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  if (!session?.sessionId) {
    fail('ERR_CONTROL_PASS_SESSION_REQUIRED');
  }

  assertScopeIsolation(normalizedScope, session.scope, `session ${session.sessionId}`);

  for (const caseRecord of safeArray(cases)) {
    assertScopeIsolation(
      normalizedScope,
      caseRecord.scope,
      `recovery case ${caseRecord.caseId}`,
    );
  }

  if (priorRun) {
    assertScopeIsolation(normalizedScope, priorRun.scope, `prior control run ${priorRun.controlRunId}`);
  }

  const normalizedOccurredAt = normalizeIsoInstant(
    occurredAt,
    'ERR_CONTROL_PASS_OCCURRED_AT_REQUIRED_OR_INVALID',
  );
  const integrationReport = integrationDependencies
    ? validateIntegrationDependencies(integrationDependencies)
    : null;
  const eventDriven = integrationReport?.eventSourceAvailable === true;
  const effectiveTrigger =
    trigger === CONTROL_RUN_TRIGGER.EVENT_SOURCE && !eventDriven
      ? CONTROL_RUN_TRIGGER.ON_DEMAND
      : trigger;

  const currentFindings = evaluateControls({
    scope: normalizedScope,
    session,
    cases,
  });
  const currentIndex = indexBySignature(currentFindings);
  const priorIndex = indexBySignature(
    safeArray(priorRun?.results).map((result) => result.finding),
  );
  const carriedReview = reviewStateBySignature(priorRun);

  const results = currentFindings.map((finding) => {
    const previous = priorIndex.get(finding.signature) || null;
    const classification = classifyFinding({
      current: finding,
      previous,
      carriedReviewState: carriedReview.get(finding.signature),
    });

    return controlResult({
      finding,
      state: classification.state,
      deltaMinor: classification.deltaMinor,
      reviewState: classification.reviewState,
    });
  });

  // Cleared findings: present in prior run, absent now.
  const clearedResults = [];

  for (const [signature, previousFinding] of priorIndex.entries()) {
    if (currentIndex.has(signature)) continue;

    clearedResults.push(
      controlResult({
        finding: previousFinding,
        state: CONTROL_FINDING_STATE.CLEARED,
        deltaMinor: null,
        reviewState: carriedReview.get(signature) || CONTROL_REVIEW_STATE.RESOLVED,
      }),
    );
  }

  const allResults = [...results, ...clearedResults].sort((left, right) => {
    const severityOrder =
      (SEVERITY_RANK[right.finding.severity] || 0) -
      (SEVERITY_RANK[left.finding.severity] || 0);

    return severityOrder !== 0
      ? severityOrder
      : left.finding.signature.localeCompare(right.finding.signature);
  });

  const stateCounts = allResults.reduce((counts, result) => {
    counts[result.findingState] = (counts[result.findingState] || 0) + 1;

    return counts;
  }, {});

  const controlRunId = stableRecoveryId('CTRLRUN', {
    scope: normalizedScope,
    sessionId: session.sessionId,
    occurredAt: normalizedOccurredAt,
    priorRunId: priorRun?.controlRunId || null,
    signatures: allResults.map((result) => result.finding.signature).sort(),
  });

  return deepFreeze({
    controlRunId,
    schemaVersion: '1.0.0',
    scope: normalizedScope,
    sessionId: session.sessionId,
    periodId: session.periodId || null,
    asOfDate: session.asOfDate || null,
    occurredAt: normalizedOccurredAt,
    trigger: effectiveTrigger,
    triggerReference: optionalText(triggerReference),
    priorRunId: priorRun?.controlRunId || null,
    monitoringMode: eventDriven
      ? 'EVENT_DRIVEN_REAL_SOURCE'
      : 'RUN_ON_DEMAND_NO_REAL_TIME_CLAIM',
    integrationReport,
    results: Object.freeze(allResults),
    stateCounts: deepFreeze(stateCounts),
    openHighSeverityCount: allResults.filter(
      (result) =>
        result.findingState !== CONTROL_FINDING_STATE.CLEARED &&
        result.findingState !== CONTROL_FINDING_STATE.SUPPRESSED_REVIEWED &&
        (result.finding.severity === CONTROL_SEVERITY.CRITICAL ||
          result.finding.severity === CONTROL_SEVERITY.HIGH),
    ).length,
    newFindingCount: stateCounts[CONTROL_FINDING_STATE.NEW] || 0,
    changedFindingCount: stateCounts[CONTROL_FINDING_STATE.CHANGED] || 0,
    clearedFindingCount: stateCounts[CONTROL_FINDING_STATE.CLEARED] || 0,
    limitations: Object.freeze([
      eventDriven
        ? 'An event source is connected; runs may be triggered by arriving imports or evidence.'
        : 'No real event source is connected. This engine is run on demand and does not provide real-time monitoring.',
      'Control runs are append-only; change is expressed as later runs with deltas, never by editing a prior run.',
      'No external payment, ERP mutation or bank action occurs in a control pass.',
      'Findings link to evidence; a hash proves integrity, not source authenticity.',
    ]),
  });
}

// Append-only control history: a strictly ordered sequence of runs for one scope
// and session line. Validates ordering and scope on ingest.
export function appendControlRun({ history = [], run } = {}) {
  if (!run?.controlRunId) {
    fail('ERR_CONTROL_HISTORY_RUN_REQUIRED');
  }

  const runs = safeArray(history);
  const previous = runs[runs.length - 1] || null;

  if (previous) {
    assertScopeIsolation(previous.scope, run.scope, `control run ${run.controlRunId}`);

    if (run.priorRunId && run.priorRunId !== previous.controlRunId) {
      fail(
        'ERR_CONTROL_HISTORY_PRIOR_RUN_MISMATCH',
        `${run.priorRunId} != ${previous.controlRunId}`,
      );
    }

    if (Date.parse(run.occurredAt) < Date.parse(previous.occurredAt)) {
      fail('ERR_CONTROL_HISTORY_RUN_OUT_OF_ORDER', run.occurredAt);
    }
  }

  if (runs.some((existing) => existing.controlRunId === run.controlRunId)) {
    fail('ERR_CONTROL_HISTORY_DUPLICATE_RUN', run.controlRunId);
  }

  return Object.freeze({
    history: Object.freeze([...runs, run]),
    appended: run,
  });
}

// Recurring exception and supplier pattern tracking across the append-only
// history. A signature that appears in multiple runs is recurring; recurrence is
// summarised per supplier and per domain with the first/last seen run and the
// number of runs in which it was present.
export function summarizeRecurringControls({ scope, history = [] } = {}) {
  const normalizedScope = normalizeScope(scope);
  const runs = safeArray(history);
  const occurrence = new Map();

  runs.forEach((run, runIndex) => {
    assertScopeIsolation(normalizedScope, run.scope, `control run ${run.controlRunId}`);

    for (const result of safeArray(run.results)) {
      if (result.findingState === CONTROL_FINDING_STATE.CLEARED) continue;

      const key = result.finding.signature;

      if (!occurrence.has(key)) {
        occurrence.set(key, {
          signature: key,
          domain: result.finding.domain,
          supplierKey: result.finding.supplierKey,
          currency: result.finding.currency,
          runIndexes: [],
          firstRunId: run.controlRunId,
          firstSeenAt: run.occurredAt,
          lastRunId: run.controlRunId,
          lastSeenAt: run.occurredAt,
          severities: new Set(),
          lastDescription: result.finding.description,
        });
      }

      const entry = occurrence.get(key);

      entry.runIndexes.push(runIndex);
      entry.lastRunId = run.controlRunId;
      entry.lastSeenAt = run.occurredAt;
      entry.severities.add(result.finding.severity);
      entry.lastDescription = result.finding.description;
    }
  });

  const recurring = [...occurrence.values()]
    .map((entry) =>
      deepFreeze({
        signature: entry.signature,
        domain: entry.domain,
        supplierKey: entry.supplierKey,
        currency: entry.currency,
        runCount: entry.runIndexes.length,
        recurring: entry.runIndexes.length >= 2,
        firstRunId: entry.firstRunId,
        firstSeenAt: entry.firstSeenAt,
        lastRunId: entry.lastRunId,
        lastSeenAt: entry.lastSeenAt,
        severities: Object.freeze([...entry.severities].sort()),
        lastDescription: entry.lastDescription,
      }),
    )
    .filter((entry) => entry.recurring)
    .sort((left, right) => right.runCount - left.runCount);

  const bySupplier = new Map();

  for (const entry of recurring) {
    const key = entry.supplierKey || 'UNASSIGNED_SUPPLIER';

    if (!bySupplier.has(key)) {
      bySupplier.set(key, {
        supplierKey: entry.supplierKey,
        recurringSignatureCount: 0,
        domains: new Set(),
        maxRunCount: 0,
      });
    }

    const supplier = bySupplier.get(key);

    supplier.recurringSignatureCount += 1;
    supplier.domains.add(entry.domain);
    supplier.maxRunCount = Math.max(supplier.maxRunCount, entry.runCount);
  }

  return deepFreeze({
    recurringSummaryId: stableRecoveryId('CTRLRECUR', {
      scope: normalizedScope,
      runIds: runs.map((run) => run.controlRunId),
    }),
    scope: normalizedScope,
    runCount: runs.length,
    recurringControls: Object.freeze(recurring),
    supplierPatterns: Object.freeze(
      [...bySupplier.values()]
        .map((supplier) =>
          deepFreeze({
            supplierKey: supplier.supplierKey,
            recurringSignatureCount: supplier.recurringSignatureCount,
            domains: Object.freeze([...supplier.domains].sort()),
            maxRunCount: supplier.maxRunCount,
          }),
        )
        .sort(
          (left, right) =>
            right.recurringSignatureCount - left.recurringSignatureCount,
        ),
    ),
    limitations: Object.freeze([
      'Recurrence is measured only across the runs supplied in this scope history.',
      'A recurring discrepancy is a pattern to review, not an assertion of supplier intent.',
    ]),
  });
}

// Records a human review decision on a control finding, producing the updated
// review state to carry into the next run. This does not mutate the run (runs
// are append-only); the caller stores the returned decision and feeds the latest
// decisions back via the run it builds on.
export function decideControlFindingReview({
  scope,
  run,
  signature,
  reviewState,
  actor,
  occurredAt,
  rationale,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, run?.scope, `control run ${run?.controlRunId}`);

  if (!Object.values(CONTROL_REVIEW_STATE).includes(reviewState)) {
    fail('ERR_CONTROL_REVIEW_STATE_INVALID', reviewState);
  }

  const result = safeArray(run?.results).find(
    (candidate) => candidate.finding.signature === signature,
  );

  if (!result) {
    fail('ERR_CONTROL_FINDING_NOT_IN_RUN', signature);
  }

  return deepFreeze({
    controlReviewDecisionId: stableRecoveryId('CTRLREVIEW', {
      scope: normalizedScope,
      controlRunId: run.controlRunId,
      signature,
      reviewState,
      occurredAt,
    }),
    scope: normalizedScope,
    controlRunId: run.controlRunId,
    signature,
    previousReviewState: result.reviewState,
    reviewState,
    actorPrincipalId: requiredText(
      actor?.principalId,
      'ERR_CONTROL_REVIEW_ACTOR_REQUIRED',
    ),
    occurredAt: normalizeIsoInstant(
      occurredAt,
      'ERR_CONTROL_REVIEW_OCCURRED_AT_REQUIRED_OR_INVALID',
    ),
    rationale: requiredText(rationale, 'ERR_CONTROL_REVIEW_RATIONALE_REQUIRED'),
    effect:
      'LOCAL_REVIEW_STATE_ONLY_NO_EXTERNAL_ACTION',
  });
}

// Builds human-governed ActionCenter DRAFTS for the highest-severity open control
// findings. Drafts only; submission goes through the isolated adapter elsewhere.
export function buildControlActionDrafts({ scope, run, maxDrafts = 25 } = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, run?.scope, `control run ${run?.controlRunId}`);

  const drafts = safeArray(run?.results)
    .filter(
      (result) =>
        result.findingState !== CONTROL_FINDING_STATE.CLEARED &&
        result.findingState !== CONTROL_FINDING_STATE.SUPPRESSED_REVIEWED &&
        result.reviewState === CONTROL_REVIEW_STATE.UNREVIEWED &&
        (result.finding.severity === CONTROL_SEVERITY.CRITICAL ||
          result.finding.severity === CONTROL_SEVERITY.HIGH),
    )
    .slice(0, Math.max(0, maxDrafts))
    .map((result) =>
      deepFreeze({
        actionDraftId: stableRecoveryId('CTRLACTION', {
          scope: normalizedScope,
          controlRunId: run.controlRunId,
          signature: result.finding.signature,
        }),
        scope: normalizedScope,
        controlRunId: run.controlRunId,
        subjectType: 'CONTINUOUS_CONTROL_FINDING',
        subjectId: result.finding.signature,
        domain: result.finding.domain,
        severity: result.finding.severity,
        supplierKey: result.finding.supplierKey,
        amount: result.finding.amount,
        title: `Review control finding: ${result.finding.domain}`,
        description: result.finding.description,
        nextAction: result.finding.nextAction,
        findingState: result.findingState,
        actionCenterEffect:
          'DRAFT_ONLY_REQUIRES_TRUSTED_ACTION_CENTER_ADAPTER',
        limitations: Object.freeze([
          'This is a local task draft, not a persisted task unless a trusted adapter accepts it.',
          'No payment, ERP mutation or supplier communication is executed.',
        ]),
      }),
    );

  return Object.freeze(drafts);
}

// Convenience orchestration: validate dependencies, run a pass, append to
// history, summarise recurrence and produce action drafts in one call.
export function evaluateContinuousControl({
  scope,
  session,
  cases = [],
  history = [],
  trigger = CONTROL_RUN_TRIGGER.ON_DEMAND,
  occurredAt,
  integrationDependencies = null,
  triggerReference = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const runs = safeArray(history);
  const priorRun = runs[runs.length - 1] || null;
  const run = runContinuousControlPass({
    scope: normalizedScope,
    session,
    cases,
    priorRun,
    trigger,
    occurredAt,
    integrationDependencies,
    triggerReference,
  });
  const appended = appendControlRun({ history: runs, run });
  const recurrence = summarizeRecurringControls({
    scope: normalizedScope,
    history: appended.history,
  });
  const actionDrafts = buildControlActionDrafts({ scope: normalizedScope, run });

  return deepFreeze({
    run,
    history: appended.history,
    recurrence,
    actionDrafts,
    integrationReport: run.integrationReport,
    limitations: run.limitations,
  });
}
