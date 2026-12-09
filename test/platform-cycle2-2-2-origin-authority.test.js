// InvoiceGuard Cycle 2.2.2 — Evidence Origin Authentication & Trusted Authority Hardening
// Adversarial & Property-Based Verification Suite (Tracks A–F)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACCOUNT_AUTHORITY_STATE,
  createTenantContext,
  FINANCIAL_VALUE_STATE,
  SOURCE_AUTHENTICITY_STATE,
} from '../src/platform/contracts.js';
import { ActionCenter } from '../src/actions/action-center.js';
import { BankEvidenceIngestionRegistry } from '../src/financial-intelligence/bank-evidence-ingestion.js';
import { createControlledCryptoTestFixture } from '../src/security/server-provisioning.js';
import { sha256 } from '../src/loop/sha256.js';
import { ATTRIBUTION_QUALITY, ValueRealizationLedger } from '../src/financial-intelligence/value-realization.js';
import { runPlatformAnalysis } from '../src/platform/orchestrator.js';

const DEMO_BANK_PROOF = Object.freeze({
  channel: 'PSD2_AIS',
  providerId: 'AIS-IBERIA-GATEWAY',
  authenticatedAt: '2026-12-03T10:00:00Z',
  statementDigest: 'a'.repeat(64),
});

const DEMO_ACCT_PROOF = Object.freeze({
  providerType: 'SIGNED_BANK_CERTIFICATE',
  proofId: 'CERT-ES91-2026',
  verifierIdentity: 'Banco Santander Cert Authority',
  verifiedAt: '2026-12-01T09:00:00Z',
  proofDigest: 'b'.repeat(64),
});

let _seq222 = 0;
async function ingestSignedCsv(reg, fx, tenant, rawText, accountId = 'ES9121000418450200051332', filename = 'bank.csv') {
  _seq222 += 1;
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(rawText),
    accountId,
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: `STMT-C222-${_seq222}`,
  });
  return reg.ingestAuthenticatedBankCsv({
    rawText,
    filename,
    tenantContext: tenant,
    bankOriginProof: proof,
  });
}

async function setupExecutedAction({
  tenantId = 'TEN-222',
  legalEntityId = 'ENT-222',
  expectedImpactMinor = '100000',
  currency = 'EUR',
  authorizedBankAccounts = ['ES9121000418450200051332'],
  trustedProvisioningBoundary = true,
} = {}) {
  const fx = await createControlledCryptoTestFixture();
  const tenant = createTenantContext({
    tenantId,
    legalEntityId,
    baseCurrency: currency,
    consentGranted: true,
  });
  const ac = new ActionCenter([], { tenantId, legalEntityId });
  ac.syncFromDecisions(
    [
      {
        decisionId: 'DEC-222-1',
        linkedFindingId: 'FND-222-1',
        sourceKind: 'FINANCIAL_FINDING',
        actionType: 'COLLECT_OVERDUE_INVOICE',
        processDomain: 'O2C',
        direction: 'CASH_RECOVERY',
        title: 'Collect overdue invoice INV-222',
        recommendedAction: 'Collect EUR 1000.00',
        expectedImpactFormatted: `1000.00 ${currency}`,
        expectedImpactMinor,
        currency,
        evidenceHash: 'c'.repeat(64),
      },
    ],
    tenant
  );
  const actId = 'ACT-DEC-222-1';
  ac.approveAction(actId, { actorName: 'Controller Ana' });
  const act = ac.markExecuted(actId, { actorName: 'Controller Ana', executionRef: 'EXEC-222' });
  const reg = new BankEvidenceIngestionRegistry({
    keyRegistry: fx.keyRegistry,
    provisioningAuthority: fx.provisioningAuthority,
  });
  if (trustedProvisioningBoundary && Array.isArray(authorizedBankAccounts) && authorizedBankAccounts.length > 0) {
    const grant = fx.provisioningAuthority.mintProvisioningGrant({
      tenantId,
      legalEntityId,
      accounts: authorizedBankAccounts,
    });
    reg.provisionTrustedAccounts({
      accounts: authorizedBankAccounts,
      tenantId,
      legalEntityId,
      grant,
    });
  } else if (Array.isArray(authorizedBankAccounts) && authorizedBankAccounts.length > 0) {
    reg.setAuthorizedAccounts(authorizedBankAccounts, { tenantId, legalEntityId });
  }
  const ledger = new ValueRealizationLedger([], {
    actionCenter: ac,
    evidenceRegistry: reg,
    tenantContext: tenant,
  });
  ledger.registerActionBaseline(act);
  return { tenant, ac, act, reg, ledger, fx };
}

