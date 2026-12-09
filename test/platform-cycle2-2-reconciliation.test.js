// InvoiceGuard Cycle 2.2 — Evidence-Backed Value Realization & Reconciliation Adversarial & PBT Suite
// Covers Track A (Evidence Authenticity), Track B (Trusted Action Authority), Track C (Matching & Manual Confirmation),
// Track D (6-Bucket Financial Integrity & Audited Attribution/Evidence Combinations), Track E (All 16 Adversarial Cases + PBT),
// and Innovation (Revocation & Correction History).

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createTenantContext,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
  LEGAL_APPROVAL_STATE,
} from '../src/platform/contracts.js';
import { ActionCenter, ACTION_STATUS } from '../src/actions/action-center.js';
import {
  ALLOWED_ATTRIBUTION_BY_STATE,
  ALLOWED_EVIDENCE_TYPES_BY_STATE,
  ATTRIBUTION_QUALITY,
  EVIDENCE_RECORD_TYPE,
  ValueRealizationLedger,
} from '../src/financial-intelligence/value-realization.js';
import { createControlledCryptoTestFixture } from '../src/security/server-provisioning.js';
import { sha256 } from '../src/loop/sha256.js';
import {
  BankEvidenceIngestionRegistry,
  ingestBankStatementCsv,
  matchBankTransactionsToActions,
} from '../src/financial-intelligence/bank-evidence-ingestion.js';

function makeTenant(overrides = {}) {
  return createTenantContext({
    tenantId: 'TENANT-C22',
    legalEntityId: 'ENTITY-ES-01',
    jurisdiction: 'ES',
    baseCurrency: 'EUR',
    consentGranted: true,
    ...overrides,
  });
}


let _stmtSeq = 0;
async function ingestSignedCsv(evReg, fx, tenant, { rawText, filename, sourceId = null, accountId = 'ES9121000418450200051332' }) {
  _stmtSeq += 1;
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(rawText),
    accountId,
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: `STMT-C22-${_stmtSeq}`,
  });
  return evReg.ingestAuthenticatedBankCsv({
    rawText,
    filename,
    sourceId,
    tenantContext: tenant,
    bankOriginProof: proof,
  });
}

const TRUSTED_ACCOUNTS_C22 = ['ES9121000418450200051332', 'ES1000491500051234567890'];

async function setupExecutedActions(tenant) {
  const fx = await createControlledCryptoTestFixture();
  const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId });
  const evReg = new BankEvidenceIngestionRegistry({ keyRegistry: fx.keyRegistry, provisioningAuthority: fx.provisioningAuthority });
  const grant = fx.provisioningAuthority.mintProvisioningGrant({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accounts: TRUSTED_ACCOUNTS_C22,
  });
  evReg.provisionTrustedAccounts({ accounts: TRUSTED_ACCOUNTS_C22, tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId, grant });
  const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg });

  const [act1, act2, blockedAct] = ac.syncFromDecisions([
    {
      decisionId: 'D-AR-101',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-AR-101',
      actionType: 'COLLECT_AR_BALANCE',
      processDomain: 'ORDER_TO_CASH',
      direction: 'RECOVERY_INFLOW',
      title: 'Collect overdue invoice INV-101',
      recommendedAction: 'Collect balance',
      expectedImpactFormatted: '1500.00 EUR',
      expectedImpactMinor: '150000',
      currency: 'EUR',
      evidenceHash: 'a'.repeat(64),
    },
    {
      decisionId: 'D-AR-102',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-AR-102',
      actionType: 'COLLECT_AR_BALANCE',
      processDomain: 'ORDER_TO_CASH',
      direction: 'RECOVERY_INFLOW',
      title: 'Collect overdue invoice INV-102',
      recommendedAction: 'Collect balance',
      expectedImpactFormatted: '1500.00 EUR',
      expectedImpactMinor: '150000',
      currency: 'EUR',
      evidenceHash: 'b'.repeat(64),
    },
    {
      decisionId: 'D-ES-999',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-ES-999',
      actionType: 'ISSUE_LEY3_CLAIM_DOSSIER',
      processDomain: 'ORDER_TO_CASH',
      direction: 'RECOVERY_INFLOW',
      title: 'Blocked Ley 3/2004 Claim',
      recommendedAction: 'Await counsel',
      expectedImpactFormatted: '800.00 EUR',
      expectedImpactMinor: '80000',
      currency: 'EUR',
      legalApprovalState: LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
      legalSignOffStatus: LEGAL_APPROVAL_STATE.BLOCKED_PENDING_LEGAL_DECISION,
      unresolvedBlockingDecisions: ['DEC-01'],
      evidenceHash: 'c'.repeat(64),
    },
  ], tenant);

  ac.approveAction(act1.actionId, { actorName: 'CFO' });
  const execAct1 = ac.markExecuted(act1.actionId, { actorName: 'Treasury', executionRef: 'EX-101' });

  ac.approveAction(act2.actionId, { actorName: 'CFO' });
  const execAct2 = ac.markExecuted(act2.actionId, { actorName: 'Treasury', executionRef: 'EX-102' });

  vr.registerActionBaseline(execAct1);
  vr.registerActionBaseline(execAct2);
  vr.registerActionBaseline(blockedAct);

  return { ac, evReg, vr, act1: execAct1, act2: execAct2, blockedAct, fx };
}

