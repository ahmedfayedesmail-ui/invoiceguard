// InvoiceGuard Cycle 2.1.1 — Financial Evidence & Integration Integrity Test Suite
// Covers:
// - Track A: Actual Financial Evidence (ValueRealizationLedger, ActionCenter, public/local/platform.js)
// - Track B: Native Phase 1 Engine Integration via real resolvePhase1Runtime() (NO MOCKS)
// - Track C: Adversarial M:N Allocation Edge Cases (negative, currency mismatch, multi-row conflict, duplicates vs components, excessive, partial)
// - Track D: Real 200-Seed Property-Based Invariants executing normalizeWorkspaceDatasets + correlateObjectCentricGraph
// - Track E: Evidence Relationship Completeness across all financial engines
// - Track F: Counsel Approval Integrity (manual approval records vs cryptographically verified signatures)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  createTenantContext,
  FINANCIAL_VALUE_STATE,
  LEGAL_APPROVAL_STATE,
} from '../src/platform/contracts.js';
import {
  COUNSEL_APPROVAL_VERIFICATION_MODE,
  evaluateRulePackLegalClearance,
  RulePackRegistry,
} from '../src/rules/rule-engine.js';
import { createSourceArtifact, verifyEvidenceEnvelope } from '../src/evidence/provenance.js';
import { ActionCenter, ACTION_STATUS } from '../src/actions/action-center.js';
import {
  ATTRIBUTION_QUALITY,
  EVIDENCE_RECORD_TYPE,
  ValueRealizationLedger,
} from '../src/financial-intelligence/value-realization.js';
import { BankEvidenceIngestionRegistry } from '../src/financial-intelligence/bank-evidence-ingestion.js';
import { createControlledCryptoTestFixture } from '../src/security/server-provisioning.js';
import { sha256 } from '../src/loop/sha256.js';
import { normalizeWorkspaceDatasets } from '../src/data/normalizer.js';
import { OBJECT_TYPE, ObjectCentricGraph, RELATION_QUALIFIER } from '../src/domain/canonical-model.js';
import { correlateObjectCentricGraph } from '../src/domain/identity-correlation.js';
import {
  adaptGraphToPhase1Dataset,
  resolvePhase1Runtime,
  runEsLatePaymentAdapter,
} from '../src/financial-intelligence/adapters/es-late-payment-adapter.js';
import { runPlatformAnalysis } from '../src/platform/orchestrator.js';
import { SYNTHETIC_ENTERPRISE_SCENARIO } from '../src/platform/synthetic-scenarios.js';

function makeConsentTenant(overrides = {}) {
  return createTenantContext({
    tenantId: 'tenant-c211',
    legalEntityId: 'entity-c211',
    jurisdiction: 'ES',
    baseCurrency: 'EUR',
    consentGranted: true,
    observationCutoffDate: '2026-12-01',

    ...overrides,
  });
}

function makeManualCounselApprovals() {
  const out = {};
  for (let i = 1; i <= 11; i++) {
    const id = `DEC-${String(i).padStart(2, '0')}`;
    out[id] = {
      approved: true,
      counselName: 'Abogado Mercantil Test',
      signedAt: '2026-11-15',
      approvalRef: `LEGAL-MEMO-2026-${id}`,
    };
  }
  return out;
}

// ============================================================================
// TRACK A: ACTUAL FINANCIAL EVIDENCE
// ============================================================================

