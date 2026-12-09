// InvoiceGuard Financial Truth — Multi-Client Gestoría Forensic Workspace Manager
// Enforces hard client workspace isolation: imported files, truth graphs, cases, controls,
// value truth ledgers, and exports of one accounting client are never mixed with another.

import { ActionCenter } from '../../actions/action-center.js';
import { createTenantContext, formatMinorWithCurrency, PROCESSING_MODE } from '../../platform/contracts.js';
import { addMoneyMinorToMap } from '../contracts.js';
import { confirmForensicMappings, discoverForensicSchemas } from '../ingestion/schema-discovery-mapper.js';
import { FinancialCaseRegistry } from '../cases/financial-case-engine.js';
import { FinancialValueTruthLedger } from '../ledger/financial-value-truth-ledger.js';

export class GestoriaForensicWorkspaceManager {
  #firmId;
  #firmName;
  #clients = new Map(); // clientWorkspaceId -> isolated client session state

  constructor({ firmId = 'GESTORIA_DEFAULT', firmName = 'Gestoría Advisory Practice' } = {}) {
    this.#firmId = String(firmId).trim();
    this.#firmName = String(firmName).trim();
  }

  get firmMetadata() {
    return Object.freeze({
      firmId: this.#firmId,
      firmName: this.#firmName,
      clientCount: this.#clients.size,
    });
  }

  createClientWorkspace({
    clientWorkspaceId,
    clientName,
    legalEntityId = null,
    jurisdiction = 'ES',
    baseCurrency = 'EUR',
    consentGranted = true,
  } = {}) {
    const cleanId = String(clientWorkspaceId || '').trim();
    if (!cleanId) {
      const err = new Error('ERR_CLIENT_WORKSPACE_ID_REQUIRED');
      err.code = 'ERR_CLIENT_WORKSPACE_ID_REQUIRED';
      throw err;
    }
    if (this.#clients.has(cleanId)) {
      return this.getClientWorkspace(cleanId);
    }

    const tenantContext = createTenantContext({
      tenantId: `${this.#firmId}::${cleanId}`,
      legalEntityId: legalEntityId || cleanId,
      jurisdiction,
      baseCurrency,
      processingMode: PROCESSING_MODE.LOCAL_ZERO_EGRESS,
      consentGranted,
      externalAiAuthorized: false,
    });

    const session = {
      clientWorkspaceId: cleanId,
      clientName: String(clientName || cleanId).trim(),
      tenantContext,
      actionCenter: new ActionCenter([], {
        tenantId: tenantContext.tenantId,
        legalEntityId: tenantContext.legalEntityId,
      }),
      caseRegistry: new FinancialCaseRegistry({
        tenantId: tenantContext.tenantId,
        legalEntityId: tenantContext.legalEntityId,
        clientWorkspaceId: cleanId,
      }),
      valueTruthLedger: new FinancialValueTruthLedger({
        tenantId: tenantContext.tenantId,
        legalEntityId: tenantContext.legalEntityId,
        clientWorkspaceId: cleanId,
      }),
      sources: [],
      discoverySession: null,
      confirmedMappingSession: null,
      lastPipelineResult: null,
      createdAt: new Date().toISOString(),
    };
    this.#clients.set(cleanId, session);
    return this.getClientWorkspace(cleanId);
  }