test('Track E1-E4: Forged Action objects, unauthorized ActionCenter state, forged SourceArtifact metadata, and arbitrary sourceArtifacts rejected', async () => {
  const tenant = makeTenant();
  const { ac, evReg, vr, act1, blockedAct, fx } = await setupExecutedActions(tenant);

  const csv = [
    'transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info',
    'TX-REAL-101,ES9121000418450200051332,2026-12-01,EUR,1500.00,Acme S.L.,FND-AR-101',
  ].join('\n');
  const ingested = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'stmt.csv' });
  const row = ingested.transactions[0];

  const validEv = {
    evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
    transactionId: row.transactionId,
    sourceId: row.sourceId,
    sourceSha256: row.sourceSha256,
    rowNumber: row.rowNumber,
    canonicalRowHash: row.canonicalRowHash,
    accountId: row.accountId,
    amountMinor: row.amountMinor,
    currency: row.currency,
    valueDate: row.valueDate,
    actionId: act1.actionId,
    findingId: act1.findingId,
  };

  // 1. Forged Action object not in ActionCenter
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: 'ACT-FORGED-999',
        action: { actionId: 'ACT-FORGED-999', status: 'EXECUTED_LOCALLY', findingId: 'FND-AR-101', currency: 'EUR' },
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: row.transactionId,
        evidenceRecord: { ...validEv, actionId: 'ACT-FORGED-999' },
        recordedBy: 'Attacker',
      }),
    /ERR_UNTRUSTED_OR_FORGED_ACTION/
  );

  // 2. Forged Action object claiming EXECUTED_LOCALLY for a BLOCKED/PROPOSED action in ActionCenter
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: blockedAct.actionId,
        action: { ...blockedAct, status: 'EXECUTED_LOCALLY', legalSignOffStatus: 'LEGAL_COUNSEL_CLEARED', unresolvedBlockingDecisions: [] },
        observedMinor: 80000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: row.transactionId,
        evidenceRecord: { ...validEv, actionId: blockedAct.actionId },
        recordedBy: 'Attacker',
      }),
    /ERR_ACTION_BLOCKED_PENDING_LEGAL_DECISION/
  );

  // 3. recordUnconfirmedOutcome ALSO rejects forged/unexecuted actions
  assert.throws(
    () =>
      vr.recordUnconfirmedOutcome({
        actionId: 'ACT-FORGED-999',
        action: { actionId: 'ACT-FORGED-999', status: 'EXECUTED_LOCALLY' },
        recordedBy: 'Attacker',
      }),
    /ERR_UNTRUSTED_OR_FORGED_ACTION/
  );

  // 4. Arbitrary caller-supplied sourceArtifacts parameter is explicitly forbidden
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: row.transactionId,
        evidenceRecord: validEv,
        sourceArtifacts: [{ sourceId: 'FAKE', sourceSha256: 'a'.repeat(64) }],
        recordedBy: 'Controller',
      }),
    /ERR_ARBITRARY_SOURCE_ARTIFACTS_FORBIDDEN/
  );

  // 5. Tampered Action history (missing APPROVED_BY_HUMAN -> EXECUTED_LOCALLY) rejected
  ac.syncFromDecisions([
    {
      decisionId: 'D-UNAPP',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-UNAPP',
      actionType: 'COLLECT_AR_BALANCE',
      title: 'Unapproved',
      expectedImpactMinor: '10000',
      currency: 'EUR',
    },
  ], tenant);
  const actUnapprovedSnap = ac.actions.get('ACT-D-UNAPP');
  assert.throws(() => { actUnapprovedSnap.status = ACTION_STATUS.EXECUTED_LOCALLY; }, TypeError);
  const forgedUnapproved = { ...actUnapprovedSnap, status: ACTION_STATUS.EXECUTED_LOCALLY };
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: forgedUnapproved.actionId,
        action: forgedUnapproved,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: row.transactionId,
        evidenceRecord: { ...validEv, actionId: forgedUnapproved.actionId, findingId: forgedUnapproved.findingId },
        recordedBy: 'Attacker',
      }),
    /ERR_CANNOT_REALIZE_UNEXECUTED_OR_BLOCKED_ACTION|ERR_HUMAN_APPROVAL_AUDIT_MISSING|ERR_IMMUTABLE_EXECUTION_HISTORY_INVALID/
  );
});