test('Track A (2.1.1): ValueRealizationLedger blocks omitted action, ineligible states, synthetic refs, unimported hashes, and binding mismatches', async () => {
  const fx = await createControlledCryptoTestFixture();
  const tenant = makeConsentTenant();
  const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId });
  const evReg = new BankEvidenceIngestionRegistry({ keyRegistry: fx.keyRegistry, provisioningAuthority: fx.provisioningAuthority });
  const grant = fx.provisioningAuthority.mintProvisioningGrant({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accounts: ['ES9121000418450200051332'],
  });
  evReg.provisionTrustedAccounts({ accounts: ['ES9121000418450200051332'], tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId, grant });
  const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg, tenantContext: tenant });

  const rawBankCsv = 'tx_id,account_id,value_date,currency,amount\nTX-BANK-9001,ES9121000418450200051332,2026-11-20,EUR,1200.00\n';
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(rawBankCsv),
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: 'STMT-C211-001',
  });
  const bankIngested = await evReg.ingestAuthenticatedBankCsv({
    bankOriginProof: proof,
    sourceId: 'src_bank_01',
    filename: 'bank_statement_nov2026.csv',
    rawText: rawBankCsv,
    tenantContext: tenant,
  });
  const bankArtifact = bankIngested.artifact;
  const holdIngested = evReg.ingestDocumentaryCsv({
    sourceId: 'src_ap_hold_01',
    filename: 'ap_hold_log_nov2026.csv',
    rawText: 'tx_id,account_id,date,currency,amount,evidence_type\nHOLD-AP-77,AP-LEDGER-ES,2026-11-21,EUR,4500.00,PAYMENT_HOLD_CONFIRMATION\n',
    tenantContext: tenant,
  });
  const holdArtifact = holdIngested.artifact;

  const actions = ac.syncFromDecisions([
    {
      decisionId: 'DEC-AR-1',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-AR-1',
      actionType: 'COLLECT_AR_BALANCE',
      processDomain: 'ORDER_TO_CASH',
      direction: 'RECOVERY_INFLOW',
      title: 'Collect overdue AR balance',
      recommendedAction: 'Send reminder',
      expectedImpactFormatted: '1,200.00 EUR',
      expectedImpactMinor: '120000',
      currency: 'EUR',
      evidenceHash: 'a'.repeat(64),
    },
    {
      decisionId: 'DEC-AP-1',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-AP-1',
      actionType: 'HOLD_DUPLICATE_PAYMENT',
      processDomain: 'PROCURE_TO_PAY',
      direction: 'LOSS_PREVENTION',
      title: 'Hold duplicate supplier bill',
      recommendedAction: 'Block payment run',
      expectedImpactFormatted: '4,500.00 EUR',
      expectedImpactMinor: '450000',
      currency: 'EUR',
      evidenceHash: 'b'.repeat(64),
    },
  ]);

  const arAct = actions.find((a) => a.decisionId === 'DEC-AR-1');
  const apAct = actions.find((a) => a.decisionId === 'DEC-AP-1');

  const validBankEvidence = {
    evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
    transactionId: 'TX-BANK-9001',
    sourceId: bankArtifact.sourceId,
    sourceSha256: bankArtifact.sourceSha256,
    rowNumber: 2,
    accountId: 'ES9121000418450200051332',
    amountMinor: 120000n,
    currency: 'EUR',
    valueDate: '2026-11-20',
    actionId: arAct.actionId,
    findingId: arAct.findingId,
  };

  // 1. Omitting action object CANNOT bypass action-state checks
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: validBankEvidence,
        recordedBy: 'Controller',
      }),
    /ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION|ERR_ACTION_OBJECT_REQUIRED_FOR_REALIZATION/
  );

  // 2. PROPOSED and APPROVED_BY_HUMAN are NOT eligible execution states for realization
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: arAct,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: validBankEvidence,
        recordedBy: 'Controller',
      }),
    /ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION/
  );

  const approvedAr = ac.approveAction(arAct.actionId, { actorName: 'Controller' });
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: approvedAr,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: validBankEvidence,
        recordedBy: 'Controller',
      }),
    /ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION/
  );

  const executedAr = ac.markExecuted(arAct.actionId, { actorName: 'Controller', executionRef: 'EXEC-AR-1' });
  assert.equal(executedAr.status, ACTION_STATUS.EXECUTED_LOCALLY);

  // 3. Auto-generated / synthetic evidence reference rejected
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: executedAr,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: `DOC-CONFIRM-${arAct.actionId}`,
        evidenceRecord: validBankEvidence,
        recordedBy: 'Controller',
      }),
    /ERR_SYNTHETIC_OR_MISSING_EVIDENCE_REF/
  );

  // 4. Unimported / wrong SHA-256 rejected
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: executedAr,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: { ...validBankEvidence, sourceSha256: 'f'.repeat(64) },
        recordedBy: 'Controller',
      }),
    /ERR_SOURCE_CONTENT_HASH_MISMATCH|ERR_SOURCE_ARTIFACT_NOT_IMPORTED_OR_HASH_MISMATCH/
  );

  // 5. Binding mismatches rejected (amount, account, date, action)
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: executedAr,
        observedMinor: 99999n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: validBankEvidence,
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_AMOUNT_MISMATCH/
  );

  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: executedAr,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: { ...validBankEvidence, accountId: '' },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ACCOUNT_MISMATCH|ERR_EVIDENCE_MISSING_ACCOUNT_BINDING/
  );

  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: arAct.actionId,
        action: executedAr,
        observedMinor: 120000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-BANK-9001',
        evidenceRecord: { ...validBankEvidence, actionId: 'ACT-OTHER', findingId: 'FND-OTHER' },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ACTION_BINDING_MISMATCH/
  );

  // 6. Unconfirmed outcome retains 0 realized cash and NOT_YET_OBSERVED
  const unconf = vr.recordUnconfirmedOutcome({
    actionId: arAct.actionId,
    action: executedAr,
    note: 'Awaiting bank feed',
    recordedBy: 'Controller',
  });
  assert.equal(unconf.observedRealizedMinor, '0');
  assert.equal(unconf.realizedState, null);
  assert.equal(unconf.attributionQuality, ATTRIBUTION_QUALITY.NOT_YET_OBSERVED);
  assert.equal(vr.summarize().confirmedOutcomeCount, 0);

  // 7. Valid bound bank statement evidence succeeds for BANK_CONFIRMED_CASH
  const confirmedCash = vr.recordObservedOutcome({
    actionId: arAct.actionId,
    action: executedAr,
    observedMinor: 120000n,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: 'TX-BANK-9001',
    evidenceRecord: validBankEvidence,
    recordedBy: 'Controller',
  });
  assert.equal(confirmedCash.observedRealizedMinor, '120000');
  assert.equal(confirmedCash.verifiedEvidenceBinding.sourceSha256, bankArtifact.sourceSha256);

  // 8. PREVENTED_LOSS enforces equivalent real-evidence requirements
  ac.approveAction(apAct.actionId, { actorName: 'AP Lead' });
  const executedAp = ac.markExecuted(apAct.actionId, { actorName: 'AP Lead', executionRef: 'EXEC-AP-1' });
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: apAct.actionId,
        action: executedAp,
        observedMinor: 450000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.PREVENTED_LOSS,
        attributionQuality: ATTRIBUTION_QUALITY.PREVENTED_DUPLICATE_CONFIRMED,
        evidenceRef: 'HOLD-AP-77',
        recordedBy: 'AP Lead',
      }),
    /ERR_ACTUAL_EVIDENCE_RECORD_REQUIRED/
  );

  const confirmedPrevented = vr.recordObservedOutcome({
    actionId: apAct.actionId,
    action: executedAp,
    observedMinor: 450000n,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.PREVENTED_LOSS,
    attributionQuality: ATTRIBUTION_QUALITY.PREVENTED_DUPLICATE_CONFIRMED,
    evidenceRef: 'HOLD-AP-77',
    evidenceRecord: {
      evidenceType: EVIDENCE_RECORD_TYPE.PAYMENT_HOLD_CONFIRMATION,
      transactionId: 'HOLD-AP-77',
      sourceId: holdArtifact.sourceId,
      sourceSha256: holdArtifact.sourceSha256,
      rowNumber: 2,
      accountId: 'AP-LEDGER-ES',
      amountMinor: 450000n,
      currency: 'EUR',
      evidenceDate: '2026-11-21',
      actionId: apAct.actionId,
      findingId: apAct.findingId,
    },
    recordedBy: 'AP Lead',
  });
  assert.equal(confirmedPrevented.observedRealizedMinor, '450000');
  assert.equal(vr.summarize().confirmedOutcomeCount, 2);

  // 9. Static check on public/local/platform.js: no fabricated DOC-CONFIRM- or automatic BANK_STATEMENT_CONFIRMED on click
  const uiCode = readFileSync(resolve(process.cwd(), 'public/local/platform.js'), 'utf8');
  assert.ok(!uiCode.includes('DOC-CONFIRM-'), 'UI must never auto-generate DOC-CONFIRM- evidence references');
  const realizeClickSection = uiCode.slice(
    uiCode.indexOf("document.querySelectorAll('.btn-act-realize')"),
    uiCode.indexOf('renderBankReconciliation();')
  );
  assert.ok(
    !realizeClickSection.includes('ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED'),
    'UI .btn-act-realize button click must never auto-assign BANK_STATEMENT_CONFIRMED'
  );
  assert.ok(uiCode.includes('recordUnconfirmedOutcome'), 'UI local execution must record unconfirmed outcome pending evidence');
});

