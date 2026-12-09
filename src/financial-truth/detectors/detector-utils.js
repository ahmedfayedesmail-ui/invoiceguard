// InvoiceGuard Financial Truth — Common Detector Contract Builder, Coverage Limiter & Lineage Extractor
// Ensures every detection carries immutable SHA-256 evidence, data coverage limitations, exact BigInt exposure,
// non-accusatory framing, and pre-disbursement control signals.

import { normalizeDocRef } from '../../domain/identity-correlation.js';
import { createEvidenceEnvelope } from '../../evidence/provenance.js';
import {
  CONFIDENCE_LEVEL,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  normalizeCurrency,
} from '../../platform/contracts.js';
import { createFinancialFinding, FINDING_DIRECTION } from '../../financial-intelligence/finding-model.js';
import { parseTimeMs } from '../../process-intelligence/discovery.js';
import {
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_VALUE_CATEGORY,
} from '../contracts.js';

export function daysBetweenIso(isoA, isoB) {
  const a = parseTimeMs(isoA);
  const b = parseTimeMs(isoB);
  if (a === null || b === null) return null;
  return (b - a) / 86400000;
}

export function absDaysBetweenIso(isoA, isoB) {
  const d = daysBetweenIso(isoA, isoB);
  return d === null ? null : Math.abs(d);
}

export function gatherNodeLineagesAndArtifacts(truthGraph, nodeIds = []) {
  const artifactsMap = new Map();
  const lineages = [];
  const rawRecords = [];

  for (const nid of nodeIds) {
    const node = truthGraph.getNode(nid);
    if (!node) continue;
    for (const pr of node.provenanceRecords || []) {
      const art = truthGraph.sourceArtifacts.get(pr.sourceFileId);
      if (art) artifactsMap.set(art.sourceId, art);
      if (pr.lineage) lineages.push(pr.lineage);
      rawRecords.push({
        nodeId: node.nodeId,
        nodeType: node.nodeType,
        externalRef: node.externalRef,
        sourceFileId: pr.sourceFileId,
        sourceFilename: pr.sourceFilename,
        sourceSha256: pr.sourceSha256,
        rowNumber: pr.rowNumber,
        mappingVersion: pr.mappingVersion,
        fieldReferences: pr.fieldReferences,
      });
    }
  }
  return {
    sourceArtifacts: [...artifactsMap.values()],
    lineages,
    rawRecords,
  };
}

export function computeCoverageLimitations(truthGraph, requiredCategories = [], extraNotes = []) {
  const missing = new Set(truthGraph.coverageMatrix?.missingCategories || []);
  const notes = [];
  for (const cat of requiredCategories) {
    if (missing.has(cat)) {
      notes.push(`Missing optional source category "${cat}" limits verification depth.`);
    }
  }
  for (const n of extraNotes) {
    if (n) notes.push(n);
  }
  return [...new Set(notes)];
}

