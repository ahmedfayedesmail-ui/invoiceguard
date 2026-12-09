// InvoiceGuard Platform Orchestrator — Unified Closed-Loop Execution Spine
// Connects Ingestion/Profiling -> Object-Centric Graph -> Process Discovery & Root Cause ->
// Financial Value Engines (AR, AP, Bounded ES Ley 3/2004 Adapter) -> Prioritization ->
// Human-Gated Action Center -> Value Realization Ledger -> Grounded Local Copilot.

import { OBJECT_TYPE } from '../domain/canonical-model.js';
import { toOcel2 } from '../domain/canonical-model.js';
import { normalizeWorkspaceDatasets } from '../data/normalizer.js';
import { discoverObjectCentricProcess, projectLeadObjectPerspective } from '../process-intelligence/discovery.js';
import { analyzeVariantsAndBottlenecks, attributeRootCauses } from '../process-intelligence/variants-performance.js';
import { checkDeclarativeConformance, simulateProcessIntervention } from '../process-intelligence/conformance-simulation.js';
import { RulePackRegistry } from '../rules/rule-engine.js';
import { rollupFinancialFindings } from '../financial-intelligence/finding-model.js';
import { AR_REVENUE_ENGINE_ID, runArRevenueEngine } from '../financial-intelligence/engines/ar-revenue-engine.js';
import { AP_PROCUREMENT_ENGINE_ID, runApProcurementEngine } from '../financial-intelligence/engines/ap-procurement-engine.js';
import { ES_ENTITLEMENT_ENGINE_ID, runEsLatePaymentAdapter } from '../financial-intelligence/adapters/es-late-payment-adapter.js';
import { prioritizeDecisions } from '../decision/prioritizer.js';
import { ActionCenter } from '../actions/action-center.js';
import { ValueRealizationLedger } from '../financial-intelligence/value-realization.js';
import { BankEvidenceIngestionRegistry } from '../financial-intelligence/bank-evidence-ingestion.js';
import { askGroundedCopilot } from '../ai/grounded-assistant.js';
import { runProcessIntelligenceV1 } from '../process-intelligence/index.js';
import { runFinancialTruthAndControlPipeline } from '../financial-truth/index.js';
import { CAPABILITY_CATEGORIES, createDefaultRegistry } from './registry.js';
import { IMPLEMENTATION_STATUS, PLATFORM_VERSION } from './contracts.js';