  #assertClient(clientWorkspaceId) {
    const s = this.#clients.get(String(clientWorkspaceId || '').trim());
    if (!s) {
      const err = new Error(`ERR_UNKNOWN_CLIENT_WORKSPACE("${clientWorkspaceId}")`);
      err.code = 'ERR_UNKNOWN_CLIENT_WORKSPACE';
      throw err;
    }
    return s;
  }

  importClientSources(clientWorkspaceId, sources = []) {
    const s = this.#assertClient(clientWorkspaceId);
    s.sources = [...sources];
    s.discoverySession = discoverForensicSchemas({
      sources: s.sources,
      tenantContext: s.tenantContext,
    });
    s.confirmedMappingSession = null;
    s.lastPipelineResult = null;
    return s.discoverySession;
  }

  confirmAndRunClientAnalysis(clientWorkspaceId, {
    userMappingOverrides = {},
    confirmedBy = 'gestoria_accountant',
    policyConfig = {},
    runPipelineFn,
  } = {}) {
    const s = this.#assertClient(clientWorkspaceId);
    if (!s.discoverySession) {
      throw new Error(`ERR_NO_IMPORTED_SOURCES_IN_CLIENT("${clientWorkspaceId}")`);
    }
    s.confirmedMappingSession = confirmForensicMappings({
      discoverySession: s.discoverySession,
      userOverrides: userMappingOverrides,
      confirmedBy,
    });

    // Fresh isolated controls & value ledger per confirmed analysis run
    s.actionCenter = new ActionCenter([], {
      tenantId: s.tenantContext.tenantId,
      legalEntityId: s.tenantContext.legalEntityId,
    });
    s.caseRegistry = new FinancialCaseRegistry({
      tenantId: s.tenantContext.tenantId,
      legalEntityId: s.tenantContext.legalEntityId,
      clientWorkspaceId: s.clientWorkspaceId,
    });
    s.valueTruthLedger = new FinancialValueTruthLedger({
      tenantId: s.tenantContext.tenantId,
      legalEntityId: s.tenantContext.legalEntityId,
      clientWorkspaceId: s.clientWorkspaceId,
    });

    s.lastPipelineResult = runPipelineFn({
      sources: s.sources,
      mappingSession: s.confirmedMappingSession,
      tenantContext: s.tenantContext,
      clientWorkspaceId: s.clientWorkspaceId,
      actionCenter: s.actionCenter,
      caseRegistry: s.caseRegistry,
      valueTruthLedger: s.valueTruthLedger,
      policyConfig,
    });
    return s.lastPipelineResult;
  }

  transitionClientCase(clientWorkspaceId, caseId, transitionArgs) {
    const s = this.#assertClient(clientWorkspaceId);
    return s.caseRegistry.transitionCaseStatus(caseId, transitionArgs);
  }

  reviewClientControl(clientWorkspaceId, controlId, decisionArgs) {
    const s = this.#assertClient(clientWorkspaceId);
    return s.actionCenter.reviewPreDisbursementControl(controlId, decisionArgs);
  }

  confirmClientPreventedPayment(clientWorkspaceId, args) {
    const s = this.#assertClient(clientWorkspaceId);
    return s.valueTruthLedger.confirmPreventedPayment({
      ...args,
      actionCenter: s.actionCenter,
      truthGraph: s.lastPipelineResult?.truthGraph,
    });
  }

  confirmClientRecoveredAmount(clientWorkspaceId, args) {
    const s = this.#assertClient(clientWorkspaceId);
    return s.valueTruthLedger.confirmRecoveredAmount(args);
  }

  listClientIds() {
    return [...this.#clients.keys()];
  }

  getClientWorkspace(clientWorkspaceId) {
    const s = this.#assertClient(clientWorkspaceId);
    return Object.freeze({
      clientWorkspaceId: s.clientWorkspaceId,
      clientName: s.clientName,
      tenantContext: s.tenantContext,
      discoverySession: s.discoverySession,
      confirmedMappingSession: s.confirmedMappingSession,
      lastPipelineResult: s.lastPipelineResult,
      cases: s.caseRegistry.listCases(),
      preDisbursementControls: s.actionCenter.listPreDisbursementControls(),
      valueTruthSummary: s.valueTruthLedger.summarize(),
    });
  }

  /**
   * Returns sanitized firm-level portfolio metrics WITHOUT exposing any underlying vendor names,
   * document refs, row lineages, or IBANs across client workspaces.
   */
  getSanitizedPortfolioOverview() {
    const potByCur = new Map();
    const overByCur = new Map();
    const recByCur = new Map();
    const prevByCur = new Map();
    const simByCur = new Map();

    const clientSummaries = [];
    for (const s of this.#clients.values()) {
      const vt = s.valueTruthLedger.summarize();
      const cases = s.caseRegistry.listCases();
      const controls = s.actionCenter.listPreDisbursementControls();
      const coveragePct =
        s.confirmedMappingSession?.coverageMatrix?.coveragePct ??
        s.discoverySession?.coverageMatrix?.coveragePct ??
        0;

      for (const cs of vt.currencySummaries || []) {
        addMoneyMinorToMap(potByCur, cs.currency, cs.potentialExposureMinor);
        addMoneyMinorToMap(overByCur, cs.currency, cs.evidenceSupportedOverpaymentMinor);
        addMoneyMinorToMap(recByCur, cs.currency, cs.confirmedRecoveredAmountMinor);
        addMoneyMinorToMap(prevByCur, cs.currency, cs.verifiedPreventedPaymentMinor);
        addMoneyMinorToMap(simByCur, cs.currency, cs.simulatedOrHypotheticalSavingsMinor);
      }

      clientSummaries.push({
        clientWorkspaceId: s.clientWorkspaceId,
        clientName: s.clientName,
        jurisdiction: s.tenantContext.jurisdiction,
        baseCurrency: s.tenantContext.baseCurrency,
        auditStatus: s.lastPipelineResult
          ? coveragePct >= 80
            ? 'ANALYZED_HIGH_COVERAGE'
            : 'ANALYZED_PARTIAL_COVERAGE'
          : s.discoverySession
            ? 'PENDING_MAPPING_CONFIRMATION'
            : 'NO_FILES_UPLOADED',
        coveragePct,
        totalFindings: s.lastPipelineResult?.leakageResult?.totalFindings ?? 0,
        openCaseCount: cases.length,
        holdControlCount: controls.filter((c) => c.recommendedOutcome === 'HOLD_FOR_HUMAN_REVIEW').length,
        currencySummaries: vt.currencySummaries,
      });
    }

    const fmtMap = (m) =>
      [...m.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([currency, minor]) => ({
          currency,
          amountMinor: minor.toString(),
          formatted: formatMinorWithCurrency(minor, currency),
        }));

    return {
      firmId: this.#firmId,
      firmName: this.#firmName,
      totalClients: clientSummaries.length,
      crossClientIsolationPolicy: 'HARD_ISOLATED_WORKSPACES_NO_RECORD_CROSSOVER',
      portfolioTotalsSeparatedByCurrencyAndCategory: {
        potentialExposure: fmtMap(potByCur),
        evidenceSupportedOverpayment: fmtMap(overByCur),
        confirmedRecoveredAmount: fmtMap(recByCur),
        verifiedPreventedPayment: fmtMap(prevByCur),
        simulatedOrHypotheticalSavings: fmtMap(simByCur),
      },
      clients: clientSummaries,
    };
  }
}
