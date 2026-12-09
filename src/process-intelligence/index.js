// InvoiceGuard Process Intelligence V1 — Central Modular Engine Coordinator & Clean Public Exports
// Strictly pure isomorphic ESM (zero Node built-ins, zero external egress, zero mutation of financial ledger truth).

import { assessProcessDataReadiness } from './adapters/data-readiness-adapter.js';
import {
  CONFORMANCE_RULE_ORIGIN,
  CAPABILITY_TRUTH_STATUS,
  DEVIATION_VERDICT,
  DIAGNOSTIC_CLASSIFICATION,
  PERSPECTIVE_CATALOG,
  PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY,
  PROCESS_INTELLIGENCE_VERSION,
  computeQuantilesSampleAware,
  deterministicSha16,
} from './contracts.js';
import {
  discoverObjectCentricGraphV1,
  filterObjectCentricGraph,
  projectLeadObjectPerspectiveV1,
} from './discovery/oc-discovery.js';
import {
  evaluateDeclarativeConformanceV1,
  FormalAlignmentExtensionContract,
} from './conformance/declarative-conformance.js';
import { diagnoseProcessDriversV1 } from './diagnostics/driver-diagnostics.js';
import {
  analyzePerformanceAndBottlenecksV1,
  computeCounterpartyAndProcessFingerprints,
  detectCrossObjectBottleneckCascades,
} from './performance/timing-and-bottlenecks.js';
import {
  generateImprovementRecommendationsV1,
  submitRecommendationToActionCenter,
} from './recommendations/improvement-recommendations.js';
import { runCounterfactualSimulationV1 } from './simulation/what-if-engine.js';

export {
  PROCESS_INTELLIGENCE_VERSION,
  CAPABILITY_TRUTH_STATUS,
  CONFORMANCE_RULE_ORIGIN,
  DEVIATION_VERDICT,
  DIAGNOSTIC_CLASSIFICATION,
  PERSPECTIVE_CATALOG,
  PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY,
  FormalAlignmentExtensionContract,
  computeQuantilesSampleAware,
  assessProcessDataReadiness,
  filterObjectCentricGraph,
  discoverObjectCentricGraphV1,
  projectLeadObjectPerspectiveV1,
  analyzePerformanceAndBottlenecksV1,
  detectCrossObjectBottleneckCascades,
  computeCounterpartyAndProcessFingerprints,
  evaluateDeclarativeConformanceV1,
  diagnoseProcessDriversV1,
  runCounterfactualSimulationV1,
  generateImprovementRecommendationsV1,
  submitRecommendationToActionCenter,
};

/**
 * Runs the complete end-to-end Object-Centric Process Intelligence V1 pipeline
 * on a normalized ObjectCentricGraph without modifying existing financial findings or realization ledger state.
 */
export function runProcessIntelligenceV1({
  graph,
  artifacts = [],
  profiles = [],
  rejectedRows = [],
  mappingOverrides = {},
  findings = [],
  valueRealization = null,
  tenantContext = null,
  perspectiveId = 'O2C_INVOICE',
  filters = {},
  slaTargets = {},
  minCohortSize = 3,
  simulationOptions = {},
} = {}) {
  const startPerfMs = Date.now();
  const { filteredGraph, isFiltered, filterSummary } = filterObjectCentricGraph(graph, filters);
  const observationCutoffDate = tenantContext?.observationCutoffDate || null;

  const readiness = assessProcessDataReadiness({
    graph: filteredGraph,
    artifacts,
    profiles,
    rejectedRows,
    mappingOverrides,
    perspectiveId,
  });

  if (!filteredGraph) {
    return {
      version: PROCESS_INTELLIGENCE_VERSION,
      perspectiveId,
      isFiltered,
      filterSummary,
      readiness,
      ocDiscovery: null,
      perspectiveProjection: null,
      performance: null,
      conformance: null,
      diagnostics: null,
      simulation: null,
      recommendations: [],
      realizationSummarySnapshot: valueRealization || null,
      capabilityTruthRegistry: PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY,
      engineDurationMs: Date.now() - startPerfMs,
    };
  }

  const ocDiscovery = discoverObjectCentricGraphV1(filteredGraph, {
    observationCutoffDate,
  });

  const perspectiveProjection = projectLeadObjectPerspectiveV1(filteredGraph, perspectiveId);

  const performance = analyzePerformanceAndBottlenecksV1({
    graph: filteredGraph,
    ocDiscovery,
    perspectiveProjection,
    findings,
    observationCutoffDate,
    slaTargets,
  });

  const conformance = evaluateDeclarativeConformanceV1(filteredGraph, slaTargets);

  const diagnostics = diagnoseProcessDriversV1({
    perspectiveProjection,
    conformanceResult: conformance,
    minCohortSize,
  });

  const simulation = runCounterfactualSimulationV1({
    performance,
    findings,
    defaultCurrency: tenantContext?.baseCurrency || 'EUR',
    ...simulationOptions,
  });

  const recommendations = generateImprovementRecommendationsV1({
    readiness,
    ocDiscovery,
    performance,
    conformance,
    diagnostics,
    simulation,
    findings,
    tenantContext,
  });

  const summaryHash = deterministicSha16({
    perspectiveId,
    isFiltered,
    objects: filteredGraph.objects.size,
    events: filteredGraph.events.size,
    variants: performance.variantCount,
    compliancePct: conformance.overallCompliancePct,
  });

  return {
    version: PROCESS_INTELLIGENCE_VERSION,
    summaryHash,
    tenantScope: tenantContext
      ? {
          tenantId: tenantContext.tenantId,
          legalEntityId: tenantContext.legalEntityId || null,
          baseCurrency: tenantContext.baseCurrency || 'EUR',
          observationCutoffDate,
        }
      : null,
    perspectiveId,
    availablePerspectives: Object.values(PERSPECTIVE_CATALOG),
    isFiltered,
    filterSummary,
    readiness,
    ocDiscovery,
    perspectiveProjection,
    performance,
    conformance,
    diagnostics,
    simulation,
    recommendations,
    realizationSummarySnapshot: valueRealization || null,
    capabilityTruthRegistry: PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY,
    engineDurationMs: Date.now() - startPerfMs,
  };
}
