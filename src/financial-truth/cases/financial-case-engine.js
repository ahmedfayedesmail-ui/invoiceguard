// InvoiceGuard Financial Truth — Connected Financial Case Engine & Lifecycle Governance Registry
// Groups related leakage findings into coherent economic investigations answering all 7 CFO questions,
// prevents overlapping-rule exposure double counting via obligation-anchor deduplication,
// and enforces non-accusatory case review lifecycles.

import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import { assertTenantIsolation, CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../../platform/contracts.js';
import {
  addMoneyMinorToMap,
  FINANCIAL_CASE_STATUS,
  FINDING_SEVERITY,
  TRUTH_EDGE_TYPE,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';

const SEVERITY_RANK = Object.freeze({ CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 });
const CONFIDENCE_RANK = Object.freeze({
  [CONFIDENCE_LEVEL.HIGH_DETERMINISTIC]: 4,
  [CONFIDENCE_LEVEL.MEDIUM_CORRELATED]: 3,
  [CONFIDENCE_LEVEL.LOW_HEURISTIC]: 2,
  [CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW]: 1,
});

function serializeExposureMap(map) {
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([currency, amountMinor]) => ({
      currency,
      amountMinor: amountMinor.toString(),
      formatted: formatMinorWithCurrency(amountMinor, currency),
    }));
}

/**
 * Union-Find clustering across findings that share economic transactions, duplicate pairs,
 * obligation anchors, or critical vendor IBAN alerts.
 */
function clusterFindingsIntoCases(truthGraph, findings = []) {
  const n = findings.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Build union keys per finding
  const indexByKey = new Map();
  for (let i = 0; i < n; i++) {
    const f = findings[i];
    const keys = [];
    if (f.economicTransactionId) keys.push(`TX:${f.economicTransactionId}`);
    if (f.obligationAnchorId && !String(f.obligationAnchorId).startsWith('PRC-')) {
      keys.push(`ANC:${f.obligationAnchorId}`);
    }
    for (const nid of f.relatedNodeIds || []) {
      if (String(nid).startsWith('INV:') || String(nid).startsWith('PTX:') || String(nid).startsWith('BSTMT:')) {
        keys.push(`NODE:${nid}`);
      }
      // Propagate across duplicate edges
      for (const e of truthGraph.getNeighbors(nid, TRUTH_EDGE_TYPE.POTENTIAL_DUPLICATE_OF)) {
        keys.push(`DUPEDGE:${e.edge.edgeId}`);
      }
    }
    for (const k of keys) {
      if (indexByKey.has(k)) {
        union(i, indexByKey.get(k));
      } else {
        indexByKey.set(k, i);
      }
    }
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(findings[i]);
  }
  return [...groups.values()];
}

export class FinancialCaseRegistry {
  #cases = new Map();
  #tenantId;
  #legalEntityId;
  #clientWorkspaceId;

  constructor({ tenantId, legalEntityId = null, clientWorkspaceId = null } = {}) {
    this.#tenantId = String(tenantId || '');
    this.#legalEntityId = legalEntityId ? String(legalEntityId) : null;
    this.#clientWorkspaceId = clientWorkspaceId ? String(clientWorkspaceId) : null;
  }

  ingestCases(cases = []) {
    for (const c of cases) {
      if (this.#tenantId) assertTenantIsolation(this.#tenantId, c.tenantId || this.#tenantId, `case:${c.caseId}`);
      this.#cases.set(c.caseId, {
        ...c,
        transitionHistory: [...(c.transitionHistory || [])],
      });
    }
    return this.listCases();
  }

  getCase(caseId) {
    const c = this.#cases.get(String(caseId));
    if (!c) return null;
    return Object.freeze({
      ...c,
      transitionHistory: Object.freeze(c.transitionHistory.map((h) => Object.freeze({ ...h }))),
    });
  }

  listCases() {
    return [...this.#cases.values()].map((c) =>
      Object.freeze({
        ...c,
        transitionHistory: Object.freeze(c.transitionHistory.map((h) => Object.freeze({ ...h }))),
      })
    );
  }

  transitionCaseStatus(caseId, {
    targetStatus,
    actorName,
    actorRole = 'FINANCE_CONTROLLER',
    rationale = '',
    supportingEvidenceRef = null,
    timestamp = new Date().toISOString(),
  } = {}) {
    const c = this.#cases.get(String(caseId));
    if (!c) {
      const err = new Error(`ERR_UNKNOWN_FINANCIAL_CASE("${caseId}")`);
      err.code = 'ERR_UNKNOWN_FINANCIAL_CASE';
      throw err;
    }
    if (String(targetStatus).toUpperCase().includes('FRAUD')) {
      const err = new Error('ERR_ACCUSATORY_CASE_VERDICT_FORBIDDEN: Forensic cases cannot assert confirmed fraud.');
      err.code = 'ERR_ACCUSATORY_CASE_VERDICT_FORBIDDEN';
      throw err;
    }
    if (!Object.values(FINANCIAL_CASE_STATUS).includes(targetStatus)) {
      const err = new Error(`ERR_INVALID_FINANCIAL_CASE_STATUS("${targetStatus}")`);
      err.code = 'ERR_INVALID_FINANCIAL_CASE_STATUS';
      throw err;
    }
    if (!actorName || !String(actorName).trim()) {
      const err = new Error('ERR_CASE_REVIEWER_IDENTITY_REQUIRED');
      err.code = 'ERR_CASE_REVIEWER_IDENTITY_REQUIRED';
      throw err;
    }
    if (
      targetStatus === FINANCIAL_CASE_STATUS.RESOLVED_WITH_SUPPORTING_EVIDENCE &&
      (!supportingEvidenceRef || !String(supportingEvidenceRef).trim())
    ) {
      const err = new Error(
        'ERR_SUPPORTING_EVIDENCE_REF_REQUIRED: Closing case as RESOLVED_WITH_SUPPORTING_EVIDENCE requires supportingEvidenceRef.'
      );
      err.code = 'ERR_SUPPORTING_EVIDENCE_REF_REQUIRED';
      throw err;
    }

    const prevStatus = c.status;
    c.status = targetStatus;
    c.lastReviewedBy = String(actorName).trim();
    c.lastReviewedAt = timestamp;
    if (supportingEvidenceRef) c.supportingEvidenceRef = String(supportingEvidenceRef).trim();

    c.transitionHistory.push({
      ts: timestamp,
      fromStatus: prevStatus,
      toStatus: targetStatus,
      actorName: String(actorName).trim(),
      actorRole: String(actorRole).trim(),
      rationale: String(rationale || '').trim() || `Transitioned ${prevStatus} -> ${targetStatus}`,
      supportingEvidenceRef: supportingEvidenceRef ? String(supportingEvidenceRef).trim() : null,
    });

    return this.getCase(caseId);
  }
}