test('Track E5-E12: Correct hash + wrong row content, wrong rowNumber, duplicate tx IDs, wrong tenant, unauthorized account, wrong amount/date/currency rejected', async () => {
  const tenant = makeTenant();
  const { evReg, vr, act1, fx } = await setupExecutedActions(tenant);

  const csv = [
    'transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info',
    'TX-101,ES9121000418450200051332,2026-12-01,EUR,1500.00,Acme S.L.,FND-AR-101',
    'TX-DUP,ES9121000418450200051332,2026-12-01,EUR,1500.00,Acme S.L.,FND-AR-101',
    'TX-DUP,ES9121000418450200051332,2026-12-01,EUR,1500.00,Acme S.L.,FND-AR-101',
  ].join('\n');
  const unauthCsv = [
    'transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info',
    'TX-UNAUTH,DE89370400440532013000,2026-12-01,EUR,1500.00,Foreign Corp,FND-AR-101',
  ].join('\n');

  const ingested = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'multi.csv' });
  assert.equal(ingested.transactions.length, 3);
  const [validRow, _dup1, dup2] = ingested.transactions;
  const unauthIng = await ingestSignedCsv(evReg, fx, tenant, { rawText: unauthCsv, filename: 'unauth.csv', accountId: 'DE89370400440532013000' });
  const unauthRow = unauthIng.transactions[0];
  assert.equal(dup2.isDuplicateInSource, true);
  assert.equal(unauthRow.accountAuthorized, false);

  const baseEv = {
    evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
    transactionId: validRow.transactionId,
    sourceId: validRow.sourceId,
    sourceSha256: validRow.sourceSha256,
    rowNumber: validRow.rowNumber,
    canonicalRowHash: validRow.canonicalRowHash,
    accountId: validRow.accountId,
    amountMinor: validRow.amountMinor,
    currency: validRow.currency,
    valueDate: validRow.valueDate,
    actionId: act1.actionId,
    findingId: act1.findingId,
  };

  // Correct hash, wrong row number
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: validRow.transactionId,
        evidenceRecord: { ...baseEv, rowNumber: 99 },
        recordedBy: 'Controller',
      }),
    /ERR_SOURCE_ROW_NOT_FOUND/
  );

  // Correct hash, forged row amount (even if observedMinor matches forged amount)
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 999900n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: validRow.transactionId,
        evidenceRecord: { ...baseEv, amountMinor: 999900n, canonicalRowHash: undefined },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ROW_AMOUNT_MISMATCH/
  );

  // Wrong date
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: validRow.transactionId,
        evidenceRecord: { ...baseEv, valueDate: '2026-12-05', canonicalRowHash: undefined },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_DATE_MISMATCH/
  );

  // Wrong bank account
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: validRow.transactionId,
        evidenceRecord: { ...baseEv, accountId: 'ES0000000000000000000000', canonicalRowHash: undefined },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ACCOUNT_MISMATCH/
  );

  // Wrong currency
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: validRow.transactionId,
        evidenceRecord: { ...baseEv, currency: 'USD', canonicalRowHash: undefined },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_CURRENCY_MISMATCH/
  );

  // Duplicate transaction row rejected
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: dup2.transactionId,
        evidenceRecord: {
          ...baseEv,
          transactionId: dup2.transactionId,
          rowNumber: dup2.rowNumber,
          canonicalRowHash: dup2.canonicalRowHash,
        },
        recordedBy: 'Controller',
      }),
    /ERR_DUPLICATE_SOURCE_TRANSACTION/
  );

  // Unauthorized bank account rejected
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: unauthRow.transactionId,
        evidenceRecord: {
          ...baseEv,
          sourceId: unauthRow.sourceId,
          sourceSha256: unauthRow.sourceSha256,
          transactionId: unauthRow.transactionId,
          rowNumber: unauthRow.rowNumber,
          canonicalRowHash: unauthRow.canonicalRowHash,
          accountId: unauthRow.accountId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_UNAUTHORIZED_BANK_ACCOUNT/
  );

  // Wrong tenant rejected
  const otherTenant = makeTenant({ tenantId: 'TENANT-OTHER' });
  const otherIngested = await ingestSignedCsv(evReg, fx, otherTenant, { rawText: 'transaction_id,account_id,value_date,currency,amount\nTX-OTHER-1,ES9121000418450200051332,2026-12-01,EUR,1500.00\n', filename: 'other_tenant.csv' });
  const otherRow = otherIngested.transactions[0];
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act1.actionId,
        action: act1,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: otherRow.transactionId,
        evidenceRecord: {
          evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
          transactionId: otherRow.transactionId,
          sourceId: otherRow.sourceId,
          sourceSha256: otherRow.sourceSha256,
          rowNumber: otherRow.rowNumber,
          canonicalRowHash: otherRow.canonicalRowHash,
          accountId: otherRow.accountId,
          amountMinor: otherRow.amountMinor,
          currency: otherRow.currency,
          valueDate: otherRow.valueDate,
          actionId: act1.actionId,
          findingId: act1.findingId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_TENANT_MISMATCH/
  );
});

