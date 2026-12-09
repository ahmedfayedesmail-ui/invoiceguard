// InvoiceGuard Financial Truth Graph & Leakage Control Engine — Unified Coordinator & Forensic Exports
// End-to-end deterministic pipeline: Schema Discovery -> Mapping Confirmation -> 2-Stage Truth Graph ->
// 5-Family Leakage Intelligence -> Connected Case Engine -> 5-Bucket Value Truth Ledger ->
// Pre-Disbursement Controls -> Safe CSV/JSON Forensic Exports.

import { ActionCenter } from '../actions/action-center.js';
import { toSafeCsv } from '../evidence/provenance.js';
import { canonicalJsonStringify } from '../evidence/provenance.js';
import { sha256 } from '../loop/sha256.js';
import { runProcessIntelligenceV1 } from '../process-intelligence/index.js';
import {
  AMBIGUITY_STATE,
  DEFERRED_IMMUNE_SYSTEM_PROPOSALS,
  DETECTION_FAMILY,
  FINANCIAL_CASE_STATUS,
  FINANCIAL_TRUTH_ENGINE_VERSION,
  FINDING_SEVERITY,
  PRE_DISBURSEMENT_OUTCOME,
  RESOLUTION_METHOD,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_VALUE_CATEGORY,
} from './contracts.js';
import { confirmForensicMappings, discoverForensicSchemas } from './ingestion/schema-discovery-mapper.js';
import { FinancialTruthGraph } from './graph/truth-graph.js';
import { reconstructFinancialTruthGraph } from './graph/reconstructor.js';
import { LeakageDetectorRegistry, runFinancialLeakageEngine } from './detectors/index.js';
import { toPlatformFinancialFinding } from './detectors/detector-utils.js';
import { buildFinancialCases, FinancialCaseRegistry } from './cases/financial-case-engine.js';
import { FinancialValueTruthLedger } from './ledger/financial-value-truth-ledger.js';
import { evaluatePreDisbursementControls } from './controls/pre-disbursement-engine.js';
import { GestoriaForensicWorkspaceManager } from './workspaces/gestoria-workspace-manager.js';
import { SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO } from './scenarios/synthetic-forensic-datasets.js';

export {
  FINANCIAL_TRUTH_ENGINE_VERSION,
  TRUTH_SOURCE_CATEGORY,
  TRUTH_NODE_TYPE,
  TRUTH_EDGE_TYPE,
  RESOLUTION_METHOD,
  AMBIGUITY_STATE,
  DETECTION_FAMILY,
  FINDING_SEVERITY,
  FINANCIAL_CASE_STATUS,
  TRUTH_VALUE_CATEGORY,
  PRE_DISBURSEMENT_OUTCOME,
  DEFERRED_IMMUNE_SYSTEM_PROPOSALS,
  discoverForensicSchemas,
  confirmForensicMappings,
  FinancialTruthGraph,
  reconstructFinancialTruthGraph,
  LeakageDetectorRegistry,
  runFinancialLeakageEngine,
  toPlatformFinancialFinding,
  FinancialCaseRegistry,
  buildFinancialCases,
  FinancialValueTruthLedger,
  evaluatePreDisbursementControls,
  GestoriaForensicWorkspaceManager,
  SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO,
};