test('Track A & F1-F4: Arbitrary ownershipEvidenceRef, UI VERIFIED mode, caller allowlists, and forged structured tenant configs fail closed', async () => {
  const fx = await createControlledCryptoTestFixture();
  const reg = new BankEvidenceIngestionRegistry({ keyRegistry: fx.keyRegistry });

  // F1: Arbitrary ownershipEvidenceRef in VERIFIED_OWNERSHIP_EVIDENCE throws
  assert.throws(
    () =>
      reg.onboardBankAccount({
        tenantId: 'T1',
        legalEntityId: 'E1',
        accountId: 'ES9121000418450200051332',
        currency: 'EUR',
        verificationMode: 'VERIFIED_OWNERSHIP_EVIDENCE',
        ownershipEvidenceRef: 'FAKE-CERT-STRING-123',
        actorName: 'User',
      }),
    /ERR_ASYNC_CRYPTO_VERIFICATION_REQUIRED/
  );

  // DOCUMENT_REFERENCE records DOCUMENT_REFERENCE_SUPPLIED (never INDEPENDENTLY_VERIFIED)
  const docRefAcct = reg.onboardBankAccount({
    tenantId: 'T1',
    legalEntityId: 'E1',
    accountId: 'ES9121000418450200051332',
    currency: 'EUR',
    verificationMode: 'DOCUMENT_REFERENCE',
    ownershipEvidenceRef: 'BANK-CERT-2026-001',
    actorName: 'User',
  });
  assert.equal(docRefAcct.authorityState, ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED);

  // Manual review transitions to DOCUMENT_MANUALLY_REVIEWED (still NOT INDEPENDENTLY_VERIFIED)
  const reviewedAcct = reg.reviewAccountOwnershipDocument({
    tenantId: 'T1',
    legalEntityId: 'E1',
    accountId: 'ES9121000418450200051332',
    reviewerName: 'Controller Ana',
    notes: 'Checked PDF cert',
  });
  assert.equal(reviewedAcct.authorityState, ACCOUNT_AUTHORITY_STATE.DOCUMENT_MANUALLY_REVIEWED);
  assert.equal(reviewedAcct.reviewRecord.independentlyVerified, false);

  // Genuine verificationProof transitions to INDEPENDENTLY_VERIFIED
  const ownProof = await fx.signAccountOwnershipProof({
    accountId: 'ES9121000418450200051332',
    tenantId: 'T1',
    legalEntityId: 'E1',
    providerType: 'SIGNED_BANK_CERTIFICATE',
    proofId: 'CERT-ES91-2026',
    verifierIdentity: 'Banco Santander Cert Authority',
  });
  const verifiedAcct = await reg.verifyAccountIndependently({
    tenantId: 'T1',
    legalEntityId: 'E1',
    accountId: 'ES9121000418450200051332',
    verificationProof: ownProof,
  });
  assert.equal(verifiedAcct.authorityState, ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED);

  // F2: UI HTML does not expose VERIFIED_OWNERSHIP_EVIDENCE self-promotion option
  const html = readFileSync(new URL('../public/local/platform.html', import.meta.url), 'utf8');
  assert.equal(html.includes('value="VERIFIED_OWNERSHIP_EVIDENCE"'), false);

  // F3: Caller-supplied string allowlist without trustedProvisioningBoundary downgrades to USER_ATTESTED
  const unprivTenant = createTenantContext({
    tenantId: 'T1',
    legalEntityId: 'E1',
    consentGranted: true,
    authorizedBankAccounts: ['ES9121000418450200051332'],
  });
  assert.equal(unprivTenant.authorizedBankAccounts[0].authorityState, ACCOUNT_AUTHORITY_STATE.USER_ATTESTED);

  // setAuthorizedAccounts() cannot promote unverified caller data
  const unprivReg = new BankEvidenceIngestionRegistry();
  unprivReg.setAuthorizedAccounts(['ES9121000418450200051332'], { tenantId: 'T1', legalEntityId: 'E1' });
  assert.equal(unprivReg.listTrustedAccounts()[0].authorityState, ACCOUNT_AUTHORITY_STATE.USER_ATTESTED);

  // F4: Forged structured tenant account configuration claiming INDEPENDENTLY_VERIFIED without proof throws
  assert.throws(
    () =>
      createTenantContext({
        tenantId: 'T1',
        legalEntityId: 'E1',
        consentGranted: true,
        authorizedBankAccounts: [
          {
            accountId: 'ES9121000418450200051332',
            authorityState: ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED,
            verificationMethod: 'FORGED_SELF_ASSERTION',
          },
        ],
      }),
    /ERR_FORGED_ACCOUNT_AUTHORITY_STATE/
  );
});

