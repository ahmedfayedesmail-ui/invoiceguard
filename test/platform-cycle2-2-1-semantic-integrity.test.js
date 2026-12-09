// InvoiceGuard Cycle 2.2.1 — Bank Evidence Semantic & Allocation Integrity Adversarial & PBT Suite
// Covers Tracks A, B, C, D, E, F, and G.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACCOUNT_AUTHORITY_STATE,
  createTenantContext,
  DATE_SEMANTIC_ROLE,
  FINANCIAL_VALUE_STATE,
  formatMinorWithCurrency,
} from '../src/platform/contracts.js';
import { ActionCenter } from '../src/actions/action-center.js';
import {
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

const DEFAULT_PROVISIONED_221 = [
  {
    accountId: 'ES9121000418450200051332',
    legalEntityId: 'ENTITY-ES-01',
    currency: 'EUR',
  },
];

let _seq221 = 0;
async function ingestSignedCsv(evReg, fx, tenant, { rawText, filename = 'stmt.csv', sourceId = null, defaultAccountId = null, accountId = null, dateColumnMapping = null, dateMappingConfirmedBy = null, decimalProfile = null, dateOrder = null }) {
  _seq221 += 1;
  const targetAcct = accountId || defaultAccountId || 'ES9121000418450200051332';
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(rawText),
    accountId: targetAcct,
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: `STMT-C221-${_seq221}`,
  });
  return evReg.ingestAuthenticatedBankCsv({
    rawText,
    filename,
    sourceId,
    tenantContext: tenant,
    defaultAccountId,
    dateColumnMapping,
    dateMappingConfirmedBy,
    decimalProfile,
    dateOrder,
    bankOriginProof: proof,
  });
}

function makeTenant(overrides = {}) {
  return createTenantContext({
    tenantId: 'TENANT-C221',
    legalEntityId: 'ENTITY-ES-01',
    jurisdiction: 'ES',
    baseCurrency: 'EUR',
    consentGranted: true,
    ...overrides,
  });
}

async function setupAction(tenant, { decisionId = 'D-221-1', expectedImpactMinor = '150000', currency = 'EUR', legalEntityId = null, provisionedAccounts = DEFAULT_PROVISIONED_221 } = {}) {
  const fx = await createControlledCryptoTestFixture();
  const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: legalEntityId || tenant.legalEntityId });
  const evReg = new BankEvidenceIngestionRegistry({
    keyRegistry: fx.keyRegistry,
    provisioningAuthority: fx.provisioningAuthority,
  });
  if (Array.isArray(provisionedAccounts) && provisionedAccounts.length > 0) {
    const grant = fx.provisioningAuthority.mintProvisioningGrant({
      tenantId: tenant.tenantId,
      legalEntityId: legalEntityId || tenant.legalEntityId,
      accounts: provisionedAccounts,
    });
    evReg.provisionTrustedAccounts({
      accounts: provisionedAccounts,
      tenantId: tenant.tenantId,
      legalEntityId: legalEntityId || tenant.legalEntityId,
      grant,
    });
  }
  const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg });

  const [proposed] = ac.syncFromDecisions([
    {
      decisionId,
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: `FND-${decisionId}`,
      tenantId: tenant.tenantId,
      legalEntityId: legalEntityId || tenant.legalEntityId,
      actionType: 'COLLECT_AR_BALANCE',
      processDomain: 'ORDER_TO_CASH',
      direction: 'RECOVERY_INFLOW',
      title: `Collect ${decisionId}`,
      recommendedAction: 'Collect balance',
      expectedImpactFormatted: formatMinorWithCurrency(BigInt(expectedImpactMinor), currency),
      expectedImpactMinor,
      currency,
      evidenceHash: 'a'.repeat(64),
    },
  ], tenant);

  ac.approveAction(proposed.actionId, { actorName: 'CFO' });
  const execAct = ac.markExecuted(proposed.actionId, { actorName: 'Treasury', executionRef: `EX-${decisionId}` });
  vr.registerActionBaseline(execAct);
  return { ac, evReg, vr, act: execAct, fx };
}

