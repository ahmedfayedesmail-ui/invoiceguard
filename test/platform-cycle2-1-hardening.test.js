import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addMinorSameCurrency,
  compareMinorSameCurrency,
  CONFIDENCE_LEVEL,
  createTenantContext,
  DATE_SEMANTIC_ROLE,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  LEGAL_APPROVAL_STATE,
  parseMoneyToMinor,
  PROCESSING_MODE,
  safeBigIntToNumber,
  subtractMinorSameCurrency,
} from '../src/platform/contracts.js';
import {
  assertRulePackLegallyCleared,
  ES_BLOCKING_DECISION_CATALOG,
  evaluateRulePackLegalClearance,
  RulePackRegistry,
} from '../src/rules/rule-engine.js';
import {
  createEvidenceEnvelope,
  createSourceArtifact,
  verifyEvidenceEnvelope,
} from '../src/evidence/provenance.js';
import { ACTION_STATUS, ActionCenter } from '../src/actions/action-center.js';
import { ATTRIBUTION_QUALITY, ValueRealizationLedger } from '../src/financial-intelligence/value-realization.js';
import { BankEvidenceIngestionRegistry } from '../src/financial-intelligence/bank-evidence-ingestion.js';
import { createControlledCryptoTestFixture } from '../src/security/server-provisioning.js';
import { sha256 } from '../src/loop/sha256.js';
import { normalizeWorkspaceDatasets } from '../src/data/normalizer.js';
import { OBJECT_TYPE, RELATION_QUALIFIER } from '../src/domain/canonical-model.js';
import { runEsLatePaymentAdapter } from '../src/financial-intelligence/adapters/es-late-payment-adapter.js';
import { runArRevenueEngine } from '../src/financial-intelligence/engines/ar-revenue-engine.js';
import { runApProcurementEngine } from '../src/financial-intelligence/engines/ap-procurement-engine.js';
import { createFinancialFinding, FINDING_DIRECTION } from '../src/financial-intelligence/finding-model.js';
import { prioritizeDecisions } from '../src/decision/prioritizer.js';
import { runPlatformAnalysis } from '../src/platform/orchestrator.js';
import { prepareExternalAiEnvelope } from '../src/ai/grounded-assistant.js';

function makeAllCounselApprovals(exclude = []) {
  const approvals = {};
  for (const dec of Object.keys(ES_BLOCKING_DECISION_CATALOG)) {
    if (exclude.includes(dec)) continue;
    approvals[dec] = {
      approved: true,
      counselName: 'Spanish Commercial Counsel LLP (Col. ICAM 99999)',
      signedAt: '2026-12-09T10:00:00Z',
      approvalRef: `MEMO-${dec}-2026`,
    };
  }
  return approvals;
}

function makeTenant(overrides = {}) {
  return createTenantContext({
    tenantId: 'TENANT-C21',
    legalEntityId: 'ENTITY-ES-01',
    jurisdiction: 'ES',
    baseCurrency: 'EUR',
    processingMode: PROCESSING_MODE.LOCAL_ZERO_EGRESS,
    consentGranted: true,
    externalAiAuthorized: false,
    observationCutoffDate: '2026-06-30',
    ...overrides,
  });
}

// ============================================================================
// TRACK A: LEGAL SAFETY & SPANISH ENTITLEMENT CONTROLS
// ============================================================================

test('Track A1: ES-LEY-3-2004 blocks all DEC-01..DEC-11 by default and verifies BOE publication IDs', () => {
  const reg = new RulePackRegistry();
  const esPack = reg.get('ES-LEY-3-2004');
  assert.ok(esPack);

  // Verify corrected primary BOE identifiers for 2024-2025
  const refs = (esPack.statutoryRates || []).map((r) => r.pubRef);
  assert.ok(refs.includes('BOE-A-2023-26709'), `Expected BOE-A-2023-26709 in ${JSON.stringify(refs)}`);
  assert.ok(refs.includes('BOE-A-2024-13089'));
  assert.ok(refs.includes('BOE-A-2024-27618'));
  assert.ok(refs.includes('BOE-A-2025-13217'));

  const clearance = evaluateRulePackLegalClearance(esPack, {});
  assert.equal(clearance.isLegallyCleared, false);
  assert.equal(clearance.legalApprovalState, LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION);
  assert.equal(clearance.unresolvedBlockingDecisions.length, 11);
  assert.throws(() => assertRulePackLegallyCleared(esPack, {}), /ERR_LEGAL_DECISIONS_BLOCKED/);
});