test('Track C & F5-F7: Counterfeit ActionCenter, counterfeit EvidenceRegistry, and caller dependency overrides are rejected', async () => {
  const { act, reg, ledger, tenant, fx } = await setupExecutedAction();

  // Duck-typed fake ActionCenter & fake EvidenceRegistry
  const fakeAc = {
    verifyActionAuthority: () => act,
    verifyOverAllocationException: () => ({ approvedBy: 'Fake', reason: 'Fake' }),
  };
  const fakeReg = {
    verifyEvidenceRecord: () => ({}),
    allocateEvidence: () => ({}),
    getRowByCanonicalHash: () => null,
    releaseAllocation: () => {},
  };

  assert.throws(
    () => new ValueRealizationLedger([], { actionCenter: fakeAc, evidenceRegistry: reg }),
    /ERR_COUNTERFEIT_AUTHORITY_INSTANCE/
  );
  assert.throws(
    () => new ValueRealizationLedger([], { actionCenter: acRef(ledger), evidenceRegistry: fakeReg }),
    /ERR_COUNTERFEIT_AUTHORITY_INSTANCE/
  );
  function acRef() {
    return new ActionCenter();
  }

  const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-DEP-1,ES9121000418450200051332,2026-12-03,EUR,1000.00,${act.actionId}\n`;
  const ing = await ingestSignedCsv(reg, fx, tenant, csv);
  const tx = ing.transactions[0];

  // F5: Passing actionCenter override to recordObservedOutcome throws
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        actionCenter: fakeAc,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN/
  );

  // F6: Passing evidenceRegistry override to recordObservedOutcome throws
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        evidenceRegistry: fakeReg,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN/
  );

  // Valid realization succeeds using bound authorities
  const rec = ledger.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: tx.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: tx.transactionId,
    evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
    recordedBy: 'Controller',
  });

  // F7: Passing evidenceRegistry override to revokeObservedOutcome throws
  assert.throws(
    () =>
      ledger.revokeObservedOutcome({
        realizationId: rec.realizationId,
        evidenceRegistry: fakeReg,
        reason: 'Test',
        actorName: 'Controller',
      }),
    /ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN/
  );
});

test('Track D & F8, F14: Arbitrary overAllocationException objects rejected; ActionCenter governance enforces expiry, revocation & cap', async () => {
  const { ac, act, reg, ledger, tenant, fx } = await setupExecutedAction({ expectedImpactMinor: '100000' });
  const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-EXC-1,ES9121000418450200051332,2026-12-03,EUR,1200.00,${act.actionId}\n`;
  const ing = await ingestSignedCsv(reg, fx, tenant, csv);
  const tx = ing.transactions[0];

  // F8: Arbitrary caller overAllocationException object rejected
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        overAllocationException: { approvedBy: 'Fake CFO', reason: 'Trust me' },
        recordedBy: 'Controller',
      }),
    /ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION/
  );

  // Expired exception rejected
  const expiredExc = ac.grantOverAllocationException({
    actionId: act.actionId,
    additionalAuthorizedMinor: 25000n,
    currency: 'EUR',
    reason: 'Bank fee recovery',
    approverName: 'CFO Ana',
    expiresAt: '2020-01-01T00:00:00Z',
  });
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        overAllocationExceptionId: expiredExc.exceptionId,
        recordedBy: 'Controller',
      }),
    /ERR_OVER_ALLOCATION_EXCEPTION_EXPIRED/
  );

  // Revoked exception rejected
  const revExc = ac.grantOverAllocationException({
    actionId: act.actionId,
    additionalAuthorizedMinor: 25000n,
    currency: 'EUR',
    reason: 'Temp exception',
    approverName: 'CFO Ana',
  });
  ac.revokeOverAllocationException({
    actionId: act.actionId,
    exceptionId: revExc.exceptionId,
    actorName: 'CFO Ana',
    reason: 'Withdrawn',
  });
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        overAllocationExceptionId: revExc.exceptionId,
        recordedBy: 'Controller',
      }),
    /ERR_OVER_ALLOCATION_EXCEPTION_REVOKED/
  );

  // F14: Exception with insufficient cap rejected (1000 + 100 < 1200)
  const smallExc = ac.grantOverAllocationException({
    actionId: act.actionId,
    additionalAuthorizedMinor: 10000n,
    currency: 'EUR',
    reason: 'Small fee',
    approverName: 'CFO Ana',
  });
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: tx.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: tx.transactionId,
        evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
        overAllocationExceptionId: smallExc.exceptionId,
        recordedBy: 'Controller',
      }),
    /ERR_OVER_ALLOCATION_EXCEEDS_AUTHORIZED_EXCEPTION_CAP/
  );

  // Sufficient active exception succeeds
  const validExc = ac.grantOverAllocationException({
    actionId: act.actionId,
    additionalAuthorizedMinor: 20000n,
    currency: 'EUR',
    reason: 'Verified late-payment fee recovery',
    approverName: 'CFO Ana',
  });
  const okRec = ledger.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: tx.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: tx.transactionId,
    evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
    overAllocationExceptionId: validExc.exceptionId,
    recordedBy: 'Controller',
  });
  assert.equal(okRec.observedRealizedMinor, '120000');
  assert.equal(okRec.settlementProgress, 'OVER_ALLOCATED_WITH_EXCEPTION');
});