test('Track A (2.2.1): No authorized account allowlist fails closed, fallback IBAN does not prove ownership, caller override blocked, user-attested vs verified', async () => {
  // 1. Tenant with NO authorizedBankAccounts -> ACCOUNT_AUTHORITY_UNVERIFIED
  const noAuthTenant = createTenantContext({
    tenantId: 'TENANT-NO-AUTH',
    legalEntityId: 'ENTITY-01',
    baseCurrency: 'EUR',
    consentGranted: true,
    authorizedBankAccounts: null,
  });
  const { evReg: noAuthReg, vr: noAuthVr, act: noAuthAct, fx: noAuthFx } = await setupAction(noAuthTenant, { provisionedAccounts: [] });
  const csvNoAcctCol = [
    'transaction_id,value_date,currency,amount,remittance_info',
    `TX-NOAUTH-1,2026-12-01,EUR,1500.00,${noAuthAct.actionId}`,
  ].join('\n');
  const ing1 = await ingestSignedCsv(noAuthReg, noAuthFx, noAuthTenant, { rawText: csvNoAcctCol,
    filename: 'no_auth.csv',
    
    defaultAccountId: 'ES9121000418450200051332', });
  assert.equal(ing1.transactions[0].accountAuthorityState, ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED);
  assert.equal(ing1.transactions[0].accountAuthorized, false);
  assert.ok(ing1.transactions[0].warnings.includes('FALLBACK_ACCOUNT_DOES_NOT_PROVE_OWNERSHIP'));

  assert.throws(
    () =>
      noAuthVr.recordObservedOutcome({
        actionId: noAuthAct.actionId,
        action: noAuthAct,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: ing1.transactions[0].transactionId,
        evidenceRecord: {
          ...ing1.transactions[0],
          actionId: noAuthAct.actionId,
          findingId: noAuthAct.findingId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_UNAUTHORIZED_BANK_ACCOUNT/
  );

  // 2. User-attested account -> ACCOUNT_USER_ATTESTED (blocked for BANK_CONFIRMED_CASH)
  noAuthReg.onboardBankAccount({
    tenantId: noAuthTenant.tenantId,
    legalEntityId: noAuthTenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    currency: 'EUR',
    verificationMode: 'USER_ATTESTATION',
    actorName: 'Local Controller',
  });
  const ingAttested = await ingestSignedCsv(noAuthReg, noAuthFx, noAuthTenant, { rawText: csvNoAcctCol,
    filename: 'attested.csv',
    
    defaultAccountId: 'ES9121000418450200051332', });
  assert.equal(ingAttested.transactions[0].accountAuthorityState, ACCOUNT_AUTHORITY_STATE.USER_ATTESTED);
  assert.equal(ingAttested.transactions[0].accountAuthorized, false);
  assert.throws(
    () =>
      noAuthVr.recordObservedOutcome({
        actionId: noAuthAct.actionId,
        action: noAuthAct,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: ingAttested.transactions[0].transactionId,
        evidenceRecord: {
          ...ingAttested.transactions[0],
          actionId: noAuthAct.actionId,
          findingId: noAuthAct.findingId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_UNVERIFIED_BANK_ACCOUNT_FOR_CONFIRMED_CASH/
  );

  // 3. Verified ownership evidence -> ACCOUNT_AUTHORITY_VERIFIED (succeeds)
  noAuthReg.onboardBankAccount({
    tenantId: noAuthTenant.tenantId,
    legalEntityId: noAuthTenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    currency: 'EUR',
    verificationMode: 'USER_ATTESTATION',
    actorName: 'Treasury Lead',
  });
  const ownProof = await noAuthFx.signAccountOwnershipProof({
    accountId: 'ES9121000418450200051332',
    tenantId: noAuthTenant.tenantId,
    legalEntityId: noAuthTenant.legalEntityId,
    providerType: 'SIGNED_BANK_CERTIFICATE',
    proofId: 'CERT-9988',
    verifierIdentity: 'Bank Cert Authority',
  });
  await noAuthReg.verifyAccountIndependently({
    tenantId: noAuthTenant.tenantId,
    legalEntityId: noAuthTenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    verificationProof: ownProof,
  });
  const ingVerified = await ingestSignedCsv(noAuthReg, noAuthFx, noAuthTenant, { rawText: csvNoAcctCol,
    filename: 'verified.csv',
    
    defaultAccountId: 'ES9121000418450200051332', });
  assert.equal(ingVerified.transactions[0].accountAuthorityState, ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED);
  assert.equal(ingVerified.transactions[0].accountAuthorized, true);

  // 4. Caller-supplied allowlist cannot override trusted tenant config
  const trustedTenant = makeTenant({ authorizedBankAccounts: [{ accountId: 'ES9121000418450200051332', legalEntityId: 'ENTITY-ES-01', currency: 'EUR' }] });
  assert.throws(
    () =>
      ingestBankStatementCsv({
        rawText: 'transaction_id,account_id,value_date,currency,amount\nTX-1,DE89370400440532013000,2026-12-01,EUR,100.00\n',
        tenantContext: trustedTenant,
        authorizedAccounts: ['DE89370400440532013000'],
      }),
    /ERR_CALLER_ACCOUNT_ALLOWLIST_OVERRIDE_FORBIDDEN/
  );

  // 5. Wrong legal entity on row -> ACCOUNT_NOT_AUTHORIZED
  const wrongEntityCsv = [
    'transaction_id,account_id,legal_entity_id,value_date,currency,amount',
    'TX-ENT-1,ES9121000418450200051332,ENTITY-OTHER-99,2026-12-01,EUR,100.00',
  ].join('\n');
  const ingWrongEnt = ingestBankStatementCsv({ rawText: wrongEntityCsv, tenantContext: trustedTenant });
  assert.equal(ingWrongEnt.transactions[0].accountAuthorityState, ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED);
  assert.ok(ingWrongEnt.transactions[0].warnings.includes('ACCOUNT_LEGAL_ENTITY_MISMATCH'));
});

test('Track B (2.2.1): Generic/booking/transaction dates are quarantined and never substitute valueDate; postingDate vs valueDate kept distinct', async () => {
  const tenant = makeTenant();
  const { evReg, vr, act, fx } = await setupAction(tenant);

  // 1. Generic "date" column without value_date -> quarantined
  const genericCsv = [
    'transaction_id,account_id,date,currency,amount,remittance_info',
    `TX-GEN-1,ES9121000418450200051332,2026-12-01,EUR,1500.00,${act.actionId}`,
  ].join('\n');
  const ingGen = await ingestSignedCsv(evReg, fx, tenant, { rawText: genericCsv, filename: 'generic.csv' });
  assert.equal(ingGen.transactions[0].dateQuarantined, true);
  assert.equal(ingGen.transactions[0].valueDate, null);
  assert.equal(ingGen.transactions[0].dateRole, DATE_SEMANTIC_ROLE.AMBIGUOUS_GENERIC_DATE);
  assert.equal(ingGen.transactions[0].dateProvenance.sourceFieldName, 'date');
  assert.equal(ingGen.transactions[0].dateProvenance.mappingDecision, 'QUARANTINED_AMBIGUOUS_GENERIC_DATE');

  // Matching blocks quarantined date
  const mGen = matchBankTransactionsToActions({ transactions: ingGen.transactions, actions: [act], evidenceRegistry: evReg });
  assert.equal(mGen[0].matchStatus, 'QUARANTINED_DATE');

  // Realization blocks quarantined date even if caller spoofs valueDate
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: 150000n,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: ingGen.transactions[0].transactionId,
        evidenceRecord: {
          ...ingGen.transactions[0],
          valueDate: '2026-12-01',
          actionId: act.actionId,
          findingId: act.findingId,
        },
        recordedBy: 'Controller',
      }),
    /ERR_AMBIGUOUS_OR_UNVERIFIED_BANK_DATE/
  );

  // 2. Explicit user confirmation mapping promotes generic "date" with audit provenance
  const ingConfirmed = await ingestSignedCsv(evReg, fx, tenant, {
    rawText: genericCsv,
    filename: 'generic_confirmed.csv',
    dateColumnMapping: { date: DATE_SEMANTIC_ROLE.BANK_VALUE_DATE },
    dateMappingConfirmedBy: 'Senior Treasury Manager',
  });
  assert.equal(ingConfirmed.transactions[0].dateQuarantined, false);
  assert.equal(ingConfirmed.transactions[0].valueDate, '2026-12-01');
  assert.equal(ingConfirmed.transactions[0].dateProvenance.mappingDecision, 'USER_CONFIRMED_MAPPING');
  assert.equal(ingConfirmed.transactions[0].dateProvenance.confirmedBy, 'Senior Treasury Manager');

  // 3. Posting date differing from value date preserves both without substitution
  const bothDatesCsv = [
    'transaction_id,account_id,value_date,posting_date,transaction_date,settlement_date,currency,amount',
    'TX-DIFF-1,ES9121000418450200051332,2026-12-03,2026-12-01,2026-11-30,2026-12-04,EUR,1500.00',
  ].join('\n');
  const ingBoth = await ingestSignedCsv(evReg, fx, tenant, { rawText: bothDatesCsv, filename: 'both_dates.csv' });
  const txBoth = ingBoth.transactions[0];
  assert.equal(txBoth.valueDate, '2026-12-03');
  assert.equal(txBoth.postingDate, '2026-12-01');
  assert.equal(txBoth.transactionDate, '2026-11-30');
  assert.equal(txBoth.settlementDate, '2026-12-04');
  assert.equal(txBoth.dateRole, DATE_SEMANTIC_ROLE.BANK_VALUE_DATE);
});

test('Track C (2.2.1): Missing currency never defaults to baseCurrency; account currency mismatch quarantined; 0/2/3/4-decimal currencies verified', async () => {
  const noAcctCurTenant = createTenantContext({
    tenantId: 'TENANT-CUR',
    legalEntityId: 'ENTITY-CUR',
    baseCurrency: 'EUR',
    consentGranted: true,
    authorizedBankAccounts: [
      {
        accountId: 'ES9121000418450200051332',
        legalEntityId: 'ENTITY-CUR',
        currency: null,
      },
    ],
  });

  // Missing currency column + no account-specific currency -> rejected/quarantined
  const missingCurCsv = [
    'transaction_id,account_id,value_date,amount',
    'TX-NOCUR-1,ES9121000418450200051332,2026-12-01,100.00',
  ].join('\n');
  const ingMissing = ingestBankStatementCsv({ rawText: missingCurCsv, tenantContext: noAcctCurTenant });
  assert.equal(ingMissing.transactions.length, 0);
  assert.equal(ingMissing.rejectedRows[0].reason, 'ERR_MISSING_BANK_CURRENCY');

  // Account-specific currency mismatch (account is EUR, row says USD) -> quarantined
  const eurTenant = makeTenant({ authorizedBankAccounts: [{ accountId: 'ES9121000418450200051332', legalEntityId: 'ENTITY-ES-01', currency: 'EUR' }] });
  const mismatchCsv = [
    'transaction_id,account_id,value_date,currency,amount',
    'TX-CUR-MIS,ES9121000418450200051332,2026-12-01,USD,100.00',
  ].join('\n');
  const ingMismatch = ingestBankStatementCsv({ rawText: mismatchCsv, tenantContext: eurTenant });
  assert.equal(ingMismatch.transactions[0].currencyQuarantined, true);
  assert.equal(ingMismatch.quarantinedRows.length, 1);

  // 0-, 2-, 3-, and 4-decimal currencies
  const multiCurTenant = createTenantContext({
    tenantId: 'TENANT-MULTI-DEC',
    legalEntityId: 'ENTITY-MD',
    baseCurrency: 'EUR',
    consentGranted: true,
    authorizedBankAccounts: ['ACCT-JPY', 'ACCT-EUR', 'ACCT-KWD', 'ACCT-CLF'],
  });
  const multiCsv = [
    'transaction_id,account_id,value_date,currency,amount',
    'TX-JPY,ACCT-JPY,2026-12-01,JPY,15000',
    'TX-EUR,ACCT-EUR,2026-12-01,EUR,150.25',
    'TX-KWD,ACCT-KWD,2026-12-01,KWD,150.125',
    'TX-CLF,ACCT-CLF,2026-12-01,CLF,12.3456',
  ].join('\n');
  const ingMulti = ingestBankStatementCsv({ rawText: multiCsv, tenantContext: multiCurTenant, decimalProfile: 'STRICT_ISO_DOT' });
  assert.equal(ingMulti.transactions[0].amountMinor, 15000n);
  assert.equal(ingMulti.transactions[1].amountMinor, 15025n);
  assert.equal(ingMulti.transactions[2].amountMinor, 150125n);
  assert.equal(ingMulti.transactions[3].amountMinor, 123456n);
});

test('Track D (2.2.1): Multiple partial settlements (N:1), exact BigInt aggregation, duplicate prevention, over-realization cap & single-component revocation', async () => {
  const tenant = makeTenant();
  const { evReg, vr, act, fx } = await setupAction(tenant, { expectedImpactMinor: '150000' });

  const csv = [
    'transaction_id,account_id,value_date,currency,amount,remittance_info',
    `TX-PART-1,ES9121000418450200051332,2026-12-01,EUR,500.00,${act.actionId}`,
    `TX-PART-2,ES9121000418450200051332,2026-12-02,EUR,1000.00,${act.actionId}`,
    `TX-OVER-3,ES9121000418450200051332,2026-12-03,EUR,200.00,${act.actionId}`,
  ].join('\n');
  const ing = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'partial.csv' });
  const [tx1, tx2, tx3] = ing.transactions;

  // First partial payment (500.00 EUR)
  const r1 = vr.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: tx1.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: tx1.transactionId,
    evidenceRecord: { ...tx1, actionId: act.actionId, findingId: act.findingId },
    recordedBy: 'Controller',
  });
  assert.equal(r1.observedRealizedMinor, '50000');
  assert.equal(r1.settlementProgress, 'PARTIAL_SETTLEMENT');
  assert.equal(r1.settlements.length, 1);

  // Duplicate submission of tx1 rejected
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx1.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx1.transactionId,
        evidenceRecord: { ...tx1, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_EVIDENCE_ALREADY_CONSUMED/
  );

  // Second partial payment (1000.00 EUR) aggregates without overwriting tx1
  const r2 = vr.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: tx2.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: tx2.transactionId,
    evidenceRecord: { ...tx2, actionId: act.actionId, findingId: act.findingId },
    recordedBy: 'Controller',
  });
  assert.equal(r2.observedRealizedMinor, '150000');
  assert.equal(r2.settlementProgress, 'FULLY_SETTLED');
  assert.equal(r2.settlements.length, 2);
  assert.equal(r2.verifiedEvidenceBindings.length, 2);

  // Third payment exceeding supported amount (1500.00) rejected without explicit exception
  assert.throws(
    () =>
      vr.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx3.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx3.transactionId,
        evidenceRecord: { ...tx3, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_REALIZATION_EXCEEDS_SUPPORTED_AMOUNT/
  );

  // Revoking without settlementId when >1 active settlement exists fails closed
  assert.throws(
    () =>
      vr.revokeObservedOutcome({
        realizationId: r2.realizationId,
        reason: 'Ambiguous revoke',
        actorName: 'Auditor',
      }),
    /ERR_SETTLEMENT_ID_REQUIRED_FOR_MULTI_SETTLEMENT_REVOCATION/
  );

  // Revoking ONLY settlement 1 preserves settlement 2 (1000.00 EUR) and releases only tx1
  const set1Id = r2.settlements[0].settlementId;
  const afterRev = vr.revokeObservedOutcome({
    realizationId: r2.realizationId,
    settlementId: set1Id,
    reason: 'TX-PART-1 belonged to another customer',
    actorName: 'Auditor',
  });
  assert.equal(afterRev.observedRealizedMinor, '100000');
  assert.equal(afterRev.settlementProgress, 'PARTIAL_SETTLEMENT');
  assert.equal(evReg.isTransactionConsumed(tx1), false);
  assert.equal(evReg.isTransactionConsumed(tx2), true);
  assert.ok(afterRev.correctionHistory.some((h) => h.event === 'SETTLEMENT_REVOKED' && h.settlementId === set1Id));
});