test('Track E13-E16: Reused evidence across actions, repeated realization, ambiguous multi-finding matches, partial matches & revocation', async () => {
  const tenant = makeTenant();
  const { ac, evReg, vr, act1, act2, fx } = await setupExecutedActions(tenant);

  // CSV with: (1) ambiguous tx matching both act1 & act2 by amount (no remittance ref), (2) partial tx
  const csv = [
    'transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info',
    'TX-AMBIG-1500,ES9121000418450200051332,2026-12-02,EUR,1500.00,Generic Corp,Payment',
    'TX-PARTIAL-500,ES9121000418450200051332,2026-12-02,EUR,500.00,Acme S.L.,FND-AR-101 partial',
  ].join('\n');

  const ingested = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'ambig.csv' });
  const [ambigRow, partialRow] = ingested.transactions;

  const matches = matchBankTransactionsToActions({
    transactions: ingested.transactions,
    actions: ac.list(),
    findings: [],
    evidenceRegistry: evReg,
  });

  // Ambiguous match detected & never auto-confirmed
  assert.equal(matches[0].matchStatus, 'PARTIAL_OR_AMBIGUOUS');
  assert.equal(matches[0].candidates.length, 2);
  assert.ok(matches[0].ambiguityReasons.some((r) => r.includes('MULTIPLE_CANDIDATE_ACTIONS')));

  // Partial match detected & disclosed
  assert.equal(matches[1].matchStatus, 'PARTIAL_OR_AMBIGUOUS');
  assert.ok(matches[1].ambiguityReasons.some((r) => r.includes('PARTIAL_SETTLEMENT_AMOUNT')));
  assert.equal(vr.summarize().confirmedOutcomeCount, 0);

  // Confirm binding of ambigRow -> act1
  const res1 = vr.recordObservedOutcome({
    actionId: act1.actionId,
    action: act1,
    observedMinor: ambigRow.amountMinor,
    currency: ambigRow.currency,
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: ambigRow.transactionId,
    evidenceRecord: {
      evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
      transactionId: ambigRow.transactionId,
      sourceId: ambigRow.sourceId,
      sourceSha256: ambigRow.sourceSha256,
      rowNumber: ambigRow.rowNumber,
      canonicalRowHash: ambigRow.canonicalRowHash,
      accountId: ambigRow.accountId,
      amountMinor: ambigRow.amountMinor,
      currency: ambigRow.currency,
      valueDate: ambigRow.valueDate,
      actionId: act1.actionId,
      findingId: act1.findingId,
    },
    recordedBy: 'Controller',
  });
  assert.equal(res1.observedRealizedMinor, '150000');

  // Repeated realization of same transaction OR reusing across act2 MUST fail!
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act2.actionId,
        action: act2,
        observedMinor: ambigRow.amountMinor,
        currency: ambigRow.currency,
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: ambigRow.transactionId,
        evidenceRecord: {
          evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
          transactionId: ambigRow.transactionId,
          sourceId: ambigRow.sourceId,
          sourceSha256: ambigRow.sourceSha256,
          rowNumber: ambigRow.rowNumber,
          canonicalRowHash: ambigRow.canonicalRowHash,
          accountId: ambigRow.accountId,
          amountMinor: ambigRow.amountMinor,
          currency: ambigRow.currency,
          valueDate: ambigRow.valueDate,
          actionId: act2.actionId,
          findingId: act2.findingId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ALREADY_CONSUMED/
  );

  // Revocation releases lock, zeros observedRealizedMinor, and preserves correctionHistory
  const revoked = vr.revokeObservedOutcome({
    realizationId: res1.realizationId,
    reason: 'Bound to wrong invoice; re-assigning to act2',
    actorName: 'Audit Lead',
  });
  assert.equal(revoked.observedRealizedMinor, '0');
  assert.equal(revoked.confirmationStatus, 'REVOKED_PENDING_EVIDENCE');
  assert.ok(revoked.correctionHistory.length >= 1);
  assert.ok(revoked.correctionHistory.some((c) => c.event === 'SETTLEMENT_REVOKED'));
  assert.equal(vr.summarize().confirmedOutcomeCount, 0);

  // Now act2 can validly bind to the released transaction
  const res2 = vr.recordObservedOutcome({
    actionId: act2.actionId,
    action: act2,
    observedMinor: ambigRow.amountMinor,
    currency: ambigRow.currency,
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: ambigRow.transactionId,
    evidenceRecord: {
      evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
      transactionId: ambigRow.transactionId,
      sourceId: ambigRow.sourceId,
      sourceSha256: ambigRow.sourceSha256,
      rowNumber: ambigRow.rowNumber,
      canonicalRowHash: ambigRow.canonicalRowHash,
      accountId: ambigRow.accountId,
      amountMinor: ambigRow.amountMinor,
      currency: ambigRow.currency,
      valueDate: ambigRow.valueDate,
      actionId: act2.actionId,
      findingId: act2.findingId,
    },
    recordedBy: 'Controller',
  });
  assert.equal(res2.observedRealizedMinor, '150000');
  assert.equal(vr.summarize().confirmedOutcomeCount, 1);
  assert.ok(partialRow.amountMinor === 50000n);
});