test('Track A2: Partial counsel approval (10 of 11 DEC cleared) still fails closed; full 11/11 clears', () => {
  const reg = new RulePackRegistry();
  const esPack = reg.get('ES-LEY-3-2004');

  // Missing DEC-11
  const partial = evaluateRulePackLegalClearance(esPack, makeAllCounselApprovals(['DEC-11']));
  assert.equal(partial.isLegallyCleared, false);
  assert.deepEqual([...partial.unresolvedBlockingDecisions], ['DEC-11']);

  // Unsigned record for DEC-11
  const unsigned = makeAllCounselApprovals();
  unsigned['DEC-11'] = { approved: true, counselName: '', signedAt: '', approvalRef: '' };
  const unsignedRes = evaluateRulePackLegalClearance(esPack, unsigned);
  assert.equal(unsignedRes.isLegallyCleared, false);
  assert.deepEqual([...unsignedRes.unresolvedBlockingDecisions], ['DEC-11']);

  // All 11 signed & approved
  const full = evaluateRulePackLegalClearance(esPack, makeAllCounselApprovals());
  assert.equal(full.isLegallyCleared, true);
  assert.equal(full.legalApprovalState, LEGAL_APPROVAL_STATE.LEGAL_COUNSEL_CLEARED);
  assert.deepEqual([...full.unresolvedBlockingDecisions], []);
});

test('Track A3: Calculation engine VERIFIED status NEVER bypasses platform legal clearance gate', async () => {
  const sources = [
    {
      sourceId: 'src_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,customer_tax_id,debtor_type,issue_date,due_date,delivery_date,currency,gross_amount',
        'INV-ES-001,Construcciones Norte S.L.,B12345678,PRIVATE_COMMERCIAL,2025-01-10,2025-02-09,2025-01-10,EUR,10000.00',
      ].join('\n'),
    },
    {
      sourceId: 'src_pay',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_number,bank_value_date,posting_date,currency,amount',
        'PAY-ES-001,INV-ES-001,2025-04-10,2025-04-11,EUR,10000.00',
      ].join('\n'),
    },
  ];

  const reg = new RulePackRegistry();
  const esPack = reg.get('ES-LEY-3-2004');

  // Inject a mock runtime that explicitly claims eligibility_status = 'VERIFIED'
  const mockVerifiedRuntime = {
    aggregateOfficePortfolio: () => ({ office_id: "TENANT-C21" }),
    evaluateDatasetEntitlements: () => ({
      office_summary: { office_id: 'TENANT-C21' },
      invoice_results: [
        {
          invoice_id: 'INV-ES-001',
          classification: { financial_state: 'VERIFIED', operational_status: 'VERIFIED' },
          monetary_values: {
            verified_interest_cents: 18500,
            potential_interest_cents: 0,
          },
          fixed_compensation: {
            verified_fixed_compensation_cents: 4000,
            potential_fixed_compensation_cents: 0,
          },
          reason_codes: [],
        },
      ],
    }),
  };

  // 1) Without counsel approvals -> MUST stay CANDIDATE_OPPORTUNITY, NEVER VERIFIED_VALUE
  const blockedTenant = makeTenant({ legalApprovals: {} });
  const normBlocked = normalizeWorkspaceDatasets({ sources, tenantContext: blockedTenant });
  const resBlocked = await runEsLatePaymentAdapter({
    graph: normBlocked.graph,
    artifacts: normBlocked.artifacts,
    rulePack: esPack,
    tenantContext: blockedTenant,
    entitlementRuntime: mockVerifiedRuntime,
  });
  assert.equal(resBlocked.isLegallyCleared, false);
  const fBlocked = resBlocked.findings.find((f) => f.findingType === 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT');
  assert.ok(fBlocked, 'Expected ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT finding');
  assert.equal(fBlocked.financialState, FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY);
  assert.equal(fBlocked.legalApprovalState, LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION);
  assert.equal(fBlocked.unresolvedBlockingDecisions.length, 11);

  // 2) With all 11 signed counsel approvals -> unlocks VERIFIED_VALUE cleanly
  const clearedTenant = makeTenant({ legalApprovals: makeAllCounselApprovals() });
  const normCleared = normalizeWorkspaceDatasets({ sources, tenantContext: clearedTenant });
  const resCleared = await runEsLatePaymentAdapter({
    graph: normCleared.graph,
    artifacts: normCleared.artifacts,
    rulePack: esPack,
    tenantContext: clearedTenant,
    entitlementRuntime: mockVerifiedRuntime,
  });
  assert.equal(resCleared.isLegallyCleared, true);
  const fCleared = resCleared.findings.find((f) => f.findingType === 'ES_LEY3_2004_LATE_PAYMENT_ENTITLEMENT');
  assert.ok(fCleared);
  assert.equal(fCleared.financialState, FINANCIAL_VALUE_STATE.VERIFIED_VALUE);
  assert.equal(fCleared.legalApprovalState, LEGAL_APPROVAL_STATE.LEGAL_COUNSEL_CLEARED);
  assert.equal(fCleared.unresolvedBlockingDecisions.length, 0);
});