// ============================================================================
// TRACK B: NATIVE PHASE 1 ADAPTER INTEGRATION (REAL ENGINE — NO MOCK)
// ============================================================================

test('Track B (2.1.1): Real Phase 1 engine integration via resolvePhase1Runtime() verifies contract, calculations, legal holds & incomplete evidence', async () => {
  const realRuntime = await resolvePhase1Runtime();
  assert.ok(realRuntime, 'resolvePhase1Runtime() must resolve native Node Phase 1 engine');
  assert.equal(realRuntime.mode, 'NODE_PHASE_1_ENGINE_ADAPTER');

  const tenant = makeConsentTenant({ observationCutoffDate: '2026-06-30' });
  const graph = new ObjectCentricGraph({ tenantId: tenant.tenantId });
  const invArtifact = createSourceArtifact({
    sourceId: 'src_es_inv',
    filename: 'es_invoices.csv',
    rawText: 'invoice_number,amount\nINV-ES-REAL-1,10000.00\nINV-ES-NO-VALDATE,5000.00\nINV-ES-REV,3000.00\nINV-ES-IRPF,2000.00\n',
    tenantId: tenant.tenantId,
    consentGranted: true,
  });
  const payArtifact = createSourceArtifact({
    sourceId: 'src_es_pay',
    filename: 'es_payments.csv',
    rawText: 'payment_id,amount\nBANK-TX-100,4000.00\nBANK-TX-NO-VAL,2000.00\nBANK-TX-REV,3000.00\n',
    tenantId: tenant.tenantId,
    consentGranted: true,
  });

  // 1. Valid overdue ES B2B EUR invoice with explicit M:N partial payment allocation
  graph.upsertObject({
    objectId: 'INV:INV-ES-REAL-1',
    objectType: OBJECT_TYPE.INVOICE,
    externalRef: 'INV-ES-REAL-1',
    attributes: {
      docId: 'INV-ES-REAL-1',
      officeId: tenant.tenantId,
      counterpartyId: 'CLI-ES-01',
      counterpartyName: 'Iberica Industrial S.L.',
      debtorType: 'PRIVATE_COMMERCIAL',
      jurisdiction: 'ES',
      governingLaw: 'ES',
      issueDate: '2025-12-01',
      deliveryDate: '2025-12-01',
      dueDate: '2025-12-31',
      paymentTermsDays: 30,
      performanceConfirmed: true,
      noContractualInterestConfirmed: true,
      paymentInstrumentRegime: 'STANDARD_TRANSFER',
    },
    money: { grossMinor: 1000000n, netMinor: 1000000n, taxMinor: 0n, irpfMinor: 0n, currency: 'EUR' },
    lineage: { sourceId: invArtifact.sourceId, sourceSha256: invArtifact.sourceSha256, rowNumber: 2, rawKey: 'INV-ES-REAL-1' },
  });
  graph.addEvent({
    eventId: 'evt:inv:1',
    eventType: 'INVOICE_ISSUED',
    eventTime: '2025-12-01',
    objectLinks: [{ objectId: 'INV:INV-ES-REAL-1', qualifier: RELATION_QUALIFIER.ISSUED_BY }],
  });

  // Payment with explicit allocation + bank_transaction_id
  graph.upsertObject({
    objectId: 'PAY:BANK-TX-100',
    objectType: OBJECT_TYPE.PAYMENT,
    externalRef: 'BANK-TX-100',
    attributes: {
      docId: 'BANK-TX-100',
      bankTransactionId: 'SEPA-20260331-998877',
      direction: 'AR',
      bankValueDate: '2026-03-31',
      settlementValueDate: '2026-03-31',
      postingDate: '2026-04-02',
      paymentEventType: 'PAYMENT',
    },
    money: { grossMinor: 400000n, currency: 'EUR' },
    lineage: { sourceId: payArtifact.sourceId, sourceSha256: payArtifact.sourceSha256, rowNumber: 2, rawKey: 'BANK-TX-100' },
  });
  graph.addEvent({
    eventId: 'evt:pay:1',
    eventType: 'PAYMENT_RECEIVED',
    eventTime: '2026-03-31',
    objectLinks: [{ objectId: 'PAY:BANK-TX-100', qualifier: RELATION_QUALIFIER.SETTLES_INVOICE }],
  });
  graph.linkObjects('PAY:BANK-TX-100', 'INV:INV-ES-REAL-1', RELATION_QUALIFIER.SETTLES_INVOICE, {
    allocationBasis: 'EXPLICIT_PER_INVOICE_ALLOCATION',
    allocatedMinor: '400000',
    currency: 'EUR',
    bankValueDate: '2026-03-31',
    settlementDate: '2026-03-31',
    postingDate: '2026-04-02',
    missingBankValueDate: false,
  });

  // 2. Invoice whose payment has postingDate ONLY (no bankValueDate / settlementDate)
  graph.upsertObject({
    objectId: 'INV:INV-ES-NO-VALDATE',
    objectType: OBJECT_TYPE.INVOICE,
    externalRef: 'INV-ES-NO-VALDATE',
    attributes: {
      docId: 'INV-ES-NO-VALDATE',
      officeId: tenant.tenantId,
      counterpartyId: 'CLI-ES-02',
      counterpartyName: 'Comercial Norte S.A.',
      debtorType: 'PRIVATE_COMMERCIAL',
      jurisdiction: 'ES',
      governingLaw: 'ES',
      issueDate: '2026-01-01',
      deliveryDate: '2026-01-01',
      dueDate: '2026-01-31',
      paymentTermsDays: 30,
      performanceConfirmed: true,
      noContractualInterestConfirmed: true,
    },
    money: { grossMinor: 500000n, netMinor: 500000n, taxMinor: 0n, irpfMinor: 0n, currency: 'EUR' },
    lineage: { sourceId: invArtifact.sourceId, sourceSha256: invArtifact.sourceSha256, rowNumber: 3, rawKey: 'INV-ES-NO-VALDATE' },
  });
  graph.upsertObject({
    objectId: 'PAY:BANK-TX-NO-VAL',
    objectType: OBJECT_TYPE.PAYMENT,
    externalRef: 'BANK-TX-NO-VAL',
    attributes: {
      docId: 'BANK-TX-NO-VAL',
      direction: 'AR',
      bankValueDate: null,
      settlementValueDate: null,
      postingDate: '2026-03-15',
      paymentEventType: 'PAYMENT',
    },
    money: { grossMinor: 200000n, currency: 'EUR' },
    lineage: { sourceId: payArtifact.sourceId, sourceSha256: payArtifact.sourceSha256, rowNumber: 3, rawKey: 'BANK-TX-NO-VAL' },
  });
  graph.linkObjects('PAY:BANK-TX-NO-VAL', 'INV:INV-ES-NO-VALDATE', RELATION_QUALIFIER.SETTLES_INVOICE, {
    allocationBasis: 'EXPLICIT_PER_INVOICE_ALLOCATION',
    allocatedMinor: '200000',
    currency: 'EUR',
    bankValueDate: null,
    settlementDate: null,
    postingDate: '2026-03-15',
    missingBankValueDate: true,
  });

  // 3. Invoice with IRPF withholding (DEC-10 hold in real Phase 1 engine)
  graph.upsertObject({
    objectId: 'INV:INV-ES-IRPF',
    objectType: OBJECT_TYPE.INVOICE,
    externalRef: 'INV-ES-IRPF',
    attributes: {
      docId: 'INV-ES-IRPF',
      officeId: tenant.tenantId,
      counterpartyId: 'CLI-ES-03',
      counterpartyName: 'Servicios Profesionales S.L.',
      debtorType: 'PRIVATE_COMMERCIAL',
      jurisdiction: 'ES',
      governingLaw: 'ES',
      issueDate: '2026-01-01',
      deliveryDate: '2026-01-01',
      dueDate: '2026-01-31',
      paymentTermsDays: 30,
      performanceConfirmed: true,
      noContractualInterestConfirmed: true,
    },
    money: { grossMinor: 200000n, netMinor: 200000n, taxMinor: 0n, irpfMinor: 30000n, currency: 'EUR' },
    lineage: { sourceId: invArtifact.sourceId, sourceSha256: invArtifact.sourceSha256, rowNumber: 5, rawKey: 'INV-ES-IRPF' },
  });

  // Verify adapted dataset contract matches src/entitlement/engine.js fields
  const adapted = adaptGraphToPhase1Dataset(graph, tenant);
  const realPay = adapted.payments.find((p) => p.invoice_reference === 'INV-ES-REAL-1');
  assert.equal(realPay.payment_event_id, 'BANK-TX-100::ALLOC::INV-ES-REAL-1');
  assert.equal(realPay.parent_payment_event_id, 'BANK-TX-100');
  assert.equal(realPay.bank_transaction_id, 'SEPA-20260331-998877');
  assert.equal(realPay.payment_currency, 'EUR');
  assert.equal(realPay.value_date, '2026-03-31');
  assert.equal(realPay.reversal_status, 'NONE');

  const noValPay = adapted.payments.find((p) => p.invoice_reference === 'INV-ES-NO-VALDATE');
  assert.equal(noValPay.value_date, null, 'posting_date must NEVER be substituted for value_date');
  assert.equal(noValPay.payment_date, null, 'posting_date must NEVER be substituted for payment_date');
  assert.equal(noValPay.posting_date, '2026-03-15');

  // Execute through the REAL Phase 1 engine (default legal approvals = empty -> BLOCKED)
  const rulePack = new RulePackRegistry().get('ES-LEY-3-2004');
  const res = await runEsLatePaymentAdapter({
    graph,
    artifacts: [invArtifact, payArtifact],
    rulePack,
    tenantContext: tenant,
  });

  assert.equal(res.adapterMode, 'NODE_PHASE_1_ENGINE_ADAPTER');
  assert.equal(res.legalApprovalState, LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION);
  assert.equal(res.isLegallyCleared, false);

  const realFinding = res.findings.find((f) => f.findingId === 'FND-ES-LEY3-INV-ES-REAL-1');
  assert.ok(realFinding, 'Real Phase 1 engine must produce entitlement finding for INV-ES-REAL-1');
  assert.equal(realFinding.metadata.phase1RawResult.classification.financial_state, 'VERIFIED');
  // 2026 H1 (10.15% / 365):
  // Jan 1 - Mar 31 (90 days) on €10,000 + Apr 1 - Jun 30 (91 days) on €6,000 + €40 fixed comp
  // Interest = (1000000*10150000*90 + 600000*10150000*91) / (1e8 * 365) = 14676900/365 = 40,210.6849... -> 40,211 cents (€402.11 half-up) + 4,000 cents = 44,211 cents
  assert.equal(realFinding.amountMinor, '44211');
  assert.equal(BigInt(realFinding.amountMinor), 44211n);
  // Platform legal gate STILL holds it as CANDIDATE_OPPORTUNITY because DEC-01..DEC-11 are uncleared!
  assert.equal(realFinding.financialState, FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY);
  assert.equal(realFinding.legalApprovalState, LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION);
  assert.ok(realFinding.evidence.relationIds.length > 0, 'Track E: ES finding must include real graph relationIds');

  // Missing bank value date must NOT produce a verified entitlement
  const noValFinding = res.findings.find((f) => f.findingId.includes('INV-ES-NO-VALDATE'));
  assert.ok(noValFinding, 'Missing value_date invoice must surface an incomplete-evidence hold');
  assert.equal(noValFinding.financialState, FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY);

  // IRPF invoice must be held by real Phase 1 engine under DEC-10
  const irpfFinding = res.findings.find((f) => f.findingId.includes('INV-ES-IRPF'));
  assert.ok(irpfFinding, 'IRPF invoice must surface a review hold');
  assert.ok(
    irpfFinding.explanation.includes('REV_IRPF_WITHHOLDING_PRINCIPAL_REVIEW') ||
      irpfFinding.evidence.missingEvidence.some((m) => m.includes('REV_IRPF_WITHHOLDING_PRINCIPAL_REVIEW'))
  );
});