export function invoiceSettledAndCreditedSummary(truthGraph, invNodeId) {
  const invNode = truthGraph.getNode(invNodeId);
  const invCur = invNode?.money?.currency || null;
  const grossMinor = invNode?.money?.grossMinor ?? 0n;

  const creditEdges = truthGraph.getIncomingEdges(invNodeId, TRUTH_EDGE_TYPE.CREDITS_INVOICE);
  let creditedMinor = 0n;
  for (const ce of creditEdges) {
    if (ce.money?.currency === invCur && ce.money?.amountMinor !== null) {
      creditedMinor += BigInt(ce.money.amountMinor);
    }
  }
  const netObligationMinor = grossMinor > creditedMinor ? grossMinor - creditedMinor : 0n;

  const payEdges = truthGraph
    .getIncomingEdges(invNodeId, TRUTH_EDGE_TYPE.SETTLES_OBLIGATION)
    .filter((e) => !e.metadata?.crossCurrencyMismatch);
  let paidTxMinor = 0n;
  const paymentTxIds = [];
  const candidatePaymentTxIds = [];
  for (const pe of payEdges) {
    if (pe.money?.currency === invCur && pe.money?.amountMinor !== null) {
      paidTxMinor += BigInt(pe.money.amountMinor);
      if (pe.ambiguityState === 'RESOLVED_DETERMINISTIC') paymentTxIds.push(pe.sourceNodeId);
      else candidatePaymentTxIds.push(pe.sourceNodeId);
    }
  }

  let bankSettledMinor = 0n;
  const bankNodeIds = [];
  for (const ptxId of [...paymentTxIds, ...candidatePaymentTxIds]) {
    for (const be of truthGraph.getIncomingEdges(ptxId, TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT)) {
      if (be.money?.currency === invCur && be.money?.amountMinor !== null) {
        bankSettledMinor += BigInt(be.money.amountMinor);
        bankNodeIds.push(be.sourceNodeId);
      }
    }
  }
  for (const be of truthGraph.getIncomingEdges(invNodeId, TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT)) {
    if (be.money?.currency === invCur && be.money?.amountMinor !== null) {
      bankSettledMinor += BigInt(be.money.amountMinor);
      bankNodeIds.push(be.sourceNodeId);
    }
  }

  const instrEdges = truthGraph
    .getIncomingEdges(invNodeId, TRUTH_EDGE_TYPE.INSTRUCTS_PAYMENT_FOR)
    .filter((e) => !e.metadata?.crossCurrencyMismatch);
  let instructedMinor = 0n;
  for (const ie of instrEdges) {
    if (ie.money?.currency === invCur && ie.money?.amountMinor !== null) {
      instructedMinor += BigInt(ie.money.amountMinor);
    }
  }

  const uniqueBankSettledMinor = bankSettledMinor;
  const isSettled = paidTxMinor > 0n || uniqueBankSettledMinor > 0n;
  const isBankReconciled = uniqueBankSettledMinor > 0n;

  return {
    currency: invCur,
    grossMinor,
    creditedMinor,
    netObligationMinor,
    instructedMinor,
    paidTxMinor,
    bankSettledMinor: uniqueBankSettledMinor,
    isSettled,
    isBankReconciled,
    paymentTxIds,
    candidatePaymentTxIds,
    bankNodeIds,
    creditEdges,
    payEdges,
    instrEdges,
  };
}

export function getSupplierAliasCluster(truthGraph, supplierNodeId) {
  if (!supplierNodeId) return [];
  const cluster = new Set([supplierNodeId]);
  const queue = [supplierNodeId];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nb of truthGraph.getNeighbors(cur, TRUTH_EDGE_TYPE.CANDIDATE_ALIAS_OF)) {
      if (!cluster.has(nb.node.nodeId)) {
        cluster.add(nb.node.nodeId);
        queue.push(nb.node.nodeId);
      }
    }
  }
  return [...cluster];
}

export function compactRef(raw) {
  return normalizeDocRef(raw).replace(/[^A-Z0-9]/g, '');
}