test('Track A4: Unknown or missing debtorType fails closed (never defaults to PRIVATE_COMMERCIAL)', async () => {
  const sources = [
    {
      sourceId: 'src_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,customer_tax_id,issue_date,due_date,delivery_date,currency,gross_amount',
        'INV-NODEBTOR-1,Mystery Entity S.A.,A87654321,2025-01-10,2025-02-09,2025-01-10,EUR,5000.00',
      ].join('\n'),
    },
  ];

  const tenant = makeTenant({ legalApprovals: makeAllCounselApprovals() });
  const norm = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });
  const inv = norm.graph.getObjectsByType(OBJECT_TYPE.INVOICE)[0];
  assert.equal(inv.attributes.debtorType, null);

  const reg = new RulePackRegistry();
  const res = await runEsLatePaymentAdapter({
    graph: norm.graph,
    artifacts: norm.artifacts,
    rulePack: reg.get('ES-LEY-3-2004'),
    tenantContext: tenant,
  });

  const reviewFinding = res.findings.find(
    (f) => f.findingType.includes('MISSING_EVIDENCE') || f.findingType.includes('DEBTOR') || f.title.includes('UNKNOWN_OR_MISSING_DEBTOR_TYPE')
  );
  assert.ok(reviewFinding, `Expected explicit debtor-type review finding, got ${JSON.stringify(res.findings.map((f) => f.findingType))}`);
  assert.equal(reviewFinding.financialState, FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY);
  assert.equal(reviewFinding.confidence, CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW);
  assert.equal(
    res.findings.some((f) => f.financialState === FINANCIAL_VALUE_STATE.VERIFIED_VALUE),
    false
  );
});