test('Track B, E & F9-F13: Source authenticity vs SHA-256, human review vs bank-origin, conflicting states, and invalidation', async () => {
  const { act, reg, ledger, tenant, fx } = await setupExecutedAction();

  // F9: User-uploaded CSV has valid SHA-256 but is USER_SUPPLIED_UNAUTHENTICATED
  const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-USR-1,ES9121000418450200051332,2026-12-03,EUR,1000.00,${act.actionId}\n`;
  assert.throws(
    () =>
      reg.ingestBankCsv({
        rawText: csv,
        tenantContext: tenant,
        sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED,
      }),
    /ERR_FORGED_BANK_ORIGIN_AUTHENTICITY/
  );

  const ingUser = reg.ingestBankCsv({ rawText: csv, tenantContext: tenant });
  assert.equal(ingUser.sourceAuthenticity, SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED);
  const txUser = ingUser.transactions[0];

  // Cannot record BANK_CONFIRMED_CASH from user-uploaded CSV
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: txUser.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: txUser.transactionId,
        evidenceRecord: { ...txUser, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_BANK_ORIGIN_AUTHENTICATION_REQUIRED/
  );

  // F10: Human review updates to HUMAN_REVIEWED_BANK_DOCUMENT, explicitly NOT cryptographically verified
  const reviewAuth = reg.recordSourceHumanReview({
    sourceId: ingUser.artifact.sourceId,
    reviewerName: 'Controller Ana',
    reviewNotes: 'Matched against PDF',
  });
  assert.equal(reviewAuth.sourceAuthenticity, SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT);
  assert.equal(reviewAuth.humanReview.cryptographicallyVerified, false);
  assert.equal(reviewAuth.humanReview.bankOriginAuthenticated, false);

  // Still cannot record BANK_CONFIRMED_CASH after human review
  assert.throws(
    () =>
      ledger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: txUser.amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: txUser.transactionId,
        evidenceRecord: { ...txUser, actionId: act.actionId, findingId: act.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_BANK_ORIGIN_AUTHENTICATION_REQUIRED/
  );

  // Zero-IT HUMAN_REVIEWED_RECEIPT succeeds and stays strictly separate from Verified Bank Cash
  const recHuman = ledger.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: txUser.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT,
    attributionQuality: ATTRIBUTION_QUALITY.HUMAN_REVIEWED_BANK_DOCUMENT,
    evidenceRef: txUser.transactionId,
    evidenceRecord: { ...txUser, actionId: act.actionId, findingId: act.findingId },
    recordedBy: 'Controller',
  });
  const sumHuman = ledger.summarize();
  assert.equal(sumHuman.currencySummaries[0].bankConfirmedCashMinor, '0');
  assert.equal(sumHuman.currencySummaries[0].humanReviewedReceiptMinor, '100000');

  // F13: Invalidate source authenticity and revoke settlement preserving correctionHistory
  const inv = reg.invalidateSourceAuthenticity({
    sourceId: ingUser.artifact.sourceId,
    actorName: 'Auditor Luis',
    reason: 'Suspected altered CSV export',
  });
  assert.equal(inv.sourceAuthenticity, SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED);

  const afterRev = ledger.revokeObservedOutcome({
    realizationId: recHuman.realizationId,
    reason: 'Source authenticity invalidated',
    actorName: 'Auditor Luis',
  });
  assert.equal(afterRev.observedRealizedMinor, '0');
  assert.equal(afterRev.correctionHistory.length, 2);

  // F12: Conflicting states — BANK_ORIGIN_AUTHENTICATED CSV on USER_ATTESTED account cannot produce BANK_CONFIRMED_CASH
  const { act: act2, reg: reg2, ledger: ledger2, tenant: tenant2, fx: fx2 } = await setupExecutedAction({
    trustedProvisioningBoundary: false,
  });
  const csv2 = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-CONF-1,ES9121000418450200051332,2026-12-03,EUR,1000.00,${act2.actionId}\n`;
  const ingAuth = await ingestSignedCsv(reg2, fx2, tenant2, csv2);
  assert.throws(
    () =>
      ledger2.recordObservedOutcome({
        actionId: act2.actionId,
        action: act2,
        observedMinor: ingAuth.transactions[0].amountMinor,
        currency: 'EUR',
        realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        evidenceRef: 'TX-CONF-1',
        evidenceRecord: { ...ingAuth.transactions[0], actionId: act2.actionId, findingId: act2.findingId },
        recordedBy: 'Controller',
      }),
    /ERR_UNVERIFIED_BANK_ACCOUNT_FOR_CONFIRMED_CASH/
  );
});