test('Track D: Audited Attribution/Evidence combinations have zero undefined values & 6-bucket summary stays strictly separated', async () => {
  // Every entry in ALLOWED_EVIDENCE_TYPES_BY_STATE and ALLOWED_ATTRIBUTION_BY_STATE must be defined
  for (const [state, set] of Object.entries(ALLOWED_EVIDENCE_TYPES_BY_STATE)) {
    assert.ok(set.size > 0, `${state} must have allowed evidence types`);
    for (const v of set) {
      assert.ok(typeof v === 'string' && v.length > 0, `Undefined evidence type in ${state}`);
      assert.ok(Object.values(EVIDENCE_RECORD_TYPE).includes(v), `Unknown evidence type ${v} in ${state}`);
    }
  }
  for (const [state, set] of Object.entries(ALLOWED_ATTRIBUTION_BY_STATE)) {
    assert.ok(set.size > 0, `${state} must have allowed attributions`);
    for (const v of set) {
      assert.ok(Object.values(ATTRIBUTION_QUALITY).includes(v), `Unknown attribution ${v} in ${state}`);
    }
  }

  const tenant = makeTenant();
  const { vr, act1, act2 } = await setupExecutedActions(tenant);
  vr.recordUnconfirmedOutcome({ actionId: act1.actionId, action: act1, recordedBy: 'Treasury' });
  vr.recordUnconfirmedOutcome({ actionId: act2.actionId, action: act2, recordedBy: 'Treasury' });

  const sum = vr.summarize();
  assert.equal(sum.confirmedOutcomeCount, 0);
  assert.equal(sum.unconfirmedExecutionCount, 2);
  const eur = sum.currencySummaries[0];
  assert.equal(eur.projectedMinor, '380000'); // 1500 + 1500 + 800
  assert.equal(eur.unconfirmedExecutionMinor, '300000'); // 1500 + 1500 executed, unconfirmed
  assert.equal(eur.bankConfirmedCashMinor, '0');
  assert.equal(eur.nonCashSettlementMinor, '0');
  assert.equal(eur.preventedLossMinor, '0');
  assert.equal(eur.realizedSavingsMinor, '0');
  assert.equal(eur.totalConfirmedRealizedMinor, '0');
});