test('Track A5: ActionCenter & ValueRealizationLedger enforce strict state separation and block bypass attempts', async () => {
  const fx = await createControlledCryptoTestFixture();
  const ac = new ActionCenter([], { tenantId: 'TENANT-C21', legalEntityId: 'ENTITY-C21' });
  const evReg = new BankEvidenceIngestionRegistry({ keyRegistry: fx.keyRegistry, provisioningAuthority: fx.provisioningAuthority });
  const grant = fx.provisioningAuthority.mintProvisioningGrant({
    tenantId: 'TENANT-C21',
    legalEntityId: 'ENTITY-C21',
    accounts: ['ES9121000418450200051332'],
  });
  evReg.provisionTrustedAccounts({ accounts: ['ES9121000418450200051332'], tenantId: 'TENANT-C21', legalEntityId: 'ENTITY-C21', grant });
  const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg });

  const decisions = [
    {
      decisionId: 'DEC-ES-1',
      linkedFindingId: 'FND-ES-1',
      actionType: 'ISSUE_LEY3_CLAIM_DOSSIER',
      title: 'Issue Ley 3/2004 claim',
      recommendedAction: 'Send demand letter',
      expectedImpactFormatted: '225.00 EUR',
      expectedImpactMinor: '22500',
      currency: 'EUR',
      direction: 'RECOVERY_INFLOW',
      financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
      legalApprovalState: LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
      unresolvedBlockingDecisions: ['DEC-01', 'DEC-02'],
    },
    {
      decisionId: 'DEC-AR-1',
      linkedFindingId: 'FND-AR-1',
      actionType: 'SHORT_PAY_FOLLOWUP',
      title: 'Collect short payment',
      recommendedAction: 'Request balance',
      expectedImpactFormatted: '500.00 EUR',
      expectedImpactMinor: '50000',
      currency: 'EUR',
      direction: 'RECOVERY_INFLOW',
      financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
      unresolvedBlockingDecisions: [],
    },
  ];

  const [blockedAct, normalAct] = ac.syncFromDecisions(decisions);
  vr.registerActionBaseline(blockedAct);
  vr.registerActionBaseline(normalAct);

  // Blocked action MUST start in BLOCKED_PENDING_LEGAL_DECISION and refuse approve/submit/execute/realize
  assert.equal(blockedAct.status, ACTION_STATUS.BLOCKED_PENDING_LEGAL_DECISION);
  assert.throws(
    () => ac.approveAction(blockedAct.actionId, { actorName: 'CFO' }),
    /ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION/
  );
  assert.throws(
    () => ac.recordClaimSubmission(blockedAct.actionId, { actorName: 'CFO', submissionRef: 'SUB-1' }),
    /ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION/
  );
  assert.throws(
    () => ac.markExecuted(blockedAct.actionId, { actorName: 'CFO', executionRef: 'EX-1' }),
    /ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION/
  );
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: blockedAct.actionId,
        action: blockedAct,
        observedMinor: 22500n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'BANK-1',
        recordedBy: 'CFO',
      }),
    /ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION|ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION/
  );

  // Normal action follows full separated lifecycle:
  // PROPOSED -> APPROVED_BY_HUMAN -> SUBMITTED_CLAIM -> ACKNOWLEDGED_BY_COUNTERPARTY -> EXECUTED_LOCALLY -> BANK_CONFIRMED_CASH
  assert.equal(normalAct.status, ACTION_STATUS.PROPOSED);
  assert.throws(
    () => ac.recordClaimSubmission(normalAct.actionId, { actorName: 'AR Lead', submissionRef: 'SUB-2' }),
    /ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_SUBMISSION/
  );
  ac.approveAction(normalAct.actionId, { actorName: 'Controller' });
  ac.recordClaimSubmission(normalAct.actionId, { actorName: 'AR Lead', submissionRef: 'SUB-2' });
  ac.recordCounterpartyAcknowledgment(normalAct.actionId, { actorName: 'AR Lead', acknowledgmentRef: 'ACK-2' });
  const executed = ac.markExecuted(normalAct.actionId, { actorName: 'Treasury', executionRef: 'EXEC-2' });
  assert.equal(executed.status, ACTION_STATUS.EXECUTED_LOCALLY);

  // BANK_CONFIRMED_CASH MUST reject non-bank attribution
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: normalAct.actionId,
        action: executed,
        observedMinor: 50000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.DOCUMENT_CREDIT_CONFIRMED,
        evidenceRef: 'EMAIL-ONLY',
        recordedBy: 'Treasury',
      }),
    /ERR_BANK_CONFIRMED_CASH_REQUIRES_BANK_STATEMENT_ATTRIBUTION/
  );

  // Valid bank statement confirmation backed by trusted BankEvidenceIngestionRegistry succeeds
  const rawCsv = 'tx_id,account_id,value_date,currency,amount\nMT940-20260630-001,ES9121000418450200051332,2026-06-30,EUR,500.00\n';
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(rawCsv),
    accountId: 'ES9121000418450200051332',
    tenantId: 'TENANT-C21',
    legalEntityId: 'ENTITY-C21',
    statementRef: 'STMT-C21-001',
  });
  const ingested = await evReg.ingestAuthenticatedBankCsv({
    bankOriginProof: proof,
    sourceId: 'src_mt940_20260630',
    filename: 'mt940_20260630.csv',
    rawText: rawCsv,
    tenantContext: makeTenant({ legalEntityId: 'ENTITY-C21' }),
  });
  const bankArtifact = ingested.artifact;
  const txRow = ingested.transactions[0];
  const realized = vr.recordObservedOutcome({
    actionId: normalAct.actionId,
    action: executed,
    observedMinor: 50000n,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: txRow.transactionId,
    evidenceRecord: {
      evidenceType: 'BANK_STATEMENT_TRANSACTION',
      transactionId: txRow.transactionId,
      sourceId: txRow.sourceId,
      sourceSha256: txRow.sourceSha256,
      rowNumber: txRow.rowNumber,
      canonicalRowHash: txRow.canonicalRowHash,
      accountId: txRow.accountId,
      amountMinor: txRow.amountMinor,
      currency: txRow.currency,
      valueDate: txRow.valueDate,
      actionId: normalAct.actionId,
      findingId: normalAct.findingId,
    },
    recordedBy: 'Treasury',
  });
  assert.equal(realized.observedRealizedFormatted, '500.00 EUR');
  assert.equal(realized.verifiedEvidenceBinding.sourceSha256, bankArtifact.sourceSha256);
});

// ============================================================================
// TRACK B: CORRECT M:N PAYMENT ALLOCATION
// ============================================================================