export function runFinancialTruthAndControlPipeline({
  sources = [],
  tenantContext,
  clientWorkspaceId = null,
  mappingSession = null,
  userMappingOverrides = {},
  autoConfirmMappings = false,
  actionCenter = null,
  caseRegistry = null,
  valueTruthLedger = null,
  existingProcessIntelligenceV1 = null,
  policyConfig = {},
} = {}) {
  const startMs = Date.now();

  let confirmedSession = mappingSession;
  if (!confirmedSession || !confirmedSession.isConfirmed) {
    const disc = discoverForensicSchemas({ sources, tenantContext });
    confirmedSession = confirmForensicMappings({
      discoverySession: disc,
      userOverrides: userMappingOverrides,
      confirmedBy: autoConfirmMappings ? 'programmatic_pipeline' : (tenantContext.actor || 'local_analyst'),
    });
  }

  const reconstructed = reconstructFinancialTruthGraph({
    sources,
    mappingSession: confirmedSession,
    tenantContext,
    clientWorkspaceId,
    autoConfirmUnmapped: true,
  });

  const { truthGraph, ocGraph, ocArtifacts } = reconstructed;

  // Run Process Intelligence V1 natively on synchronized OC graph if caller didn't pass one
  const processIntelligenceV1 =
    existingProcessIntelligenceV1 ||
    runProcessIntelligenceV1({
      graph: ocGraph,
      artifacts: ocArtifacts,
      tenantContext,
      perspectiveId: 'P2P_SUPPLIER_INVOICE',
    });

  const leakageResult = runFinancialLeakageEngine({
    truthGraph,
    processIntelligenceV1,
    tenantContext,
    policyConfig,
  });

  const effectiveCaseRegistry =
    caseRegistry ||
    new FinancialCaseRegistry({
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId,
      clientWorkspaceId,
    });

  const cases = buildFinancialCases({
    truthGraph,
    findings: leakageResult.findings,
    tenantContext,
    clientWorkspaceId,
    registry: effectiveCaseRegistry,
  });

  const effectiveActionCenter =
    actionCenter ||
    new ActionCenter([], {
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId,
    });

  const preDisbursementControls = evaluatePreDisbursementControls({
    truthGraph,
    findings: leakageResult.findings,
    cases,
    tenantContext,
    actionCenter: effectiveActionCenter,
  });

  const effectiveLedger =
    valueTruthLedger ||
    new FinancialValueTruthLedger({
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId,
      clientWorkspaceId,
    });

  effectiveLedger.ingestCasesAndFindings({ cases, findings: leakageResult.findings });
  effectiveLedger.ingestProcessSimulations({ processIntelligenceV1 });
  const valueTruthSummary = effectiveLedger.summarize();

  const platformFindings = leakageResult.findings.map((tf) => toPlatformFinancialFinding(tf, tenantContext));

  return {
    version: FINANCIAL_TRUTH_ENGINE_VERSION,
    executionMs: Date.now() - startMs,
    tenantScope: {
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId || null,
      clientWorkspaceId: clientWorkspaceId || tenantContext.tenantId,
    },
    mappingSession: confirmedSession,
    graphSnapshot: truthGraph.toSerializableSnapshot(),
    truthGraph,
    processIntelligenceV1,
    leakageResult,
    platformFindings,
    cases,
    preDisbursementControls,
    valueTruthSummary,
    deferredProposals: DEFERRED_IMMUNE_SYSTEM_PROPOSALS,
  };
}

export function buildForensicExportPackage({ pipelineResult, clientWorkspaceId = null } = {}) {
  if (!pipelineResult) return null;
  const cases = pipelineResult.cases || [];
  const controls = pipelineResult.preDisbursementControls || [];
  const findings = pipelineResult.leakageResult?.findings || [];
  const valueSummary = pipelineResult.valueTruthSummary;

  const caseCsv = toSafeCsv(
    ['caseId', 'severity', 'status', 'counterpartyName', 'families', 'dedupPotentialExposure', 'evidencedOverpayment', 'confidence', 'evidenceHash'],
    cases.map((c) => ({
      caseId: c.caseId,
      severity: c.severity,
      status: c.status,
      counterpartyName: c.counterpartyName || '',
      families: (c.detectionFamilies || []).join('; '),
      dedupPotentialExposure: (c.potentialExposureByCurrency || []).map((m) => m.formatted).join(' | '),
      evidencedOverpayment: (c.evidenceSupportedOverpaymentByCurrency || []).map((m) => m.formatted).join(' | '),
      confidence: c.confidenceLevel,
      evidenceHash: c.evidenceHash,
    }))
  );

  const controlsCsv = toSafeCsv(
    ['controlId', 'targetInvoiceRef', 'supplierName', 'grossPayableFormatted', 'recommendedOutcome', 'reviewStatus', 'reasoning'],
    controls.map((ctrl) => ({
      controlId: ctrl.controlId,
      targetInvoiceRef: ctrl.targetInvoiceRef,
      supplierName: ctrl.supplierName || '',
      grossPayableFormatted: ctrl.grossPayableFormatted,
      recommendedOutcome: ctrl.recommendedOutcome,
      reviewStatus: ctrl.reviewStatus,
      reasoning: ctrl.reasoning,
    }))
  );

  const jsonPayload = {
    exportFormat: 'invoiceguard-financial-truth-dossier-v1',
    engineVersion: FINANCIAL_TRUTH_ENGINE_VERSION,
    clientWorkspaceId: clientWorkspaceId || pipelineResult.tenantScope?.clientWorkspaceId,
    generatedAt: new Date().toISOString(),
    coverageMatrix: pipelineResult.mappingSession?.coverageMatrix,
    graphSummary: pipelineResult.graphSnapshot?.summary,
    valueTruthSummary: valueSummary,
    totalFindings: findings.length,
    casesCount: cases.length,
    cases,
    preDisbursementControls: controls,
    findings,
  };
  jsonPayload.dossierSha256 = sha256(canonicalJsonStringify(jsonPayload));

  return {
    caseCsv,
    controlsCsv,
    dossierJson: JSON.stringify(jsonPayload, null, 2),
    dossierSha256: jsonPayload.dossierSha256,
  };
}
