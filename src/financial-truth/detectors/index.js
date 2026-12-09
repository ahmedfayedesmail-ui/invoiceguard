// InvoiceGuard Financial Truth — Extensible Leakage Detector Registry & Multi-Family Execution Coordinator

import { DETECTION_FAMILY } from '../contracts.js';
import { runDuplicateObligationDetectors } from './duplicate-obligations.js';
import { runCommercialDiscrepancyDetectors } from './commercial-discrepancies.js';
import { runApprovalControlFailureDetectors } from './approval-control-failures.js';
import { runPaymentReconciliationDetectors } from './payment-reconciliation-anomalies.js';
import { runProcessDrivenLeakageDetectors } from './process-driven-leakage.js';

export class LeakageDetectorRegistry {
  #detectors = new Map();

  constructor() {
    this.registerDetector({
      id: 'family-1-duplicate-obligations',
      family: DETECTION_FAMILY.DUPLICATE_AND_REPEATED_OBLIGATIONS,
      run: runDuplicateObligationDetectors,
    });
    this.registerDetector({
      id: 'family-2-commercial-discrepancies',
      family: DETECTION_FAMILY.COMMERCIAL_DISCREPANCIES,
      run: runCommercialDiscrepancyDetectors,
    });
    this.registerDetector({
      id: 'family-3-approval-control-failures',
      family: DETECTION_FAMILY.APPROVAL_AND_CONTROL_FAILURES,
      run: runApprovalControlFailureDetectors,
    });
    this.registerDetector({
      id: 'family-4-payment-reconciliation',
      family: DETECTION_FAMILY.PAYMENT_AND_RECONCILIATION_ANOMALIES,
      run: runPaymentReconciliationDetectors,
    });
    this.registerDetector({
      id: 'family-5-process-driven-leakage',
      family: DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE,
      run: runProcessDrivenLeakageDetectors,
    });
  }

  registerDetector({ id, family, run }) {
    if (!id || typeof run !== 'function') {
      throw new Error('ERR_INVALID_DETECTOR_REGISTRATION');
    }
    this.#detectors.set(String(id), { id: String(id), family, run });
  }

  listDetectors() {
    return [...this.#detectors.values()].map((d) => ({ id: d.id, family: d.family }));
  }

  executeAll({ truthGraph, processIntelligenceV1 = null, tenantContext, policyConfig = {} }) {
    const allFindings = [];
    const seenIds = new Set();

    // Run non-process families first so Family 5 can correlate cleanly against priorFindings
    const ordered = [...this.#detectors.values()].sort((a, b) => {
      const aProc = a.family === DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE ? 1 : 0;
      const bProc = b.family === DETECTION_FAMILY.PROCESS_DRIVEN_FINANCIAL_LEAKAGE ? 1 : 0;
      return aProc - bProc;
    });

    for (const det of ordered) {
      const results = det.run({
        truthGraph,
        processIntelligenceV1,
        priorFindings: allFindings,
        tenantContext,
        policyConfig,
      });
      for (const f of results || []) {
        if (!seenIds.has(f.findingId)) {
          seenIds.add(f.findingId);
          allFindings.push(f);
        }
      }
    }

    const severityOrder = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
    allFindings.sort((a, b) => {
      const sd = (severityOrder[b.severity] ?? 0) - (severityOrder[a.severity] ?? 0);
      if (sd !== 0) return sd;
      const ma = a.exposure.amountMinor ? BigInt(a.exposure.amountMinor) : 0n;
      const mb = b.exposure.amountMinor ? BigInt(b.exposure.amountMinor) : 0n;
      if (mb !== ma) return mb > ma ? 1 : -1;
      return a.findingId.localeCompare(b.findingId);
    });

    const countByFamily = {};
    const countBySeverity = {};
    for (const f of allFindings) {
      countByFamily[f.detectionFamily] = (countByFamily[f.detectionFamily] ?? 0) + 1;
      countBySeverity[f.severity] = (countBySeverity[f.severity] ?? 0) + 1;
    }

    return {
      totalFindings: allFindings.length,
      countByFamily,
      countBySeverity,
      findings: allFindings,
    };
  }
}

export function runFinancialLeakageEngine({
  truthGraph,
  processIntelligenceV1 = null,
  tenantContext,
  policyConfig = {},
  registry = new LeakageDetectorRegistry(),
} = {}) {
  return registry.executeAll({
    truthGraph,
    processIntelligenceV1,
    tenantContext,
    policyConfig,
  });
}