test('Track E (2.2.1): Matching safety, exact ref + wrong amount, oversized tx, grouped deposits, manual override & conservation invariant', async () => {
  const tenant = makeTenant();
  const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId });
  const fx = await createControlledCryptoTestFixture();
  const evReg = new BankEvidenceIngestionRegistry({
    keyRegistry: fx.keyRegistry,
    provisioningAuthority: fx.provisioningAuthority,
  });
  const grantE = fx.provisioningAuthority.mintProvisioningGrant({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accounts: DEFAULT_PROVISIONED_221,
  });
  evReg.provisionTrustedAccounts({
    accounts: DEFAULT_PROVISIONED_221,
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    grant: grantE,
  });
  const vr = new ValueRealizationLedger([], { actionCenter: ac, evidenceRegistry: evReg });

  const [a1, a2] = ac.syncFromDecisions([
    {
      decisionId: 'D-E1',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-E1',
      actionType: 'COLLECT_AR_BALANCE',
      title: 'Collect E1',
      expectedImpactMinor: '100000',
      expectedImpactFormatted: '1000.00 EUR',
      currency: 'EUR',
    },
    {
      decisionId: 'D-E2',
      sourceKind: 'FINANCIAL_FINDING',
      linkedFindingId: 'FND-E2',
      actionType: 'COLLECT_AR_BALANCE',
      title: 'Collect E2',
      expectedImpactMinor: '50000',
      expectedImpactFormatted: '500.00 EUR',
      currency: 'EUR',
    },
  ], tenant);

  ac.approveAction(a1.actionId, { actorName: 'CFO' });
  const exec1 = ac.markExecuted(a1.actionId, { actorName: 'Ops' });
  ac.approveAction(a2.actionId, { actorName: 'CFO' });
  const exec2 = ac.markExecuted(a2.actionId, { actorName: 'Ops' });

  const csv = [
    'transaction_id,account_id,value_date,currency,amount,remittance_info',
    `TX-WRONG-AMT,ES9121000418450200051332,2026-12-01,EUR,900.00,${exec1.actionId} ${exec1.findingId}`,
    `TX-OVERSIZE,ES9121000418450200051332,2026-12-01,EUR,2500.00,${exec1.actionId}`,
    `TX-GROUPED,ES9121000418450200051332,2026-12-01,EUR,1500.00,${exec1.actionId} ${exec2.actionId}`,
  ].join('\n');
  const ing = await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'safety.csv' });
  const matches = matchBankTransactionsToActions({
    transactions: ing.transactions,
    actions: ac.list(),
    evidenceRegistry: evReg,
    realizationLedger: vr,
  });

  // 1. Exact ref + wrong amount is NEVER EXACT_CANDIDATE
  assert.notEqual(matches[0].matchStatus, 'EXACT_CANDIDATE');
  assert.ok(matches[0].ambiguityReasons.includes('EXACT_REFERENCE_BUT_AMOUNT_MISMATCH'));

  // 2. Oversized tx is NEVER EXACT_CANDIDATE and flags TRANSACTION_EXCEEDS_ACTION_OUTSTANDING_AMOUNT
  assert.notEqual(matches[1].matchStatus, 'EXACT_CANDIDATE');
  assert.ok(matches[1].ambiguityReasons.includes('TRANSACTION_EXCEEDS_ACTION_OUTSTANDING_AMOUNT'));

  // 3. Grouped deposit is QUARANTINED_GROUPED_DEPOSIT
  assert.equal(matches[2].matchStatus, 'QUARANTINED_GROUPED_DEPOSIT');
  assert.ok(matches[2].ambiguityReasons.includes('GROUPED_DEPOSIT_MULTI_ACTION_SPLIT_NOT_SUPPORTED'));

  // 4. Manual partial allocation of oversized tx preserves remainder & conservation invariant
  const oversizedTx = ing.transactions[1];
  const rAlloc = vr.recordObservedOutcome({
    actionId: exec1.actionId,
    action: exec1,
    observedMinor: 100000n,
    allocatedMinor: 100000n,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: oversizedTx.transactionId,
    evidenceRecord: { ...oversizedTx, actionId: exec1.actionId, findingId: exec1.findingId },
    isManualOverride: true,
    overrideReason: 'Allocated 1000.00 EUR of 2500.00 EUR wire; 1500.00 EUR remains unallocated',
    recordedBy: 'Controller',
  });
  assert.equal(rAlloc.settlements[0].matchClassification, 'MANUAL_OVERRIDE');
  assert.equal(rAlloc.settlements[0].allocatedMinor, '100000');
  assert.equal(rAlloc.settlements[0].transactionAmountMinor, '250000');
  assert.equal(rAlloc.settlements[0].unallocatedRemainderMinor, '150000');
  assert.equal(evReg.getUnallocatedRemainderMinor(oversizedTx), 150000n);
  const summary = vr.summarize();
  assert.equal(summary.unallocatedBankCashByCurrency[0].unallocatedMinor, '390000'); // 900 + 1500 + 1500 = 3900? Wait: 900.00 + 1500.00 rem + 1500.00 = 3900.00 (390000)
});