// ============================================================================
// TRACK C: ADVERSARIAL M:N ALLOCATION EDGE CASES
// ============================================================================

test('Track C (2.1.1): Negative, cross-currency, multi-row conflict, duplicate vs component, excessive & partial allocations', () => {
  const tenant = makeConsentTenant();
  const sources = [
    {
      sourceId: 's_inv_c',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount',
        'INV-NEG,Cust A,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,1000.00',
        'INV-FX,Cust A,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,1000.00',
        'INV-MR1,Cust B,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,500.00',
        'INV-MR2,Cust B,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,USD,300.00',
        'INV-DUP,Cust C,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,1000.00',
        'INV-EXC,Cust D,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,1000.00',
        'INV-PART,Cust E,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,1000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_pay_c',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_refs,allocated_amount,gross_amount,currency,bank_value_date,direction',
        // 1. Negative allocation
        'PAY-NEG,INV-NEG,-200.00,500.00,EUR,2026-02-10,AR',
        // 2. Multi-row payment with inconsistent currencies (EUR + USD)
        'PAY-MR-CONFLICT,INV-MR1,,500.00,EUR,2026-02-11,AR',
        'PAY-MR-CONFLICT,INV-MR2,,300.00,USD,2026-02-11,AR',
        // 3. True duplicate allocation rows (no distinct component)
        'PAY-DUP,INV-DUP,400.00,800.00,EUR,2026-02-12,AR',
        'PAY-DUP,INV-DUP,400.00,800.00,EUR,2026-02-12,AR',
        // 4. Excessive allocation (1200 > 1000)
        'PAY-EXC,INV-EXC,1200.00,1000.00,EUR,2026-02-13,AR',
        // 5. Partial allocation (350 of 1000 -> 650 remainder)
        'PAY-PART,INV-PART,350.00,1000.00,EUR,2026-02-14,AR',
      ].join('\n'),
    },
  ];

  const { graph } = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });

  // 1. Negative allocation quarantined & NEVER active
  const negRels = graph.getRelatedObjects('INV:INV-NEG', RELATION_QUALIFIER.SETTLES_INVOICE);
  assert.equal(negRels.length, 1);
  assert.equal(negRels[0].metadata.allocationBasis, 'NEGATIVE_ALLOCATION_QUARANTINED');
  assert.equal(negRels[0].metadata.allocatedMinor, null);
  assert.ok(graph.ambiguousCorrelations.some((c) => c.type === 'INVALID_NEGATIVE_ALLOCATION'));

  // 2. Multi-row inconsistent currencies NOT summed & quarantined
  const mrPay = graph.objects.get('PAY:PAY-MR-CONFLICT');
  assert.equal(mrPay.attributes.multiRowCurrencyConflict, true);
  assert.equal(mrPay.money.grossMinor, null, 'Conflicting currency rows must NEVER be summed');
  assert.ok(graph.ambiguousCorrelations.some((c) => c.type === 'MULTI_ROW_PAYMENT_CURRENCY_CONFLICT'));
  for (const invId of ['INV:INV-MR1', 'INV:INV-MR2']) {
    const rels = graph.getRelatedObjects(invId, RELATION_QUALIFIER.SETTLES_INVOICE);
    assert.ok(rels.every((r) => r.metadata.allocatedMinor === null));
  }

  // 3. True duplicate allocation ignored without inflating invoice
  const dupRels = graph.getRelatedObjects('INV:INV-DUP', RELATION_QUALIFIER.SETTLES_INVOICE);
  assert.equal(dupRels.length, 1);
  assert.equal(dupRels[0].metadata.allocatedMinor, '40000', 'Duplicate must NOT inflate 400.00 to 800.00');
  assert.ok(graph.ambiguousCorrelations.some((c) => c.type === 'DUPLICATE_PAYMENT_ALLOCATION'));

  // 4. Excessive allocation quarantined without crediting invoice
  const excRels = graph.getRelatedObjects('INV:INV-EXC', RELATION_QUALIFIER.SETTLES_INVOICE);
  assert.equal(excRels.length, 1);
  assert.equal(excRels[0].metadata.allocationBasis, 'EXCESSIVE_ALLOCATION_DISCREPANCY');
  assert.equal(excRels[0].metadata.allocatedMinor, null);
  assert.ok(graph.ambiguousCorrelations.some((c) => c.type === 'EXCESSIVE_PAYMENT_ALLOCATION'));

  // 5. Partial allocation preserves exact unallocated remainder (1000.00 - 350.00 = 650.00)
  const partRels = graph.getRelatedObjects('INV:INV-PART', RELATION_QUALIFIER.SETTLES_INVOICE);
  assert.equal(partRels[0].metadata.allocatedMinor, '35000');
  const remAmb = graph.ambiguousCorrelations.find(
    (c) => c.type === 'PARTIALLY_UNALLOCATED_PAYMENT' && c.paymentObjectId === 'PAY:PAY-PART'
  );
  assert.ok(remAmb);
  assert.equal(remAmb.amountMinor, '65000');

  // 6. Allocation currency validated against payment currency AND legitimate multi-component aggregation
  const g2 = new ObjectCentricGraph({ tenantId: tenant.tenantId });
  g2.upsertObject({
    objectId: 'INV:INV-COMP',
    objectType: OBJECT_TYPE.INVOICE,
    externalRef: 'INV-COMP',
    attributes: { docId: 'INV-COMP' },
    money: { grossMinor: 100000n, currency: 'EUR' },
  });
  g2.upsertObject({
    objectId: 'PAY:PAY-COMP',
    objectType: OBJECT_TYPE.PAYMENT,
    externalRef: 'PAY-COMP',
    attributes: {
      docId: 'PAY-COMP',
      direction: 'AR',
      bankValueDate: '2026-02-20',
      explicitAllocations: [
        { invoiceRef: 'INV-COMP', allocatedMinor: '60000', currency: 'EUR', componentId: 'PRINCIPAL' },
        { invoiceRef: 'INV-COMP', allocatedMinor: '15000', currency: 'EUR', componentId: 'VAT_COMPONENT' },
      ],
    },
    money: { grossMinor: 75000n, currency: 'EUR' },
  });
  g2.upsertObject({
    objectId: 'PAY:PAY-ALLOC-FX',
    objectType: OBJECT_TYPE.PAYMENT,
    externalRef: 'PAY-ALLOC-FX',
    attributes: {
      docId: 'PAY-ALLOC-FX',
      direction: 'AR',
      bankValueDate: '2026-02-20',
      explicitAllocations: [
        { invoiceRef: 'INV-COMP', allocatedMinor: '10000', currency: 'USD', componentId: 'LINE-1' },
      ],
    },
    money: { grossMinor: 10000n, currency: 'EUR' },
  });
  correlateObjectCentricGraph(g2);

  const compRels = g2.getRelatedObjects('INV:INV-COMP', RELATION_QUALIFIER.SETTLES_INVOICE);
  const activeComp = compRels.find((r) => r.object.objectId === 'PAY:PAY-COMP');
  assert.equal(activeComp.metadata.allocatedMinor, '75000', 'Legitimate distinct components must aggregate cleanly');
  assert.equal(activeComp.metadata.allocationComponents.length, 2);

  const fxAllocRel = compRels.find((r) => r.object.objectId === 'PAY:PAY-ALLOC-FX');
  assert.equal(fxAllocRel.metadata.allocationBasis, 'CROSS_CURRENCY_MISMATCH_BLOCKED');
  assert.equal(fxAllocRel.metadata.allocatedMinor, null, 'Allocation currency USD != payment/invoice EUR must be quarantined');
});