export function createTruthLeakageFinding({
  truthGraph,
  findingId,
  detectorId,
  detectionFamily,
  ruleVersion = '1.0.0',
  severity = FINDING_SEVERITY.MEDIUM,
  title,
  explanation,
  confidence = CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
  requiredCategories = [],
  extraCoverageNotes = [],
  relatedNodeIds = [],
  relatedEdgeIds = [],
  relatedEventIds = [],
  obligationAnchorId = null,
  counterpartyId = null,
  counterpartyName = null,
  counterpartyTaxId = null,
  isCalculable = true,
  currency = null,
  amountMinor = null,
  valueCategory = TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE,
  formulaExpression = '',
  inputsSnapshot = {},
  legalCitations = ['Internal Financial Control Policy — Forensic Exception'],
  epistemicMode = 'DETERMINISTIC_ARITHMETIC_VARIANCE',
  recommendedNextAction,
  preDisbursementSignal = 'REVIEW_REQUIRED',
}) {
  if (!findingId || !detectorId || !Object.values(DETECTION_FAMILY).includes(detectionFamily)) {
    throw new Error(`ERR_INVALID_TRUTH_LEAKAGE_FINDING("${findingId}")`);
  }

  const uniqNodes = [...new Set(relatedNodeIds.filter(Boolean))];
  const uniqEdges = [
    ...new Set([
      ...relatedEdgeIds.filter(Boolean),
      ...truthGraph.getEdgesForNodes(uniqNodes).map((e) => e.edgeId),
    ]),
  ];
  const { sourceArtifacts, lineages, rawRecords } = gatherNodeLineagesAndArtifacts(truthGraph, uniqNodes);
  const missingEvidence = computeCoverageLimitations(truthGraph, requiredCategories, extraCoverageNotes);

  const envelope = createEvidenceEnvelope({
    findingKey: `${detectorId}:${findingId}`,
    sourceArtifacts,
    recordLineages: lineages,
    objectIds: uniqNodes,
    eventIds: relatedEventIds,
    relationIds: uniqEdges,
    rulePackId: detectorId,
    ruleVersion,
    legalCitations,
    formulaExpression,
    inputsSnapshot,
    missingEvidence,
    confidence,
  });

  const cleanCur = isCalculable && currency ? normalizeCurrency(currency) : null;
  const minor = isCalculable && cleanCur && amountMinor !== null && amountMinor !== undefined ? BigInt(amountMinor) : null;

  const firstTxId = uniqNodes.map((id) => truthGraph.nodeToTxId.get(id)).find(Boolean) || null;
  const cleanAnchor = obligationAnchorId || uniqNodes[0] || findingId;

  return Object.freeze({
    findingId: String(findingId),
    detectorId: String(detectorId),
    detectionFamily,
    ruleVersion,
    severity,
    title: String(title),
    explanation: String(explanation),
    confidence,
    dataCoverageLimitations: missingEvidence,
    evidenceReferences: Object.freeze({
      evidenceHash: envelope.evidenceHash,
      provenanceCompleteness: envelope.provenanceCompleteness,
      sourceArtifactCount: sourceArtifacts.length,
      rawRecordCount: rawRecords.length,
      rawRecords,
      envelope,
    }),
    relatedNodeIds: uniqNodes,
    relatedEdgeIds: uniqEdges,
    relatedEventIds: [...new Set(relatedEventIds)],
    economicTransactionId: firstTxId,
    obligationAnchorId: cleanAnchor,
    counterpartyId,
    counterpartyName,
    counterpartyTaxId,
    exposure: Object.freeze({
      isCalculable: Boolean(isCalculable && minor !== null && cleanCur),
      currency: cleanCur,
      amountMinor: minor !== null ? minor.toString() : null,
      formatted: minor !== null && cleanCur ? formatMinorWithCurrency(minor, cleanCur) : 'Not deterministically calculable from available records',
      valueCategory,
      formulaExpression,
      inputsSnapshot,
    }),
    epistemicMode,
    nonAccusatoryDisclaimer:
      'Forensic anomaly/control signal grounded in available records — NOT an allegation or adjudication of confirmed fraud.',
    recommendedNextAction: String(recommendedNextAction),
    preDisbursementSignal,
  });
}

export function toPlatformFinancialFinding(tf, tenantContext) {
  const dir =
    tf.exposure.valueCategory === TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT
      ? FINDING_DIRECTION.RECOVERY_INFLOW
      : FINDING_DIRECTION.LOSS_PREVENTION;
  const cur = tf.exposure.currency || tenantContext.baseCurrency || 'EUR';
  const minor = tf.exposure.amountMinor ? BigInt(tf.exposure.amountMinor) : 0n;

  return createFinancialFinding({
    findingId: tf.findingId,
    engineId: `ftg:${tf.detectorId}`,
    findingType: `${tf.detectionFamily}:${tf.detectorId}`,
    direction: dir,
    tenantId: tenantContext.tenantId,
    entityId: tenantContext.legalEntityId,
    processDomain: 'FINANCIAL_TRUTH_GRAPH',
    objectIds: tf.relatedNodeIds,
    counterpartyName: tf.counterpartyName,
    counterpartyTaxId: tf.counterpartyTaxId,
    currency: cur,
    amountMinor: minor,
    financialState:
      tf.epistemicMode === 'CORRELATIONAL_PATTERN_NOT_CAUSAL'
        ? FINANCIAL_VALUE_STATE.ESTIMATED_EXPOSURE
        : FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
    confidence: tf.confidence,
    rulePackId: tf.detectorId,
    ruleVersion: tf.ruleVersion,
    title: tf.title,
    explanation: tf.explanation,
    recommendedIntervention: tf.recommendedNextAction,
    evidence: tf.evidenceReferences.envelope,
    metadata: {
      detectionFamily: tf.detectionFamily,
      valueCategory: tf.exposure.valueCategory,
      epistemicMode: tf.epistemicMode,
      economicTransactionId: tf.economicTransactionId,
    },
  });
}