test('Track F (2.2.1): State encapsulation blocks direct mutation of ActionCenter, BankEvidenceIngestionRegistry, and ValueRealizationLedger', async () => {
  const tenant = makeTenant();
  const { ac, evReg, vr, act, fx } = await setupAction(tenant);

  // ActionCenter snapshots are frozen and detached from internal #actions
  const snapMap = ac.actions;
  snapMap.set('ACT-FORGED', { actionId: 'ACT-FORGED', status: 'EXECUTED_LOCALLY' });
  assert.equal(ac.getAction('ACT-FORGED'), null);
  assert.throws(() => { ac.getAction(act.actionId).status = 'REJECTED_BY_HUMAN'; }, TypeError);

  // ValueRealizationLedger snapshots are frozen and detached from internal #records
  const recMap = vr.records;
  recMap.set('REAL-FORGED', { realizationId: 'REAL-FORGED' });
  assert.equal(vr.getRecord('REAL-FORGED'), null);
  assert.throws(() => { vr.summarize().records[0].observedRealizedMinor = '9999999'; }, TypeError);

  // BankEvidenceIngestionRegistry snapshots are frozen
  const csv = [
    'transaction_id,account_id,value_date,currency,amount',
    'TX-ENC-1,ES9121000418450200051332,2026-12-01,EUR,100.00',
  ].join('\n');
  await ingestSignedCsv(evReg, fx, tenant, { rawText: csv, filename: 'enc.csv' });
  assert.throws(() => { evReg.listTransactions()[0].accountAuthorized = false; }, TypeError);
});