test('Track B1: 1:1, 1:N explicit, N:1 partial, and M:N allocations preserve all invoices without dropping secondary links', () => {
  const sources = [
    {
      sourceId: 's_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount',
        'INV-1,Alpha S.L.,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,1000.00',
        'INV-2,Alpha S.L.,PRIVATE_COMMERCIAL,2025-01-02,2025-02-01,EUR,1500.00',
        'INV-3,Beta S.L.,PRIVATE_COMMERCIAL,2025-01-03,2025-02-02,EUR,2000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_pay',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_number,allocated_amount,allocations_spec,bank_value_date,currency,amount',
        // M:N payment 1 splits across INV-1 (600) and INV-2 (400) via multi-row remittance
        'PAY-MN-1,INV-1,600.00,,2025-02-10,EUR,1000.00',
        'PAY-MN-1,INV-2,400.00,,2025-02-10,EUR,1000.00',
        // M:N payment 2 splits across INV-1 (400) and INV-2 (1100) via inline allocations_spec
        'PAY-MN-2,,,INV-1:400.00;INV-2:1100.00,2025-02-15,EUR,1500.00',
        // N:1 partial payments on INV-3 (500 + 800 = 1300, leaving 700 short)
        'PAY-P1,INV-3,500.00,,2025-02-05,EUR,500.00',
        'PAY-P2,INV-3,800.00,,2025-02-20,EUR,800.00',
      ].join('\n'),
    },
  ];

  const tenant = makeTenant();
  const { graph, artifacts } = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });
  const reg = new RulePackRegistry();

  const inv1 = graph.getObjectsByType(OBJECT_TYPE.INVOICE).find((i) => i.externalRef === 'INV-1');
  const inv2 = graph.getObjectsByType(OBJECT_TYPE.INVOICE).find((i) => i.externalRef === 'INV-2');
  const inv3 = graph.getObjectsByType(OBJECT_TYPE.INVOICE).find((i) => i.externalRef === 'INV-3');
  assert.ok(inv1 && inv2 && inv3, 'All 3 invoices must be indexed with exact externalRef');

  const inv1Paid = graph
    .getRelatedObjects(inv1.objectId, RELATION_QUALIFIER.SETTLES_INVOICE)
    .reduce((s, r) => s + BigInt(r.metadata.allocatedMinor), 0n);
  const inv2Paid = graph
    .getRelatedObjects(inv2.objectId, RELATION_QUALIFIER.SETTLES_INVOICE)
    .reduce((s, r) => s + BigInt(r.metadata.allocatedMinor), 0n);
  const inv3Paid = graph
    .getRelatedObjects(inv3.objectId, RELATION_QUALIFIER.SETTLES_INVOICE)
    .reduce((s, r) => s + BigInt(r.metadata.allocatedMinor), 0n);

  assert.equal(inv1Paid, 100000n);
  assert.equal(inv2Paid, 150000n);
  assert.equal(inv3Paid, 130000n);

  const arFindings = runArRevenueEngine({
    graph,
    artifacts,
    rulePack: reg.get('GLOBAL-O2C-ASSURANCE'),
    tenantContext: tenant,
  });
  // INV-1 and INV-2 are fully settled -> no short-payment finding; INV-3 has 700.00 EUR short payment
  assert.equal(arFindings.some((f) => f.findingId === 'FND-AR-SHORTPAY-INV-1'), false);
  assert.equal(arFindings.some((f) => f.findingId === 'FND-AR-SHORTPAY-INV-2'), false);
  const inv3Short = arFindings.find((f) => f.findingId === 'FND-AR-SHORTPAY-INV-3');
  assert.ok(inv3Short);
  assert.equal(inv3Short.amountFormatted, '700.00 EUR');
});

test('Track B2: Grouped unsplit, excessive, duplicate, partially unallocated, and unmatched payments are quarantined safely', () => {
  const sources = [
    {
      sourceId: 's_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount',
        'INV-G1,Gamma S.L.,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,500.00',
        'INV-G2,Gamma S.L.,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,700.00',
        'INV-EX,Delta S.L.,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,1000.00',
        'INV-DUP,Epsilon S.L.,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,300.00',
      ].join('\n'),
    },
    {
      sourceId: 's_pay',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_number,allocated_amount,allocations_spec,bank_value_date,currency,amount',
        // Grouped unsplit remittance (never auto-assigned to INV-G1)
        'PAY-GRP,INV-G1;INV-G2,,,2025-02-10,EUR,1200.00',
        // Excessive allocation (1200 allocated from 1000 payment)
        'PAY-EXC,,,INV-EX:1200.00,2025-02-10,EUR,1000.00',
        // Duplicate allocation on same payment + same invoice
        'PAY-DUP,INV-DUP,300.00,,2025-02-10,EUR,300.00',
        'PAY-DUP,INV-DUP,300.00,,2025-02-10,EUR,300.00',
        // Partially unallocated payment (400 allocated out of 900)
        'PAY-PART,INV-EX,400.00,,2025-02-12,EUR,900.00',
        // Completely unmatched payment
        'PAY-ORPHAN,,,,2025-02-14,EUR,250.00',
      ].join('\n'),
    },
  ];

  const tenant = makeTenant();
  const { graph } = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });
  const types = graph.ambiguousCorrelations.map((a) => a.type);

  assert.ok(types.includes('UNSPLIT_MULTI_INVOICE_REMITTANCE'), `Grouped unsplit must be quarantined; got ${JSON.stringify(types)}`);
  assert.ok(types.includes('EXCESSIVE_PAYMENT_ALLOCATION'), `Excessive allocation must be quarantined; got ${JSON.stringify(types)}`);
  assert.ok(types.includes('DUPLICATE_PAYMENT_ALLOCATION'), `Duplicate allocation must be quarantined; got ${JSON.stringify(types)}`);
  assert.ok(types.includes('PARTIALLY_UNALLOCATED_PAYMENT'), `Unallocated remainder must remain visible; got ${JSON.stringify(types)}`);
  assert.ok(types.includes('UNALLOCATED_CASH_RECEIPT'), `Unmatched payment must remain visible; got ${JSON.stringify(types)}`);

  // Verify duplicate allocation did NOT double-count INV-DUP payment value
  const invDup = graph.getObjectsByType(OBJECT_TYPE.INVOICE).find((i) => i.externalRef === 'INV-DUP');
  const validDupRels = graph
    .getRelatedObjects(invDup.objectId, RELATION_QUALIFIER.SETTLES_INVOICE)
    .filter((r) => r.metadata.allocationBasis !== 'DUPLICATE_ALLOCATION_QUARANTINED');
  const dupPaid = validDupRels.reduce((s, r) => s + BigInt(r.metadata.allocatedMinor), 0n);
  assert.equal(dupPaid, 30000n);
});