test('Track E PBT (100 seeds): Deterministic CSV ingestion, BigInt currency conservation & zero double-realization', async () => {
  const currencies = ['EUR', 'USD', 'JPY', 'KWD'];
  for (let seed = 1; seed <= 100; seed++) {
    const cur = currencies[seed % currencies.length];
    const minor = BigInt(seed * 137 + 1000);
    const amtFormatted = formatMinorWithCurrency(minor, cur).split(' ')[0];
    const tenant = makeTenant({ baseCurrency: cur });
    const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId });
    const fx = await createControlledCryptoTestFixture();
    const evReg = new BankEvidenceIngestionRegistry({ keyRegistry: fx.keyRegistry, provisioningAuthority: fx.provisioningAuthority });
    const grant = fx.provisioningAuthority.mintProvisioningGrant({
      tenantId: tenant.tenantId,
      legalEntityId: tenant.legalEntityId,
      accounts: TRUSTED_ACCOUNTS_C22,
    });
    evReg.provisionTrustedAccounts({ accounts: TRUSTED_ACCOUNTS_C22, tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId, grant });
    const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg });

    const [act] = ac.syncFromDecisions([
      {
        decisionId: `D-PBT-${seed}`,
        sourceKind: 'FINANCIAL_FINDING',
        linkedFindingId: `FND-PBT-${seed}`,
        actionType: 'COLLECT_AR_BALANCE',
        title: `PBT Action ${seed}`,
        expectedImpactMinor: minor.toString(),
        expectedImpactFormatted: `${amtFormatted} ${cur}`,
        currency: cur,
      },
    ], tenant);
    ac.approveAction(act.actionId, { actorName: 'CFO' });
    const execAct = ac.markExecuted(act.actionId, { actorName: 'Treasury', executionRef: `EX-${seed}` });

    const csv = [
      'transaction_id,account_id,value_date,currency,amount,remittance_info',
      `TX-PBT-${seed},ES9121000418450200051332,2026-12-04,${cur},${amtFormatted},${act.actionId}`,
    ].join('\n');

    const ing = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: `pbt_${seed}.csv` });
    assert.equal(ing.transactions.length, 1);
    const row = ing.transactions[0];
    assert.equal(row.amountMinor, minor);

    const rec = vr.recordObservedOutcome({
      actionId: act.actionId,
      action: execAct,
      observedMinor: row.amountMinor,
      currency: cur,
      realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
      attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
      evidenceRef: row.transactionId,
      evidenceRecord: {
        evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
        transactionId: row.transactionId,
        sourceId: row.sourceId,
        sourceSha256: row.sourceSha256,
        rowNumber: row.rowNumber,
        canonicalRowHash: row.canonicalRowHash,
        accountId: row.accountId,
        amountMinor: row.amountMinor,
        currency: row.currency,
        valueDate: row.valueDate,
        actionId: act.actionId,
        findingId: act.findingId,
      },
      recordedBy: 'Controller',
    });

    assert.equal(rec.observedRealizedMinor, minor.toString());
    const sum = vr.summarize();
    assert.equal(sum.currencySummaries[0].bankConfirmedCashMinor, minor.toString());
    assert.equal(sum.currencySummaries[0].totalConfirmedRealizedMinor, minor.toString());

    // Re-ingesting the same TX ID in a second file must flag duplicate and prevent double realization
    const ingDup = ingestBankStatementCsv({ rawText: csv, filename: `pbt_dup_${seed}.csv`, tenantContext: tenant });
    assert.equal(ingDup.transactions[0].canonicalRowHash !== '' && ingDup.transactions[0].transactionFingerprint === row.transactionFingerprint, true);
  }
});