export async function runPlatformAnalysis({
  sources = [],
  tenantContext,
  mappingOverrides = {},
  businessGoal = 'RECOVER_CASH_AND_PREVENT_LEAKAGE',
  isSyntheticDemo = false,
  entitlementRuntime = null,
  actionCenter = new ActionCenter(),
  realizationLedger = new ValueRealizationLedger(),
  evidenceRegistry = new BankEvidenceIngestionRegistry(),
  ruleRegistry = new RulePackRegistry(),
  processPerspectiveId = null,
  processFilters = {},
  processSlaTargets = {},
} = {}) {
  const startMs = Date.now();

  // 1. Ingestion, Profiling, Canonical Normalization & M:N Correlation
  const normalized = normalizeWorkspaceDatasets({
    sources,
    mappingOverrides,
    tenantContext,
  });
  const { graph, artifacts, profiles, rejectedRows, qualitySummary } = normalized;

  // 2. Object-Centric Process Discovery & Multi-Perspective Analysis
  const ocDfg = discoverObjectCentricProcess(graph);
  const o2cPerspective = projectLeadObjectPerspective(graph, OBJECT_TYPE.INVOICE);
  const salesOrderPerspective = projectLeadObjectPerspective(graph, OBJECT_TYPE.SALES_ORDER);
  const p2pPerspective = projectLeadObjectPerspective(graph, OBJECT_TYPE.SUPPLIER_INVOICE);
  const poPerspective = projectLeadObjectPerspective(graph, OBJECT_TYPE.PURCHASE_ORDER);

  const o2cAnalytics = analyzeVariantsAndBottlenecks(o2cPerspective);
  const p2pAnalytics = analyzeVariantsAndBottlenecks(p2pPerspective);
  const conformance = checkDeclarativeConformance(graph);

  const rootCauses = [
    attributeRootCauses(p2pPerspective.traces, 'AP Block & Rework Loops', (t) => t.reworkTouches > 0),
    attributeRootCauses(o2cPerspective.traces, 'Slow O2C End-to-End Cycle (>60d)', (t) => t.durationHours > 60 * 24),
  ];

  // 3. Multi-Engine Financial Intelligence (Strictly separated states & currencies)
  const arPack = ruleRegistry.get('GLOBAL-O2C-ASSURANCE');
  const apPack = ruleRegistry.get('GLOBAL-P2P-ASSURANCE');
  const esPack = ruleRegistry.get('ES-LEY-3-2004');

  const arFindings = runArRevenueEngine({ graph, artifacts, rulePack: arPack, tenantContext });
  const apFindings = runApProcurementEngine({ graph, artifacts, rulePack: apPack, tenantContext });
  const esAdapterResult = await runEsLatePaymentAdapter({
    graph,
    artifacts,
    rulePack: esPack,
    tenantContext,
    entitlementRuntime,
  });

  const findings = [...apFindings, ...arFindings, ...esAdapterResult.findings];
  const rollup = rollupFinancialFindings(findings);

  // 4. Decision Prioritization & Human-Gated Action Center
  const decisions = prioritizeDecisions({
    findings,
    o2cAnalytics,
    p2pAnalytics,
    conformance,
    rootCauses,
  });

  const actions = actionCenter.syncFromDecisions(decisions, tenantContext);
  if (typeof realizationLedger.bindActionCenter === 'function') {
    realizationLedger.bindActionCenter(actionCenter);
  }
  if (typeof realizationLedger.bindEvidenceRegistry === 'function') {
    realizationLedger.bindEvidenceRegistry(evidenceRegistry);
  }
  if (typeof realizationLedger.setTenantContext === 'function') {
    realizationLedger.setTenantContext(tenantContext);
  }
  if (
    Array.isArray(tenantContext?.authorizedBankAccounts) &&
    tenantContext.authorizedBankAccounts.length > 0 &&
    evidenceRegistry.listTrustedAccounts().length === 0 &&
    typeof evidenceRegistry.setAuthorizedAccounts === 'function'
  ) {
    evidenceRegistry.setAuthorizedAccounts(tenantContext.authorizedBankAccounts, {
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId,
    });
  }
  for (const act of actions) realizationLedger.registerActionBaseline(act);
  const valueRealization = realizationLedger.summarize();

  // 5. Simulation Baseline (50% reduction on top bottleneck)
  const allBottlenecks = [...(p2pAnalytics.bottlenecks || []), ...(o2cAnalytics.bottlenecks || [])].sort(
    (a, b) => b.bottleneckScore - a.bottleneckScore
  );
  const defaultSimulation = simulateProcessIntervention({
    bottlenecks: allBottlenecks,
    findings,
    reductionPct: 50,
    currency: tenantContext.baseCurrency,
  });

  // 6. Register live executable engines cleanly in capability registry
  const capabilityRegistry = createDefaultRegistry({
    discoverObjectCentricProcess,
    analyzeVariantsAndBottlenecks,
    checkDeclarativeConformance,
    askGroundedCopilot,
    valueEngines: [
      {
        id: AR_REVENUE_ENGINE_ID,
        name: 'Accounts Receivable & Revenue Assurance Engine',
        status: IMPLEMENTATION_STATUS.IMPLEMENTED,
        supportedObjectTypes: ['DELIVERY', 'INVOICE', 'CREDIT_NOTE', 'PAYMENT'],
        execute: runArRevenueEngine,
      },
      {
        id: AP_PROCUREMENT_ENGINE_ID,
        name: 'Accounts Payable & Procurement Control Engine',
        status: IMPLEMENTATION_STATUS.IMPLEMENTED,
        supportedObjectTypes: ['PURCHASE_ORDER', 'GOODS_RECEIPT', 'SUPPLIER_INVOICE', 'CREDIT_NOTE', 'PAYMENT'],
        execute: runApProcurementEngine,
      },
      {
        id: ES_ENTITLEMENT_ENGINE_ID,
        name: 'Spanish Ley 3/2004 Entitlement Adapter (Bounded Phase 1)',
        status: IMPLEMENTATION_STATUS.IMPLEMENTED,
        supportedObjectTypes: ['INVOICE', 'CREDIT_NOTE', 'PAYMENT'],
        execute: runEsLatePaymentAdapter,
      },
    ],
  });

  const effectivePerspectiveId =
    processPerspectiveId ||
    (graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE).length > graph.getObjectsByType(OBJECT_TYPE.INVOICE).length
      ? 'P2P_SUPPLIER_INVOICE'
      : 'O2C_INVOICE');

  const processIntelligenceV1 = runProcessIntelligenceV1({
    graph,
    artifacts,
    profiles,
    rejectedRows,
    mappingOverrides,
    findings,
    valueRealization,
    tenantContext,
    perspectiveId: effectivePerspectiveId,
    filters: processFilters,
    slaTargets: processSlaTargets,
  });

  const financialTruthRaw = runFinancialTruthAndControlPipeline({
    sources,
    tenantContext,
    autoConfirmMappings: true,
    actionCenter,
    existingProcessIntelligenceV1: processIntelligenceV1,
    userMappingOverrides: mappingOverrides,
  });

  const financialTruth = {
    version: financialTruthRaw.version,
    executionMs: financialTruthRaw.executionMs,
    tenantScope: financialTruthRaw.tenantScope,
    mappingSession: financialTruthRaw.mappingSession,
    graphSnapshot: financialTruthRaw.graphSnapshot,
    leakageResult: financialTruthRaw.leakageResult,
    cases: financialTruthRaw.cases,
    preDisbursementControls: financialTruthRaw.preDisbursementControls,
    valueTruthSummary: financialTruthRaw.valueTruthSummary,
    deferredProposals: financialTruthRaw.deferredProposals,
  };

  const workspaceResult = {
    meta: {
      platformVersion: PLATFORM_VERSION,
      generatedAt: new Date().toISOString(),
      executionMs: Date.now() - startMs,
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId,
      jurisdiction: tenantContext.jurisdiction,
      baseCurrency: tenantContext.baseCurrency,
      processingMode: tenantContext.processingMode,
      businessGoal,
      isSyntheticDemo: Boolean(isSyntheticDemo),
      demoNotice: isSyntheticDemo ? 'SYNTHETIC_DEMO_DATA_NOT_REAL_CUSTOMER_EVIDENCE' : null,
      externalAiAuthorized: tenantContext.externalAiAuthorized,
    },
    dataQuality: {
      ...qualitySummary,
      profiles,
      rejectedRows,
      ambiguousCorrelations: graph.ambiguousCorrelations,
    },
    graphSummary: graph.getSummary(),
    ocel2Export: toOcel2(graph),
    processIntelligence: {
      ocDfg,
      o2c: o2cAnalytics,
      p2p: p2pAnalytics,
      perspectives: {
        O2C_INVOICE: {
          label: 'Order-to-Cash (Customer Invoices)',
          analytics: o2cAnalytics,
          manyToManyWarnings: o2cPerspective.manyToManyWarnings,
          traces: o2cPerspective.traces,
        },
        O2C_ORDER: {
          label: 'Full Order-to-Cash (Sales Orders)',
          analytics: analyzeVariantsAndBottlenecks(salesOrderPerspective),
          manyToManyWarnings: salesOrderPerspective.manyToManyWarnings,
          traces: salesOrderPerspective.traces,
        },
        P2P_BILL: {
          label: 'Procure-to-Pay (Supplier Invoices & Approvals)',
          analytics: p2pAnalytics,
          manyToManyWarnings: p2pPerspective.manyToManyWarnings,
          traces: p2pPerspective.traces,
        },
        P2P_PO: {
          label: 'Procurement Lifecycle (Purchase Orders)',
          analytics: analyzeVariantsAndBottlenecks(poPerspective),
          manyToManyWarnings: poPerspective.manyToManyWarnings,
          traces: poPerspective.traces,
        },
      },
      conformance,
      rootCauses,
      defaultSimulation,
    },
    processIntelligenceV1,
    financialTruth,
    financialIntelligence: {
      findings,
      rollup,
      esEntitlementMeta: {
        adapterMode: esAdapterResult.adapterMode,
        legalSignOffStatus: esAdapterResult.legalSignOffStatus,
        legalApprovalState: esAdapterResult.legalApprovalState || esAdapterResult.legalSignOffStatus,
        isLegallyCleared: Boolean(esAdapterResult.isLegallyCleared),
        blockingDecisions: esAdapterResult.blockingDecisions,
        officeSummary: esAdapterResult.officeSummary,
      },
    },
    decisions,
    actions,
    valueRealization,
    capabilities: {
      registry: capabilityRegistry.list(),
      rulePacks: ruleRegistry.list(),
      categories: CAPABILITY_CATEGORIES,
    },
    copilotStarterPrompts: [
      'Where is the biggest process bottleneck or rework loop?',
      'Which actions should I take first to stop money leaking?',
      'What Spanish Ley 3/2004 late-payment entitlements were detected and what blocks legal sign-off?',
      'Give me the separated financial summary across verified, candidate, and confirmed cash.',
    ],
  };

  Object.defineProperty(workspaceResult, '_liveGraph', {
    value: graph,
    enumerable: false,
    configurable: false,
    writable: false,
  });

  Object.defineProperty(workspaceResult, '_truthGraph', {
    value: financialTruthRaw.truthGraph,
    enumerable: false,
    configurable: false,
    writable: false,
  });

  workspaceResult.initialBriefing = askGroundedCopilot('executive overview', workspaceResult);
  return workspaceResult;
}