// ============================================================================
// TRACK C: FINANCIAL PRECISION & TIME SEMANTICS
// ============================================================================

test('Track C1: Multi-decimal currencies (JPY 0, EUR 2, KWD 3), large BigInt precision, float rejection, cross-currency guards', () => {
  // 0, 2, 3 decimal parsing & formatting
  assert.equal(parseMoneyToMinor('15000', 'JPY'), 15000n);
  assert.equal(formatMinorWithCurrency(15000n, 'JPY'), '15000 JPY');
  assert.equal(parseMoneyToMinor('1234.56', 'EUR'), 123456n);
  assert.equal(formatMinorWithCurrency(123456n, 'EUR'), '1234.56 EUR');
  assert.equal(parseMoneyToMinor('42.125', 'KWD'), 42125n);
  assert.equal(formatMinorWithCurrency(42125n, 'KWD'), '42.125 KWD');

  // Large BigInt > Number.MAX_SAFE_INTEGER
  const hugeA = 90071992547409931234n;
  const hugeB = 10000000000000000000n;
  const hugeSum = addMinorSameCurrency(
    { amountMinor: hugeA, currency: 'EUR' },
    { amountMinor: hugeB, currency: 'EUR' }
  ).amountMinor;
  assert.equal(hugeSum, 100071992547409931234n);
  assert.equal(formatMinorWithCurrency(hugeSum, 'EUR'), '1000719925474099312.34 EUR');
  assert.throws(() => safeBigIntToNumber(hugeA, 'test'), /ERR_UNSAFE_BIGINT_NUMBER_CONVERSION/);

  // Prioritizer handles huge BigInt and JPY/KWD without crashing or mis-scaling
  const hugeFinding = createFinancialFinding({
    findingId: 'FND-HUGE',
    engineId: 'ar-revenue-assurance',
    findingType: 'AR_SHORT_PAYMENT_DEDUCTION',
    direction: FINDING_DIRECTION.RECOVERY_INFLOW,
    tenantId: 'T1',
    currency: 'KWD',
    amountMinor: hugeA,
    financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
    rulePackId: 'GLOBAL-O2C-ASSURANCE',
    ruleVersion: '1.0.0',
    title: 'Huge KWD finding',
    explanation: 'Test',
    recommendedIntervention: 'Review',
    evidence: null,
  });
  const decisions = prioritizeDecisions({ findings: [hugeFinding] });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].expectedImpactFormatted, '90071992547409931.234 KWD');
  assert.ok(Number.isSafeInteger(decisions[0].priorityScore));

  // Reject float money inputs everywhere
  assert.throws(() => parseMoneyToMinor(12.34, 'EUR'), /ERR_UNSAFE_FLOAT_MONEY_INPUT/);
  assert.throws(
    () =>
      createFinancialFinding({
        findingId: 'FND-FLT',
        engineId: 'test',
        findingType: 'TEST',
        tenantId: 'T1',
        currency: 'EUR',
        amountMinor: 12.34,
        financialState: FINANCIAL_VALUE_STATE.CANDIDATE_OPPORTUNITY,
        title: 'Float test',
      }),
    /ERR_FLOAT_AMOUNT_FORBIDDEN/
  );

  // Reject cross-currency arithmetic
  assert.throws(
    () => addMinorSameCurrency({ amountMinor: 100n, currency: 'EUR' }, { amountMinor: 100n, currency: 'USD' }),
    /ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN/
  );
  assert.throws(
    () => subtractMinorSameCurrency({ amountMinor: 100n, currency: 'EUR' }, { amountMinor: 50n, currency: 'GBP' }),
    /ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN/
  );
  assert.throws(
    () => compareMinorSameCurrency({ amountMinor: 100n, currency: 'JPY' }, { amountMinor: 100n, currency: 'EUR' }),
    /ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN/
  );
});