test('Track G PBT (100 seeds): Multi-currency (0/2/3/4 dec), N:1 partial settlements, revocation & allocation conservation', async () => {
  const curs = [
    { code: 'JPY', dec: 0 },
    { code: 'EUR', dec: 2 },
    { code: 'KWD', dec: 3 },
    { code: 'CLF', dec: 4 },
  ];

  for (let seed = 1; seed <= 100; seed++) {
    const c = curs[seed % curs.length];
    const scale = 10n ** BigInt(c.dec);
    const p1 = BigInt((seed * 17) % 900 + 10) * scale + BigInt(seed % Number(scale || 1n));
    const p2 = BigInt((seed * 31) % 900 + 10) * scale;
    const total = p1 + p2;

    const fmt = (m) => {
      if (c.dec === 0) return m.toString();
      const whole = m / scale;
      const frac = (m % scale).toString().padStart(c.dec, '0');
      return `${whole.toString()}.${frac}`;
    };

    const tenant = createTenantContext({
      tenantId: `T-PBT-${seed}`,
      legalEntityId: `E-PBT-${seed}`,
      baseCurrency: c.code,
      consentGranted: true,
    });
    const { vr, evReg, act, fx } = await setupAction(tenant, {
      decisionId: `D-PBT-${seed}`,
      expectedImpactMinor: total.toString(),
      currency: c.code,
      provisionedAccounts: [{ accountId: 'ACCT-PBT-01', legalEntityId: `E-PBT-${seed}`, currency: c.code }],
    });

    const csv = [
      'transaction_id,account_id,value_date,currency,amount,remittance_info',
      `TX-A-${seed},ACCT-PBT-01,2026-12-01,${c.code},${fmt(p1)},${act.actionId}`,
      `TX-B-${seed},ACCT-PBT-01,2026-12-02,${c.code},${fmt(p2)},${act.actionId}`,
    ].join('\n');
    const ing = await ingestSignedCsv(evReg, fx, tenant, {
      rawText: csv,
      filename: `pbt_${seed}.csv`,
      accountId: 'ACCT-PBT-01',
      decimalProfile: 'STRICT_ISO_DOT',
    });
    const [r1, r2] = ing.transactions;

    vr.recordObservedOutcome({
      actionId: act.actionId,
      action: act,
      observedMinor: r1.amountMinor,
      currency: c.code,
      realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
      attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
      evidenceRef: r1.transactionId,
      evidenceRecord: { ...r1, actionId: act.actionId, findingId: act.findingId },
      recordedBy: 'PBT',
    });
    const both = vr.recordObservedOutcome({
      actionId: act.actionId,
      action: act,
      observedMinor: r2.amountMinor,
      currency: c.code,
      realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
      attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
      evidenceRef: r2.transactionId,
      evidenceRecord: { ...r2, actionId: act.actionId, findingId: act.findingId },
      recordedBy: 'PBT',
    });
    assert.equal(BigInt(both.observedRealizedMinor), total);

    // Revoke first settlement; second remains exact
    const afterRev = vr.revokeObservedOutcome({
      realizationId: both.realizationId,
      settlementId: both.settlements[0].settlementId,
      reason: 'PBT partial revoke',
      actorName: 'PBT',
    });
    assert.equal(BigInt(afterRev.observedRealizedMinor), p2);
    assert.equal(evReg.getUnallocatedRemainderMinor(r1), p1);
    assert.equal(evReg.getUnallocatedRemainderMinor(r2), 0n);
  }
});
