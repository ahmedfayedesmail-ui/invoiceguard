// InvoiceGuard AI & Grounded Intelligence Layer
// Zero-egress local deterministic natural-language Q&A synthesizer over verified workspace telemetry.
// External LLM transmission is disabled by default (`EXTERNAL_AI_DISABLED_BY_DEFAULT`),
// and AI output is never allowed to stand in for deterministic calculation facts.

import { assertExternalAiAuthorized } from '../platform/contracts.js';

export const EXTERNAL_MODEL_PROVIDER_CONTRACT = Object.freeze({
  contractName: 'ExternalModelProviderContractV1',
  status: 'DESIGNED_NOT_IMPLEMENTED',
  privacyGuarantee: 'Requires explicit tenantContext.externalAiAuthorized === true and stripped/minimized context envelope.',
  forbiddenCapabilities: ['COMPUTING_MONETARY_AMOUNTS', 'OVERRIDING_LEGAL_RULE_PACKS', 'MUTATING_REALIZED_CASH_STATES'],
});

export function prepareExternalAiEnvelope(tenantContext, workspaceResult) {
  assertExternalAiAuthorized(tenantContext);
  return {
    tenantId: tenantContext.tenantId,
    jurisdiction: tenantContext.jurisdiction,
    totalsByCurrency: workspaceResult.financialIntelligence.rollup.byCurrency,
    topDecisions: (workspaceResult.decisions || []).slice(0, 5).map((d) => ({
      decisionId: d.decisionId,
      title: d.title,
      expectedImpactFormatted: d.expectedImpactFormatted,
      confidence: d.confidence,
    })),
    warning: 'External payload stripped of row-level PII unless customer explicitly enables raw evidence upload.',
  };
}