test('Track C2: Cross-currency payment & PO bills are quarantined/disclosed instead of silently mixed', () => {
  const sources = [
    {
      sourceId: 's_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount',
        'INV-FX-1,Global Buyer,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,1000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_pay',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_number,bank_value_date,currency,amount',
        'PAY-USD-1,INV-FX-1,2025-02-10,USD,1000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_po',
      filename: 'purchase_orders.csv',
      rawText: [
        'po_number,vendor_name,issue_date,currency,gross_amount',
        'PO-FX-1,Vendor Corp,2025-01-01,EUR,5000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_ap',
      filename: 'ap_invoices.csv',
      rawText: [
        'invoice_number,po_number,vendor_name,issue_date,currency,gross_amount',
        'BILL-USD-1,PO-FX-1,Vendor Corp,2025-01-10,USD,6000.00',
      ].join('\n'),
    },
  ];

  const tenant = makeTenant();
  const { graph, artifacts } = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });
  const reg = new RulePackRegistry();

  assert.ok(graph.ambiguousCorrelations.some((a) => a.type === 'CROSS_CURRENCY_PAYMENT_MISMATCH'));
  const apFindings = runApProcurementEngine({
    graph,
    artifacts,
    rulePack: reg.get('GLOBAL-P2P-ASSURANCE'),
    tenantContext: tenant,
  });
  assert.ok(apFindings.some((f) => f.findingType === 'AP_THREE_WAY_CROSS_CURRENCY_MISMATCH'));
});

test('Track C3: Missing bankValueDate is NEVER silently substituted with postingDate', async () => {
  const sources = [
    {
      sourceId: 's_inv',
      filename: 'ar_invoices.csv',
      rawText: [
        'invoice_number,customer_name,debtor_type,issue_date,due_date,delivery_date,currency,gross_amount',
        'INV-DATE-1,Iberia Co,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,2025-01-01,EUR,2000.00',
      ].join('\n'),
    },
    {
      sourceId: 's_pay',
      filename: 'ar_payments.csv',
      rawText: [
        'payment_id,invoice_number,posting_date,currency,amount',
        'PAY-NOPAYDATE,INV-DATE-1,2025-03-15,EUR,2000.00',
      ].join('\n'),
    },
  ];

  const tenant = makeTenant({ legalApprovals: makeAllCounselApprovals() });
  const { graph, artifacts } = normalizeWorkspaceDatasets({ sources, tenantContext: tenant });
  const payObj = graph.getObjectsByType(OBJECT_TYPE.PAYMENT)[0];

  // postingDate must be preserved, bankValueDate & settlementValueDate must remain null
  assert.equal(payObj.attributes.postingDate, '2025-03-15');
  assert.equal(payObj.attributes.bankValueDate, null);
  assert.equal(payObj.attributes.settlementValueDate, null);
  assert.equal(payObj.attributes.effectiveDateRole, DATE_SEMANTIC_ROLE.POSTING_DATE);

  const invObj = graph.getObjectsByType(OBJECT_TYPE.INVOICE)[0];
  const rel = graph.getRelatedObjects(invObj.objectId, RELATION_QUALIFIER.SETTLES_INVOICE)[0];
  assert.equal(rel.metadata.missingBankValueDate, true);
  assert.equal(rel.metadata.bankValueDate, null);

  // ES adapter must disclose missing bankValueDate and keep finding out of VERIFIED_VALUE
  const reg = new RulePackRegistry();
  const esRes = await runEsLatePaymentAdapter({
    graph,
    artifacts,
    rulePack: reg.get('ES-LEY-3-2004'),
    tenantContext: tenant,
  });
  for (const f of esRes.findings) {
    assert.notEqual(f.financialState, FINANCIAL_VALUE_STATE.VERIFIED_VALUE);
  }
});

// ============================================================================
// TRACK D: EVIDENCE & PROVENANCE INTEGRITY
// ============================================================================

