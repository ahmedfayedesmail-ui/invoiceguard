// src/truth/engine.js
// Orchestrator: one input, one evidence envelope.
// Callers submit documents once; this module runs all checks and returns a single result.
 
import { canonicalise } from './canonical.js';
import { buildEntityGraph } from './entity-graph.js';
import { reconcile } from './reconcile.js';
import { analyseProcess } from './process-bridge.js';
import { computeTrustScore } from './trust.js';
import { sortFindings, summariseFindings } from '../core/evidence.js';
import { registryTrust } from '../core/currency.js';
 
export const ENGINE_SCHEMA = 'invoiceguard.financial-truth.v1';
 
export async function runFinancialTruth(input = {}, options = {}) {
  const datasetValidated = options.datasetValidated ?? false;
  const locale = options.locale ?? 'en';
 
  // 1. Normalise.
  const canonical = canonicalise(input);
 
  // 2. Build entity graph.
  const entityGraph = buildEntityGraph(canonical);
 
  // 3. Reconcile.
  const reconciliation = reconcile(canonical, { datasetValidated });
 
  // 4. Process analysis.
  const processResult = analyseProcess(canonical, { locale });
 
  // 5. Trust.
  const trust = computeTrustScore(canonical, reconciliation, processResult);
 
  // 6. Merge all findings; sort; summarise.
  const allFindings = sortFindings([...reconciliation.findings, ...processResult.findings]);
  const summary = summariseFindings(allFindings, { datasetValidated });
 
  // 7. Currency registry trust (always included; never merged with data quality).
  const currencyTrust = registryTrust();
 
  return Object.freeze({
    schema: ENGINE_SCHEMA,
    runId: canonical.runId,
    createdAt: canonical.createdAt,
    datasetValidated,
    canonical: { stats: canonical.stats, issues: canonical.issues },
    entityGraph: { entityCount: entityGraph.entityCount, edgeCount: entityGraph.edgeCount, orphanCount: entityGraph.orphanCount, conflictCount: entityGraph.conflictCount, issues: entityGraph.issues },
    reconciliation: { status: reconciliation.status, summary: reconciliation.summary, allocations: reconciliation.allocations },
    process: { status: processResult.status, comparable: processResult.comparable, eventCount: processResult.eventCount, safeguards: processResult.safeguards },
    findings: allFindings,
    findingSummary: summary,
    trust,
    currencyTrust: { internal: currencyTrust.internal.status, official: currencyTrust.official.status, statement: currencyTrust.statement },
    // Full sub-results for the detail view.
    _detail: options.includeDetail ? { canonical, entityGraph, reconciliation, processResult, currencyTrust } : null
  });
}