test('Reproducible PBT (100 seeds): Trust-tier separation & BigInt conservation across authenticity & ownership states', async () => {
  let seed = 22201;
  const nextInt = (max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % max;
  };

  for (let i = 0; i < 100; i++) {
    const mode = nextInt(3); // 0: user-supplied, 1: human-reviewed, 2: bank-origin authenticated
    const amountMinor = BigInt(1000 + nextInt(50000));
    const { act, reg, ledger, tenant, fx } = await setupExecutedAction({
      tenantId: `TEN-PBT-${i}`,
      legalEntityId: `ENT-PBT-${i}`,
      expectedImpactMinor: amountMinor.toString(),
      trustedProvisioningBoundary: mode === 2,
    });
    const dec = (Number(amountMinor) / 100).toFixed(2);
    const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-PBT-${i},ES9121000418450200051332,2026-12-03,EUR,${dec},${act.actionId}\n`;
    const ing =
      mode === 2
        ? await ingestSignedCsv(reg, fx, tenant, csv)
        : reg.ingestBankCsv({
            rawText: csv,
            tenantContext: tenant,
            userAttested: mode === 0,
            attestedBy: mode === 0 ? 'Local User' : null,
          });
    if (mode === 1) {
      reg.recordSourceHumanReview({ sourceId: ing.artifact.sourceId, reviewerName: 'Controller' });
    }
    const tx = reg.listTransactions()[0];
    const realizedState =
      mode === 2
        ? FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH
        : mode === 1
        ? FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT
        : FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT;
    const attributionQuality =
      mode === 2
        ? ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED
        : mode === 1
        ? ATTRIBUTION_QUALITY.HUMAN_REVIEWED_BANK_DOCUMENT
        : ATTRIBUTION_QUALITY.USER_ATTESTED_BANK_DOCUMENT;

    ledger.recordObservedOutcome({
      actionId: act.actionId,
      action: act,
      observedMinor: tx.amountMinor,
      currency: 'EUR',
      realizedState,
      attributionQuality,
      evidenceRef: tx.transactionId,
      evidenceRecord: { ...tx, actionId: act.actionId, findingId: act.findingId },
      recordedBy: 'Controller',
    });

    const s = ledger.summarize().currencySummaries[0];
    if (mode === 2) {
      assert.equal(s.bankConfirmedCashMinor, amountMinor.toString());
      assert.equal(s.humanReviewedReceiptMinor, '0');
      assert.equal(s.userAttestedReceiptMinor, '0');
    } else if (mode === 1) {
      assert.equal(s.bankConfirmedCashMinor, '0');
      assert.equal(s.humanReviewedReceiptMinor, amountMinor.toString());
      assert.equal(s.userAttestedReceiptMinor, '0');
    } else {
      assert.equal(s.bankConfirmedCashMinor, '0');
      assert.equal(s.humanReviewedReceiptMinor, '0');
      assert.equal(s.userAttestedReceiptMinor, amountMinor.toString());
    }
  }
});

test('Zero-egress & tenant-isolation check via runPlatformAnalysis()', async () => {
  const tenant = createTenantContext({
    tenantId: 'TEN-ORCH-222',
    legalEntityId: 'ENT-ORCH-222',
    consentGranted: true,
    authorizedBankAccounts: ['ES9121000418450200051332'],
  });
  const res = await runPlatformAnalysis({ sources: [], tenantContext: tenant });
  assert.equal(res.meta.externalAiAuthorized, false);
  assert.equal(res.meta.tenantId, 'TEN-ORCH-222');
});