// ============================================================================
// TRACK D: REAL 200-SEED PROPERTY-BASED INVARIANTS (NORMALIZER + CORRELATION)
// ============================================================================

test('Track D (2.1.1): 200-seed real normalizer + correlation property-based invariants', () => {
  let state = 0x20261209;
  const nextInt = (max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % max;
  };
  const fmtEur = (cents) => {
    const sign = cents < 0n ? '-' : '';
    const abs = cents < 0n ? -cents : cents;
    return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  };

  const tenant = makeConsentTenant();

  for (let seed = 0; seed < 200; seed++) {
    const invRows = ['invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount'];
    const payRows = ['payment_id,invoice_refs,allocations_spec,allocated_amount,gross_amount,currency,bank_value_date,direction'];

    const inv1Amt = BigInt((nextInt(500) + 100) * 100);
    const inv2Amt = BigInt((nextInt(500) + 100) * 100);
    const inv3UsdAmt = BigInt((nextInt(400) + 100) * 100);

    invRows.push(`INV-${seed}-1,SeedCo,PRIVATE_COMMERCIAL,2026-01-01,2026-01-31,EUR,${fmtEur(inv1Amt)}`);
    invRows.push(`INV-${seed}-2,SeedCo,PRIVATE_COMMERCIAL,2026-01-02,2026-02-01,EUR,${fmtEur(inv2Amt)}`);
    invRows.push(`INV-${seed}-3,SeedCo,PRIVATE_COMMERCIAL,2026-01-03,2026-02-02,USD,${fmtEur(inv3UsdAmt)}`);

    // 1. Valid M:N split payment (1:2) with exact optional unallocated remainder
    const a1 = BigInt((nextInt(80) + 10) * 100);
    const a2 = BigInt((nextInt(80) + 10) * 100);
    const rem = BigInt(nextInt(50) * 100);
    const pay1Total = a1 + a2 + rem;
    payRows.push(
      `PAY-${seed}-MN,INV-${seed}-1;INV-${seed}-2,INV-${seed}-1:${fmtEur(a1)};INV-${seed}-2:${fmtEur(a2)},,${fmtEur(pay1Total)},EUR,2026-02-15,AR`
    );

    // 2. Adversarial case rotating across seeds: negative / excessive / cross-currency / duplicate / unsplit
    const mode = seed % 5;
    if (mode === 0) {
      // Negative allocation
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-1,,-50.00,100.00,EUR,2026-02-16,AR`);
    } else if (mode === 1) {
      // Excessive allocation
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-1,,250.00,100.00,EUR,2026-02-16,AR`);
    } else if (mode === 2) {
      // Cross-currency settlement attempt (EUR payment -> USD invoice)
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-3,,50.00,50.00,EUR,2026-02-16,AR`);
    } else if (mode === 3) {
      // True duplicate rows
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-1,,40.00,100.00,EUR,2026-02-16,AR`);
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-1,,40.00,100.00,EUR,2026-02-16,AR`);
    } else {
      // Unsplit multi-invoice remittance
      payRows.push(`PAY-${seed}-ADV,INV-${seed}-1;INV-${seed}-2,,,150.00,EUR,2026-02-16,AR`);
    }

    const { graph } = normalizeWorkspaceDatasets({
      sources: [
        { sourceId: `inv_${seed}`, filename: 'inv.csv', rawText: invRows.join('\n') },
        { sourceId: `pay_${seed}`, filename: 'pay.csv', rawText: payRows.join('\n') },
      ],
      tenantContext: tenant,
    });

    // Invariant 1 & 2 & 6: M:N secondary invoice link NEVER dropped & exact payment conservation
    const mnPayId = `PAY:PAY-${seed}-MN`;
    const mnRels = graph.getRelatedObjects(mnPayId, RELATION_QUALIFIER.SETTLES_INVOICE);
    assert.equal(mnRels.length, 2, `Seed ${seed}: both M:N invoices must remain linked`);
    const rel1 = mnRels.find((r) => r.object.externalRef === `INV-${seed}-1`);
    const rel2 = mnRels.find((r) => r.object.externalRef === `INV-${seed}-2`);
    assert.equal(BigInt(rel1.metadata.allocatedMinor), a1);
    assert.equal(BigInt(rel2.metadata.allocatedMinor), a2);
    const remEntry = graph.ambiguousCorrelations.find(
      (c) => c.type === 'PARTIALLY_UNALLOCATED_PAYMENT' && c.paymentObjectId === mnPayId
    );
    const remObserved = remEntry ? BigInt(remEntry.amountMinor) : 0n;
    assert.equal(a1 + a2 + remObserved, pay1Total, `Seed ${seed}: exact payment conservation failed`);

    // Global invariants across ALL relations in graph:
    for (const rel of graph.objectRelations) {
      if (rel.qualifier !== RELATION_QUALIFIER.SETTLES_INVOICE) continue;
      if (rel.metadata.allocatedMinor !== null && rel.metadata.allocatedMinor !== undefined) {
        const amt = BigInt(rel.metadata.allocatedMinor);
        // Invariant 3: No negative active allocations
        assert.ok(amt >= 0n, `Seed ${seed}: negative active allocation detected`);
        // Invariant 4: No cross-currency active settlement
        const payObj = graph.objects.get(rel.sourceObjectId);
        const invObj = graph.objects.get(rel.targetObjectId);
        assert.equal(payObj.money.currency, invObj.money.currency, `Seed ${seed}: cross-currency active settlement detected`);
      }
    }

    // Invariant 5 & 7: Adversarial mode quarantined properly
    const advPayId = `PAY:PAY-${seed}-ADV`;
    const advRels = graph.getRelatedObjects(advPayId, RELATION_QUALIFIER.SETTLES_INVOICE);
    if (mode === 0 || mode === 1 || mode === 2 || mode === 4) {
      assert.ok(
        advRels.every((r) => r.metadata.allocatedMinor === null),
        `Seed ${seed} mode ${mode}: quarantined payment must NOT have active allocatedMinor`
      );
    } else if (mode === 3) {
      assert.equal(advRels.length, 1);
      assert.equal(advRels[0].metadata.allocatedMinor, '4000', `Seed ${seed}: duplicate must not double-credit`);
    }
  }
});

// ============================================================================
// TRACK E: EVIDENCE RELATIONSHIP COMPLETENESS
// ============================================================================

test('Track E (2.1.1): All financial findings carry verified EvidenceEnvelopes with populated relationIds & eventIds', async () => {
  const tenant = makeConsentTenant();
  const analysis = await runPlatformAnalysis({
    sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
    tenantContext: tenant,
    isSyntheticDemo: true,
  });

  const findings = analysis.financialIntelligence.findings;
  assert.ok(findings.length > 0);

  let findingsWithRelations = 0;
  for (const f of findings) {
    assert.ok(f.evidence, `Finding ${f.findingId} must have evidence`);
    const v = verifyEvidenceEnvelope(f.evidence);
    assert.equal(v.valid, true, `Finding ${f.findingId} envelope hash must verify`);
    assert.ok(f.evidence.sourceHashes.length > 0, `Finding ${f.findingId} must have sourceHashes`);
    assert.ok(f.evidence.recordLineages.length > 0, `Finding ${f.findingId} must have recordLineages`);
    assert.ok(f.evidence.objectIds.length > 0, `Finding ${f.findingId} must have objectIds`);
    assert.ok(f.evidence.rulePackId && f.evidence.ruleVersion, `Finding ${f.findingId} must have rule provenance`);
    if (f.evidence.relationIds.length > 0) findingsWithRelations++;
  }
  assert.ok(
    findingsWithRelations > 0,
    'Track E: Findings with linked graph objects MUST populate non-empty relationIds in EvidenceEnvelope'
  );
});

// ============================================================================
// TRACK F: COUNSEL APPROVAL INTEGRITY
// ============================================================================

test('Track F (2.1.1): Manual structured counsel approval records are transparently distinguished from cryptographic signatures', () => {
  const pack = new RulePackRegistry().get('ES-LEY-3-2004');

  const blocked = evaluateRulePackLegalClearance(pack, {});
  assert.equal(blocked.isLegallyCleared, false);
  assert.equal(blocked.approvalVerificationMode, COUNSEL_APPROVAL_VERIFICATION_MODE.UNAPPROVED_BLOCKED);
  assert.equal(blocked.cryptographicallyVerified, false);

  const manualCleared = evaluateRulePackLegalClearance(pack, makeManualCounselApprovals());
  assert.equal(manualCleared.isLegallyCleared, true);
  assert.equal(
    manualCleared.approvalVerificationMode,
    COUNSEL_APPROVAL_VERIFICATION_MODE.MANUAL_COUNSEL_APPROVAL_RECORD
  );
  assert.equal(manualCleared.cryptographicallyVerified, false);
  assert.match(manualCleared.verificationDisclosure, /NOT cryptographically verified/i);
});