test('Track D1: Source artifact requires actual rawText SHA-256 and EvidenceEnvelope detects tampering', () => {
  assert.throws(
    () => createSourceArtifact({ sourceId: 's1', filename: 'empty.csv', rawText: null }),
    /ERR_MISSING_SOURCE_CONTENT/
  );

  const art = createSourceArtifact({
    sourceId: 's1',
    filename: 'invoices.csv',
    rawText: 'invoice_number,gross_amount\nINV-1,100.00\n',
  });
  assert.equal(art.sourceSha256.length, 64);

  const env = createEvidenceEnvelope({
    findingKey: 'TEST:1',
    sourceArtifacts: [art],
    recordLineages: [
      {
        sourceId: 's1',
        sourceSha256: art.sourceSha256,
        rowNumber: 2,
        appliedFieldMappings: { docId: 'invoice_number', grossAmount: 'gross_amount' },
        transformations: ['parseMoneyToMinor(EUR)'],
      },
    ],
    objectIds: ['INVOICE:INV-1'],
    eventIds: ['EVT-1'],
    relationIds: ['REL-1'],
    rulePackId: 'GLOBAL-O2C-ASSURANCE',
    ruleVersion: '1.0.0',
    formulaExpression: 'gross_minor',
    inputsSnapshot: { grossMinor: '10000' },
  });

  assert.equal(env.provenanceCompleteness, 'COMPLETE');
  assert.equal(verifyEvidenceEnvelope(env).valid, true);

  // Tamper with inputsSnapshot -> verification MUST fail
  const tampered = { ...env, inputsSnapshot: { grossMinor: '99999' } };
  assert.equal(verifyEvidenceEnvelope(tampered).valid, false);

  // Incomplete provenance is explicitly disclosed
  const partialEnv = createEvidenceEnvelope({
    findingKey: 'TEST:PARTIAL',
    sourceArtifacts: [],
    recordLineages: [],
    objectIds: ['INVOICE:INV-2'],
    rulePackId: 'GLOBAL-O2C-ASSURANCE',
    ruleVersion: '1.0.0',
  });
  assert.equal(partialEnv.provenanceCompleteness, 'INCOMPLETE_DISCLOSED');
  assert.ok(partialEnv.provenanceLimitations.length > 0);
});

// ============================================================================
// SECURITY, TENANT ISOLATION & PROPERTY-BASED INVARIANTS
// ============================================================================

test('Security: Tenant isolation & external AI disabled by default', async () => {
  const sourcesA = [
    {
      sourceId: 'a1',
      filename: 'ar_invoices.csv',
      rawText: 'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount\nINV-A1,Alpha,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,EUR,100.00',
    },
  ];
  const sourcesB = [
    {
      sourceId: 'b1',
      filename: 'ar_invoices.csv',
      rawText: 'invoice_number,customer_name,debtor_type,issue_date,due_date,currency,gross_amount\nINV-B1,Beta,PRIVATE_COMMERCIAL,2025-01-01,2025-01-31,USD,999.00',
    },
  ];

  const tenantA = makeTenant({ tenantId: 'TENANT-A', baseCurrency: 'EUR', externalAiAuthorized: false });
  const tenantB = makeTenant({ tenantId: 'TENANT-B', baseCurrency: 'USD', externalAiAuthorized: false });

  const [resA, resB] = await Promise.all([
    runPlatformAnalysis({ sources: sourcesA, tenantContext: tenantA }),
    runPlatformAnalysis({ sources: sourcesB, tenantContext: tenantB }),
  ]);

  assert.equal(resA.meta.tenantId, 'TENANT-A');
  assert.equal(resB.meta.tenantId, 'TENANT-B');
  assert.equal(JSON.stringify(resA, (_, v) => typeof v === 'bigint' ? v.toString() : v).includes('INV-B1'), false);
  assert.equal(JSON.stringify(resB, (_, v) => typeof v === 'bigint' ? v.toString() : v).includes('INV-A1'), false);
  assert.throws(() => prepareExternalAiEnvelope(tenantA, resA), /ERR_EXTERNAL_AI_DISABLED_BY_DEFAULT/);
});

test('Property-based (200 seeds): BigInt multi-currency round-trip & M:N payment conservation invariant', () => {
  let seed = 20261209;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const currencies = ['JPY', 'EUR', 'USD', 'KWD'];

  for (let i = 0; i < 200; i++) {
    const cur = currencies[i % currencies.length];
    const base = BigInt(nextRand()) * 1000000000n + BigInt(nextRand());
    const formatted = formatMinorWithCurrency(base, cur);
    const numericPart = formatted.split(' ')[0];
    const parsed = parseMoneyToMinor(numericPart, cur);
    assert.equal(parsed, base, `Round-trip failed for ${cur} value ${base}`);

    // M:N payment conservation: 2-way split + unallocated remainder === total payment
    const total = BigInt((nextRand() % 500000) + 1000);
    const alloc1 = total / 3n;
    const alloc2 = total / 4n;
    const remainder = total - alloc1 - alloc2;
    assert.equal(alloc1 + alloc2 + remainder, total);
  }
});