export function buildFinancialCases({
  truthGraph,
  findings = [],
  tenantContext,
  clientWorkspaceId = null,
  registry = null,
} = {}) {
  const clusters = clusterFindingsIntoCases(truthGraph, findings);
  const cases = [];

  for (let idx = 0; idx < clusters.length; idx++) {
    const group = clusters[idx];
    const caseId = `CASE-FTG-${String(idx + 1).padStart(4, '0')}`;

    const topFinding = [...group].sort((a, b) => {
      const sd = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
      if (sd !== 0) return sd;
      return (BigInt(b.exposure.amountMinor || '0') > BigInt(a.exposure.amountMinor || '0') ? 1 : -1);
    })[0];

    const families = [...new Set(group.map((f) => f.detectionFamily))];
    const detectorIds = [...new Set(group.map((f) => f.detectorId))];
    const allNodeIds = [...new Set(group.flatMap((f) => f.relatedNodeIds || []))];
    const txIds = [...new Set(group.map((f) => f.economicTransactionId).filter(Boolean))];
    const txDetails = txIds.map((tid) => truthGraph.economicTransactions.get(tid)).filter(Boolean);
    const missingNotes = [...new Set(group.flatMap((f) => f.dataCoverageLimitations || []))];

    // Obligation-level deduplicated exposure calculation (never double count overlapping alerts on same obligation)
    const maxByAnchorCur = new Map(); // `${currency}::${anchor}` -> { currency, amountMinor, valueCategory, detectorId }
    const grossRawSumByCur = new Map();

    for (const f of group) {
      if (!f.exposure.isCalculable || !f.exposure.currency || !f.exposure.amountMinor) continue;
      const cur = f.exposure.currency;
      const amt = BigInt(f.exposure.amountMinor);
      addMoneyMinorToMap(grossRawSumByCur, cur, amt);

      const anchorKey = `${cur}::${f.obligationAnchorId || f.findingId}`;
      const existing = maxByAnchorCur.get(anchorKey);
      const isOverpay = f.exposure.valueCategory === TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT;
      if (
        !existing ||
        amt > existing.amountMinor ||
        (amt === existing.amountMinor && isOverpay && existing.valueCategory !== TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT)
      ) {
        maxByAnchorCur.set(anchorKey, {
          currency: cur,
          amountMinor: amt,
          valueCategory: f.exposure.valueCategory,
          detectorId: f.detectorId,
          obligationAnchorId: f.obligationAnchorId,
        });
      }
    }

    const potExposureMap = new Map();
    const overpayMap = new Map();
    const calculationLines = [];
    for (const entry of maxByAnchorCur.values()) {
      if (entry.valueCategory === TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT) {
        addMoneyMinorToMap(overpayMap, entry.currency, entry.amountMinor);
      } else {
        addMoneyMinorToMap(potExposureMap, entry.currency, entry.amountMinor);
      }
      calculationLines.push({
        obligationAnchorId: entry.obligationAnchorId,
        governingDetectorId: entry.detectorId,
        currency: entry.currency,
        amountMinor: entry.amountMinor.toString(),
        formatted: formatMinorWithCurrency(entry.amountMinor, entry.currency),
        valueCategory: entry.valueCategory,
      });
    }

    const lowestConf = [...group].sort((a, b) => (CONFIDENCE_RANK[a.confidence] ?? 0) - (CONFIDENCE_RANK[b.confidence] ?? 0))[0]?.confidence || CONFIDENCE_LEVEL.MEDIUM_CORRELATED;
    const allEvidenceComplete = missingNotes.length === 0 && group.every((f) => f.evidenceReferences.provenanceCompleteness === 'COMPLETE');

    const initialStatus =
      missingNotes.length > 0 && lowestConf === CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW
        ? FINANCIAL_CASE_STATUS.EVIDENCE_INCOMPLETE
        : missingNotes.length > 0
          ? FINANCIAL_CASE_STATUS.EVIDENCE_INCOMPLETE
          : group.some((f) => f.preDisbursementSignal === 'HOLD_FOR_HUMAN_REVIEW' || f.severity === FINDING_SEVERITY.CRITICAL || f.severity === FINDING_SEVERITY.HIGH)
            ? FINANCIAL_CASE_STATUS.REVIEW_REQUIRED
            : FINANCIAL_CASE_STATUS.DETECTED;

    // Gather unique supporting record entries across case nodes
    const seenRecKeys = new Set();
    const supportingRecords = [];
    for (const f of group) {
      for (const r of f.evidenceReferences.rawRecords || []) {
        const rk = `${r.sourceFileId}::${r.rowNumber}::${r.nodeId}`;
        if (seenRecKeys.has(rk)) continue;
        seenRecKeys.add(rk);
        supportingRecords.push(r);
      }
    }

    const caseEnvelope = createEvidenceEnvelope({
      findingKey: caseId,
      sourceArtifacts: [...truthGraph.sourceArtifacts.values()],
      recordLineages: group.flatMap((f) => f.evidenceReferences.envelope.recordLineages || []),
      objectIds: allNodeIds,
      eventIds: [...new Set(group.flatMap((f) => f.relatedEventIds || []))],
      relationIds: [...new Set(group.flatMap((f) => f.relatedEdgeIds || []))],
      rulePackId: 'FINANCIAL_CASE_ENGINE_V1',
      ruleVersion: '1.0.0',
      legalCitations: ['InvoiceGuard Connected Forensic Case Aggregation'],
      formulaExpression: 'sum(max_exposure_per_obligation_anchor_per_currency)',
      inputsSnapshot: { findingIds: group.map((f) => f.findingId), calculationLines },
      missingEvidence: missingNotes,
      confidence: lowestConf,
    });

    const dedupPotList = serializeExposureMap(potExposureMap);
    const dedupOverpayList = serializeExposureMap(overpayMap);

    const whatHappened =
      group.length === 1
        ? topFinding.explanation
        : `${group.length} related anomalies (${detectorIds.join(', ')}) cluster around ${txDetails[0]?.primaryRef || topFinding.title}. Primary trigger: ${topFinding.explanation}`;

    const econDesc = txDetails.length
      ? txDetails
          .map((t) => `${t.economicTransactionId} (${t.primaryRef}, ${t.supplierName || 'Vendor unspecified'}, ${t.nodeCount} linked records)`)
          .join('; ')
      : `Standalone / unlinked records [${allNodeIds.slice(0, 5).join(', ')}] lacking connected PO-to-Bank chain.`;

    const caseObj = {
      caseId,
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId || null,
      clientWorkspaceId: clientWorkspaceId || tenantContext.tenantId,
      title:
        group.length === 1
          ? topFinding.title
          : `Connected Case: ${topFinding.title} (+${group.length - 1} related anomaly)`,
      severity: topFinding.severity,
      status: initialStatus,
      nonAccusatoryFrame: 'CONNECTED_FINANCIAL_ANOMALY_CASE_NOT_ADJUDICATED_FRAUD',
      detectionFamilies: families,
      detectorIds,
      findingIds: group.map((f) => f.findingId),
      findingCount: group.length,
      economicTransactionIds: txIds,
      relatedNodeIds: allNodeIds,
      counterpartyName: group.map((f) => f.counterpartyName).find(Boolean) || txDetails[0]?.supplierName || null,
      counterpartyTaxId: group.map((f) => f.counterpartyTaxId).find(Boolean) || null,
      potentialExposureByCurrency: dedupPotList,
      evidenceSupportedOverpaymentByCurrency: dedupOverpayList,
      undeduplicatedAlertTotalByCurrency: serializeExposureMap(grossRawSumByCur),
      calculationLines,
      confidenceLevel: lowestConf,
      evidenceCompleteness: allEvidenceComplete ? 'COMPLETE' : 'PARTIAL_MISSING_EVIDENCE_DISCLOSED',
      evidenceHash: caseEnvelope.evidenceHash,
      caseInvestigation: {
        whatHappened,
        economicTransactionInvolved: econDesc,
        supportingRecordsCount: supportingRecords.length,
        supportingRecords: supportingRecords.slice(0, 30),
        missingEvidence: missingNotes.length ? missingNotes : ['None — all required categories and lineages present for these rules.'],
        potentialFinancialExposure: {
          potentialExposureByCurrency: dedupPotList,
          evidenceSupportedOverpaymentByCurrency: dedupOverpayList,
          deduplicationNote: 'Overlapping rules on the same obligation anchor are deduplicated so payable principal is never double-counted.',
          calculationLines,
        },
        confidenceLevel: lowestConf,
        recommendedNextStep: topFinding.recommendedNextAction,
      },
      transitionHistory: [
        {
          ts: new Date().toISOString(),
          fromStatus: null,
          toStatus: initialStatus,
          actorName: 'FINANCIAL_CASE_ENGINE',
          actorRole: 'SYSTEM_DETERMINISTIC',
          rationale: `Clustered ${group.length} finding(s) across ${detectorIds.join(', ')}.`,
          supportingEvidenceRef: null,
        },
      ],
    };
    cases.push(caseObj);
  }

  cases.sort((a, b) => {
    const sd = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
    if (sd !== 0) return sd;
    return a.caseId.localeCompare(b.caseId);
  });

  if (registry) {
    registry.ingestCases(cases);
  }

  return cases;
}