export function askGroundedCopilot(question, workspaceResult) {
  const q = String(question ?? '').trim().toLowerCase();
  const fi = workspaceResult?.financialIntelligence;
  const pi = workspaceResult?.processIntelligence;
  const dq = workspaceResult?.dataQuality;
  const decisions = workspaceResult?.decisions ?? [];

  if (!fi || !pi) {
    return buildResponse(
      'No dataset has been analyzed yet. Load local files or run the synthetic demo scenario first.',
      [],
      [],
      ['Run workspace normalization and discovery before asking questions.'],
      'LOW'
    );
  }

  const currencyRows = fi.rollup?.byCurrency ?? [];
  const allFindings = fi.findings ?? [];

  if (/bottleneck|slow|delay|wait|rework|loop/.test(q)) {
    const p2pTop = pi.p2p?.bottlenecks?.[0];
    const o2cTop = pi.o2c?.bottlenecks?.[0];
    const picked = (p2pTop?.bottleneckScore ?? 0) >= (o2cTop?.bottleneckScore ?? 0) ? p2pTop : o2cTop;
    const rework = pi.p2p?.reworkSummary ?? pi.o2c?.reworkSummary;
    const driver = (pi.rootCauses || []).flatMap((r) => r.drivers || [])[0];

    const answer = picked
      ? `The largest process constraint is "${picked.fromLabel} -> ${picked.toLabel}" across ${picked.affectedObjectCount} object(s), accumulating ${picked.totalWaitHours} total waiting hours (median ${picked.medianWaitHours}h; affected money: ${picked.affectedMoney[0]?.formatted || 'N/A'}).${rework ? ` Rework touches occurred in ${rework.reworkCaseCount} case(s) (${rework.estimatedManualHoursSpent} est. staff hours).` : ''}${driver ? ` Top concentration driver: ${driver.dimension}="${driver.segmentValue}" (${driver.liftRatio}x baseline rate).` : ''}`
      : 'No material transition delays or rework loops were detected across the analyzed timestamps.';

    return buildResponse(
      answer,
      picked ? [`Edge ${picked.edgeKey}`, ...(picked.sampleEventPairs || []).map((p) => p.objectId)] : [],
      picked ? [`Total wait hours = ${picked.totalWaitHours}h; P90 wait = ${picked.p90WaitHours}h`] : [],
      rework ? ['Rework hours rely on configured minutes-per-touch assumption unless task timestamps exist.'] : [],
      picked ? 'HIGH_DETERMINISTIC' : 'MEDIUM'
    );
  }

  if (/spanish|spain|ley|interest|entitlement|late payment|40/.test(q)) {
    const esFindings = allFindings.filter((f) => f.findingType.startsWith('ES_LEY3_'));
    const verified = esFindings.filter((f) => f.financialState === 'VERIFIED_VALUE');
    const review = esFindings.filter((f) => f.financialState !== 'VERIFIED_VALUE');
    const esMeta = fi.esEntitlementMeta || {};
    const blockers = esMeta.blockingDecisions || [];
    const legalNotice = esMeta.isLegallyCleared
      ? 'All required Spanish counsel sign-offs (DEC-01..DEC-11) are recorded on this workspace; human approval is still required before external claim submission.'
      : `Legal sign-off status is ${esMeta.legalSignOffStatus || 'BLOCKED_PENDING_LEGAL_DECISION'} (${blockers.join(', ') || 'DEC-01..DEC-11'} unresolved); external claim submission is blocked until signed counsel records clear all blocking decisions.`;

    const answer = esFindings.length
      ? `Found ${esFindings.length} Spanish Ley 3/2004 findings (${verified.length} in VERIFIED_VALUE, ${review.length} held in CANDIDATE_OPPORTUNITY / review). ${legalNotice}`
      : 'No qualifying Spanish Ley 3/2004 late-payment findings are present in this dataset.';

    return buildResponse(
      answer,
      esFindings.map((f) => `${f.findingId} [${f.evidence?.evidenceHash?.slice(0, 10) || 'no-hash'}]`),
      ['Ley 3/2004 BOE semi-annual statutory intervals + EUR 40.00 fixed indemnity per invoice under provisional conventions'],
      esMeta.isLegallyCleared
        ? ['Human review and approval in Action Center still required before claim dispatch.']
        : [`Unresolved blocking decisions (${blockers.join(', ') || 'DEC-01..DEC-11'}) keep statutory findings capped below VERIFIED_VALUE and block Action Center approval.`],
      'HIGH_DETERMINISTIC',
      true
    );
  }

  if (/save|prevent|hold|duplicate|leak|risk|action|next|priority/.test(q)) {
    const top = decisions.slice(0, 3);
    const lines = top.map(
      (d, idx) => `${idx + 1}. [${d.urgency}] ${d.title} -> ${d.expectedImpactFormatted} (${d.recommendedAction})`
    );
    return buildResponse(
      top.length ? `Top recommended actions right now:\n${lines.join('\n')}` : 'No high-priority financial interventions pending.',
      top.map((d) => `${d.decisionId} (${d.evidenceHash ? `sha256:${d.evidenceHash.slice(0, 10)}` : 'process-metric'})`),
      top.map((d) => `${d.title}: ${d.expectedImpactFormatted}`),
      ['Human approval is mandatory in Action Center before issuing holds or claims.'],
      'HIGH_DETERMINISTIC',
      true
    );
  }

  // Default executive overview answer
  const moneySummary = currencyRows.length
    ? currencyRows
        .map(
          (c) =>
            `${c.currency}: Verified=${c.verifiedValueFormatted} | Candidate Review=${c.candidateOpportunityFormatted} | Est. Exposure=${c.estimatedExposureFormatted} | Confirmed Realized=${c.realizedOrPreventedFormatted}`
        )
        .join('; ')
    : 'No financial amounts computed.';

  return buildResponse(
    `Evaluated ${dq?.graphSummary?.totalObjects ?? 0} business objects and ${dq?.graphSummary?.totalEvents ?? 0} lifecycle events. Separated financial picture: ${moneySummary}. Declarative conformance stands at ${pi.conformance?.overallConformancePct ?? 100}%. Highest-priority next step: ${decisions[0]?.title || 'None'}.`,
    decisions.slice(0, 5).map((d) => d.decisionId),
    [`${allFindings.length} total findings across ${Object.keys(fi.rollup?.byEngine || {}).length} active financial engine(s)`],
    dq?.ambiguousCorrelationsCount
      ? [`${dq.ambiguousCorrelationsCount} ambiguous cash correlation(s) quarantined for human allocation review.`]
      : [],
    'HIGH_DETERMINISTIC'
  );
}

function buildResponse(
  directAnswer,
  retrievedFacts,
  deterministicCalculations,
  missingOrUncertainty,
  confidence,
  humanConfirmationRequired = true
) {
  return {
    providerMode: 'LOCAL_DETERMINISTIC_COPILOT_ZERO_EGRESS',
    externalTransmissionOccurred: false,
    directAnswer,
    retrievedFacts,
    deterministicCalculations,
    modelHypotheses: [
      'Process improvement impact estimates assume non-linear downstream capacity constraints do not immediately shift elsewhere.',
    ],
    confidenceAndUncertainty: confidence,
    missingEvidence: missingOrUncertainty,
    humanConfirmationRequired,
  };
}
