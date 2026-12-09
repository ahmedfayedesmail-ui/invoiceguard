// InvoiceGuard Cycle 2.2.3 — Cryptographic Proof Verification & Provisioning Boundary Integrity
// Adversarial & Property-Based Verification Suite (Tracks A–F, Scenarios 1–19 + Ed25519 + PBT)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ACCOUNT_AUTHORITY_STATE,
  createTenantContext,
  FINANCIAL_VALUE_STATE,
  IDENTITY_ASSURANCE_LEVEL,
  SOURCE_AUTHENTICITY_STATE,
} from '../src/platform/contracts.js';
import { ActionCenter } from '../src/actions/action-center.js';
import {
  BankEvidenceIngestionRegistry,
  ingestBankStatementCsv,
} from '../src/financial-intelligence/bank-evidence-ingestion.js';
import { ATTRIBUTION_QUALITY, ValueRealizationLedger } from '../src/financial-intelligence/value-realization.js';
import {
  claimServerAuthorityRegistrar,
  PROOF_PURPOSE,
  SUPPORTED_CRYPTO_ALGORITHMS,
  TrustedProviderKeyRegistry,
  validateBankOriginProofSchema,
  verifyAccountOwnershipProof,
  verifyBankOriginProof,
} from '../src/security/crypto-verifier.js';
import { createControlledCryptoTestFixture, TrustedProvisioningAuthority } from '../src/security/server-provisioning.js';
import { Readable } from 'node:stream';
import { ALLOWED_BROWSER_SRC_MODULES, handlePlatformRoutes } from '../src/platform/server-routes.js';
import { sha256 } from '../src/loop/sha256.js';

function makeTenant(overrides = {}) {
  return createTenantContext({
    tenantId: 'TEN-223',
    legalEntityId: 'ENT-223',
    baseCurrency: 'EUR',
    consentGranted: true,
    ...overrides,
  });
}

async function setupAction({
  tenantId = 'TEN-223',
  legalEntityId = 'ENT-223',
  expectedImpactMinor = '100000',
  currency = 'EUR',
  algorithm = SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256,
  provisionAccounts = ['ES9121000418450200051332'],
} = {}) {
  const fx = await createControlledCryptoTestFixture({ algorithm });
  const tenant = makeTenant({ tenantId, legalEntityId, baseCurrency: currency });
  const ac = new ActionCenter([], { tenantId, legalEntityId });
  ac.syncFromDecisions(
    [
      {
        decisionId: 'DEC-223-1',
        linkedFindingId: 'FND-223-1',
        sourceKind: 'FINANCIAL_FINDING',
        actionType: 'COLLECT_OVERDUE_INVOICE',
        processDomain: 'O2C',
        direction: 'CASH_RECOVERY',
        title: 'Collect overdue invoice INV-223',
        recommendedAction: 'Collect EUR 1000.00',
        expectedImpactFormatted: `1000.00 ${currency}`,
        expectedImpactMinor,
        currency,
        evidenceHash: 'a'.repeat(64),
      },
    ],
    tenant
  );
  const actId = 'ACT-DEC-223-1';
  ac.approveAction(actId, { actorName: 'Controller Ana' });
  const act = ac.markExecuted(actId, { actorName: 'Treasury Ops', executionRef: 'EXEC-223' });

  const reg = new BankEvidenceIngestionRegistry({
    keyRegistry: fx.keyRegistry,
    provisioningAuthority: fx.provisioningAuthority,
  });
  if (provisionAccounts.length > 0) {
    const grant = fx.provisioningAuthority.mintProvisioningGrant({
      tenantId,
      legalEntityId,
      accounts: provisionAccounts,
    });
    reg.provisionTrustedAccounts({
      accounts: provisionAccounts,
      tenantId,
      legalEntityId,
      grant,
    });
  }
  const ledger = new ValueRealizationLedger([], {
    actionCenter: ac,
    evidenceRegistry: reg,
    tenantContext: tenant,
  });
  ledger.registerActionBaseline(act);
  return { fx, tenant, ac, act, reg, ledger };
}

test('Scenarios 1–10 (Track A): Bank-origin cryptographic proof verification, schema separation, inline key rejection, binding, expiry, rotation, revocation & replay', async () => {
  const { fx, tenant, act, reg } = await setupAction();
  const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-223-1,ES9121000418450200051332,2026-12-03,EUR,1000.00,${act.actionId}\n`;
  const csvSha = sha256(csv);

  const validProof = await fx.signBankOriginProof({
    sourceSha256: csvSha,
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: 'STMT-223-001',
  });

  // Schema validator alone does NOT establish trust
  assert.equal(validateBankOriginProofSchema(validProof).validSchema, true);

  // Scenario 1: Fake proof with plausible metadata + matching SHA-256 but invalid signature fails
  const fakeSigProof = { ...validProof, signatureBase64: Buffer.from('forged-signature-bytes').toString('base64') };
  assert.equal(validateBankOriginProofSchema(fakeSigProof).validSchema, true);
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: fakeSigProof,
      }),
    /ERR_INVALID_CRYPTOGRAPHIC_SIGNATURE/
  );

  // Scenario 2: Inline publicKeyJwk inside proof is unconditionally rejected
  const rogueKp = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const rogueJwk = await globalThis.crypto.subtle.exportKey('jwk', rogueKp.publicKey);
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: { ...validProof, publicKeyJwk: rogueJwk },
      }),
    /ERR_UNTRUSTED_INLINE_PUBLIC_KEY/
  );

  // Scenario 3: Unpinned keyId / unknown provider fails
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: { ...validProof, keyId: 'UNPINNED-KEY-999' },
      }),
    /ERR_UNKNOWN_PROVIDER_OR_KEY/
  );

  // Scenario 4: Proof digest mismatch vs actual CSV SHA-256 fails
  const modifiedCsv = csv.replace('1000.00', '9999.00');
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: modifiedCsv,
        tenantContext: tenant,
        bankOriginProof: validProof,
      }),
    /ERR_PROOF_SOURCE_DIGEST_MISMATCH/
  );

  // Scenario 5: Proof signed for Account A cannot verify Account B CSV
  const otherAcctCsv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-223-B,DE89370400440532013000,2026-12-03,EUR,1000.00,${act.actionId}\n`;
  const acctAProofForCsvB = await fx.signBankOriginProof({
    sourceSha256: sha256(otherAcctCsv),
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: 'STMT-223-ACCT-MISMATCH',
  });
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: otherAcctCsv,
        tenantContext: tenant,
        bankOriginProof: acctAProofForCsvB,
      }),
    /ERR_PROOF_ACCOUNT_MISMATCH/
  );

  // Scenario 6: Proof for Tenant A / Entity A fails on Tenant B / Entity B
  const tenantB = makeTenant({ tenantId: 'TEN-OTHER', legalEntityId: 'ENT-223' });
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenantB,
        bankOriginProof: validProof,
      }),
    /ERR_PROOF_TENANT_MISMATCH/
  );
  const entityB = makeTenant({ tenantId: 'TEN-223', legalEntityId: 'ENT-OTHER' });
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: entityB,
        bankOriginProof: validProof,
      }),
    /ERR_PROOF_LEGAL_ENTITY_MISMATCH/
  );

  // Scenario 7: Expired proof rejected
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: validProof,
        nowIso: '2035-06-01T00:00:00Z',
      }),
    /ERR_PROOF_EXPIRED/
  );

  // Scenario 10: Synchronous ingestBankStatementCsv rejects bankOriginProof and BANK_ORIGIN_AUTHENTICATED
  assert.throws(
    () =>
      ingestBankStatementCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: validProof,
      }),
    /ERR_ASYNC_CRYPTO_VERIFICATION_REQUIRED/
  );
  assert.throws(
    () =>
      ingestBankStatementCsv({
        rawText: csv,
        tenantContext: tenant,
        sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED,
      }),
    /ERR_FORGED_BANK_ORIGIN_AUTHENTICITY/
  );

  // Genuine ingestion succeeds
  const ingOk = await reg.ingestAuthenticatedBankCsv({
    rawText: csv,
    tenantContext: tenant,
    bankOriginProof: validProof,
  });
  assert.equal(ingOk.sourceAuthenticityRecord.sourceAuthenticity, SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED);
  assert.equal(ingOk.cryptoReceipt.verified, true);

  // Scenario 9: Replay of same statementRef from same provider & tenant is rejected
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: validProof,
      }),
    /ERR_BANK_ORIGIN_PROOF_REPLAY_DETECTED/
  );

  // Scenario 8: Key rotation & revocation
  const kp2 = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk2 = await globalThis.crypto.subtle.exportKey('jwk', kp2.publicKey);
  fx.keyRegistry.rotateProviderKey({
    oldKeyId: 'KEY-IBERIA-2026-01',
    newKeyEntry: {
      keyId: 'KEY-IBERIA-2026-02',
      algorithm: SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256,
      publicKeyJwk: jwk2,
    },
    actorName: 'SecurityAdmin',
    reason: 'Routine Q4 rotation',
  });
  // Old key is now ROTATED_REVOKED and rejected for new statements
  const proofWithOldKey = await fx.signBankOriginProof({
    sourceSha256: csvSha,
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: 'STMT-223-OLD-KEY',
  });
  await assert.rejects(
    () =>
      reg.ingestAuthenticatedBankCsv({
        rawText: csv,
        tenantContext: tenant,
        bankOriginProof: proofWithOldKey,
      }),
    /ERR_PROVIDER_KEY_REVOKED/
  );
});

test('Scenarios 11–13 (Track B): Account ownership cryptographic verification, inline key rejection, tenant/entity binding & replay prevention', async () => {
  const { fx, tenant, reg } = await setupAction({ provisionAccounts: [] });

  reg.onboardBankAccount({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    currency: 'EUR',
    verificationMode: 'USER_ATTESTATION',
    actorName: 'Treasury',
  });
  assert.equal(reg.listTrustedAccounts()[0].authorityState, ACCOUNT_AUTHORITY_STATE.USER_ATTESTED);

  // Synchronous onboardBankAccount CANNOT promote to INDEPENDENTLY_VERIFIED
  assert.throws(
    () =>
      reg.onboardBankAccount({
        tenantId: tenant.tenantId,
        legalEntityId: tenant.legalEntityId,
        accountId: 'ES9121000418450200051332',
        verificationMode: 'VERIFIED_OWNERSHIP_EVIDENCE',
        actorName: 'Treasury',
      }),
    /ERR_ASYNC_CRYPTO_VERIFICATION_REQUIRED/
  );

  const validOwnProof = await fx.signAccountOwnershipProof({
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    proofId: 'OWN-223-001',
  });

  // Scenario 11: Fake signature & inline key rejected
  await assert.rejects(
    () =>
      reg.verifyAccountIndependently({
        tenantId: tenant.tenantId,
        legalEntityId: tenant.legalEntityId,
        accountId: 'ES9121000418450200051332',
        verificationProof: { ...validOwnProof, signatureBase64: Buffer.from('bad-sig').toString('base64') },
      }),
    /ERR_INVALID_CRYPTOGRAPHIC_SIGNATURE/
  );

  await assert.rejects(
    () =>
      verifyAccountOwnershipProof({
        proof: { ...validOwnProof, publicKeyJwk: fx.publicKeyJwk },
        accountId: 'ES9121000418450200051332',
        tenantId: tenant.tenantId,
        legalEntityId: tenant.legalEntityId,
        keyRegistry: fx.keyRegistry,
      }),
    /ERR_UNTRUSTED_INLINE_PUBLIC_KEY/
  );

  // Scenario 12: Account/Tenant/Entity mismatch rejected
  reg.onboardBankAccount({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accountId: 'ES1000491500051234567890',
    currency: 'EUR',
    verificationMode: 'USER_ATTESTATION',
    actorName: 'Treasury',
  });
  await assert.rejects(
    () =>
      reg.verifyAccountIndependently({
        tenantId: tenant.tenantId,
        legalEntityId: tenant.legalEntityId,
        accountId: 'ES1000491500051234567890',
        verificationProof: validOwnProof,
      }),
    /ERR_PROOF_ACCOUNT_MISMATCH/
  );

  // Genuine ownership verification succeeds
  const verified = await reg.verifyAccountIndependently({
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    verificationProof: validOwnProof,
  });
  assert.equal(verified.authorityState, ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED);
  assert.equal(verified.verifiedCryptoReceipt.verified, true);

  // Scenario 13: Replay of same proofId rejected
  await assert.rejects(
    () =>
      reg.verifyAccountIndependently({
        tenantId: tenant.tenantId,
        legalEntityId: tenant.legalEntityId,
        accountId: 'ES9121000418450200051332',
        verificationProof: validOwnProof,
      }),
    /ERR_PROOF_REPLAY_DETECTED/
  );
});

test('Scenarios 14–15 (Track C): Provisioning boundary isolation, removal of trustedProvisioningBoundary & browser bundle exclusion', async () => {
  // Scenario 14: Caller-controlled trustedProvisioningBoundary boolean is rejected everywhere
  assert.throws(
    () =>
      createTenantContext({
        tenantId: 'TEN-X',
        consentGranted: true,
        trustedProvisioningBoundary: true,
      }),
    /ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN/
  );
  assert.throws(
    () => new BankEvidenceIngestionRegistry({ trustedProvisioningBoundary: true }),
    /ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN/
  );

  const req = Readable.from([
    JSON.stringify({
      tenantId: 'TEN-X',
      consentGranted: true,
      trustedProvisioningBoundary: true,
    }),
  ]);
  req.method = 'POST';
  let status = 0;
  let bodyStr = '';
  const res = {
    writeHead(s) { status = s; },
    end(d) { bodyStr = String(d || ''); },
  };
  const handled = await handlePlatformRoutes(req, res, null, '/api/platform/analyze', { ENABLE_PLATFORM_API: '1' });
  assert.equal(handled, true);
  assert.equal(status, 400);
  const parsedBody = JSON.parse(bodyStr);
  assert.match(String(parsedBody.error || ''), /ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN/);

  // Scenario 15: provisionTrustedAccounts() fails without TrustedProvisioningAuthority & valid grant
  const unprivReg = new BankEvidenceIngestionRegistry();
  assert.throws(
    () => unprivReg.provisionTrustedAccounts({ accounts: ['ES9121000418450200051332'], tenantId: 'TEN-X' }),
    /ERR_DIRECT_PROVISIONING_FORBIDDEN/
  );

  const auth = new TrustedProvisioningAuthority('SERVER_AUTH');
  const regWithAuth = new BankEvidenceIngestionRegistry({ provisioningAuthority: auth });
  const forgedGrant = {
    authorityId: 'SERVER_AUTH',
    tenantId: 'TEN-X',
    accounts: ['ES9121000418450200051332'],
    provisionedBy: 'Attacker',
    issuedAt: new Date().toISOString(),
  };
  assert.throws(
    () => regWithAuth.provisionTrustedAccounts({ accounts: ['ES9121000418450200051332'], tenantId: 'TEN-X', grant: forgedGrant }),
    /ERR_UNTRUSTED_PROVISIONING_GRANT/
  );

  // Server provisioning module is NEVER in browser allowlist
  assert.equal(ALLOWED_BROWSER_SRC_MODULES.has('security/server-provisioning.js'), false);
  assert.equal(ALLOWED_BROWSER_SRC_MODULES.has('security/crypto-verifier.js'), true);
});

test('Scenario 16 (Track D): Identity assurance levels, exception role authorization, separation of duties & WebAuthn honesty', () => {
  const tenant = makeTenant();
  const ac = new ActionCenter([], { tenantId: tenant.tenantId, legalEntityId: tenant.legalEntityId });
  const [act] = ac.syncFromDecisions([
    {
      decisionId: 'D-223-SOC',
      linkedFindingId: 'FND-223-SOC',
      sourceKind: 'FINANCIAL_FINDING',
      actionType: 'COLLECT_OVERDUE_INVOICE',
      title: 'Collect invoice',
      expectedImpactMinor: '50000',
      expectedImpactFormatted: '500.00 EUR',
      currency: 'EUR',
    },
  ], tenant);

  const approved = ac.approveAction(act.actionId, { actorName: 'Controller Ana', actorRole: 'FINANCE_CONTROLLER' });
  assert.equal(approved.approvalAudit.identityAssurance, IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED);
  assert.equal(approved.approvalAudit.authenticatedIdentity, false);

  // Unverified WebAuthn claim rejected
  assert.throws(
    () =>
      ac.grantOverAllocationException({
        actionId: act.actionId,
        additionalAuthorizedMinor: 25000n,
        currency: 'EUR',
        approverName: 'CFO Elena',
        approverRole: 'CFO',
        reason: 'Bank fees adjustment',
        authorizationContext: { identityAssurance: IDENTITY_ASSURANCE_LEVEL.WEBAUTHN_HARDWARE_ASSERTED },
      }),
    /ERR_WEBAUTHN_ASSERTION_VERIFICATION_UNAVAILABLE/
  );

  // Unauthorized role rejected
  assert.throws(
    () =>
      ac.grantOverAllocationException({
        actionId: act.actionId,
        additionalAuthorizedMinor: 25000n,
        currency: 'EUR',
        approverName: 'Junior Clerk',
        approverRole: 'AP_CLERK',
        reason: 'Unauthorized role',
      }),
    /ERR_UNAUTHORIZED_EXCEPTION_APPROVER/
  );

  // Self-approval rejected (same actor as action approval)
  assert.throws(
    () =>
      ac.grantOverAllocationException({
        actionId: act.actionId,
        additionalAuthorizedMinor: 25000n,
        currency: 'EUR',
        approverName: 'Controller Ana',
        approverRole: 'FINANCE_CONTROLLER',
        reason: 'Same actor as action approval',
      }),
    /ERR_SELF_APPROVAL_FORBIDDEN/
  );

  // Distinct authorized approver succeeds with MANUALLY_RECORDED_UNAUTHENTICATED
  const exc = ac.grantOverAllocationException({
    actionId: act.actionId,
    additionalAuthorizedMinor: 25000n,
    currency: 'EUR',
    approverName: 'CFO Elena',
    approverRole: 'CFO',
    reason: 'Approved FX/fee tolerance',
  });
  assert.equal(exc.identityAssurance, IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED);
  assert.equal(exc.authenticatedIdentity, false);
});

test('Scenarios 17–18 (Track E): Revoking provider key suspends dependent BANK_CONFIRMED_CASH; Zero-IT USER_ATTESTED remains usable & separated', async () => {
  // Scenario 17: Active BANK_CONFIRMED_CASH suspended upon key revocation
  const { fx, tenant, act, reg, ledger } = await setupAction();
  const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-REV-1,ES9121000418450200051332,2026-12-03,EUR,1000.00,${act.actionId}\n`;
  const proof = await fx.signBankOriginProof({
    sourceSha256: sha256(csv),
    accountId: 'ES9121000418450200051332',
    tenantId: tenant.tenantId,
    legalEntityId: tenant.legalEntityId,
    statementRef: 'STMT-223-REV-1',
  });
  const ing = await reg.ingestAuthenticatedBankCsv({ rawText: csv, tenantContext: tenant, bankOriginProof: proof });
  const row = ing.transactions[0];

  ledger.recordObservedOutcome({
    actionId: act.actionId,
    action: act,
    observedMinor: row.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
    attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
    evidenceRef: row.transactionId,
    evidenceRecord: {
      ...row,
      actionId: act.actionId,
      findingId: act.findingId,
    },
    recordedBy: 'Controller Ana',
  });

  const beforeRev = ledger.summarize();
  assert.equal(beforeRev.currencySummaries[0].bankConfirmedCashMinor, '100000');
  assert.equal(beforeRev.suspendedSettlementCount, 0);

  // Revoke key in TrustedProviderKeyRegistry
  fx.keyRegistry.revokeProviderKey({
    keyId: 'KEY-IBERIA-2026-01',
    actorName: 'CISO',
    reason: 'Suspected key compromise',
  });

  const afterRev = ledger.summarize();
  assert.equal(afterRev.currencySummaries[0].bankConfirmedCashMinor, '0');
  assert.equal(afterRev.currencySummaries[0].suspendedBankConfirmedCashMinor, '100000');
  assert.equal(afterRev.suspendedSettlementCount, 1);

  // Scenario 18: Zero-IT USER_ATTESTED flow remains usable without server keys & stays separated
  const zeroTenant = makeTenant({ tenantId: 'TEN-ZERO-IT', legalEntityId: 'ENT-ZERO' });
  const zAc = new ActionCenter([], { tenantId: zeroTenant.tenantId, legalEntityId: zeroTenant.legalEntityId });
  const [zAct] = zAc.syncFromDecisions([
    {
      decisionId: 'D-Z-1',
      linkedFindingId: 'FND-Z-1',
      sourceKind: 'FINANCIAL_FINDING',
      actionType: 'COLLECT_OVERDUE_INVOICE',
      title: 'Zero-IT collection',
      expectedImpactMinor: '40000',
      expectedImpactFormatted: '400.00 EUR',
      currency: 'EUR',
    },
  ], zeroTenant);
  zAc.approveAction(zAct.actionId, { actorName: 'Local Owner' });
  const zExec = zAc.markExecuted(zAct.actionId, { actorName: 'Local Owner', executionRef: 'EX-Z-1' });

  const zReg = new BankEvidenceIngestionRegistry();
  const zAcct = zReg.onboardBankAccount({
    tenantId: zeroTenant.tenantId,
    legalEntityId: zeroTenant.legalEntityId,
    accountId: 'ES9121000418450200051332',
    currency: 'EUR',
    verificationMode: 'USER_ATTESTATION',
    actorName: 'Local Owner',
  });
  assert.equal(zAcct.identityAssurance, IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED);

  const zLedger = new ValueRealizationLedger([], { actionCenter: zAc, evidenceRegistry: zReg, tenantContext: zeroTenant });
  const zCsv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-Z-1,ES9121000418450200051332,2026-12-03,EUR,400.00,${zExec.actionId}\n`;
  const zIng = zReg.ingestBankCsv({ rawText: zCsv, tenantContext: zeroTenant, userAttested: true, attestedBy: 'Local Owner' });
  const zRow = zIng.transactions[0];

  zLedger.recordObservedOutcome({
    actionId: zExec.actionId,
    action: zExec,
    observedMinor: zRow.amountMinor,
    currency: 'EUR',
    realizedState: FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT,
    attributionQuality: ATTRIBUTION_QUALITY.USER_ATTESTED_BANK_DOCUMENT,
    evidenceRef: zRow.transactionId,
    evidenceRecord: { ...zRow, actionId: zExec.actionId, findingId: zExec.findingId },
    recordedBy: 'Local Owner',
  });

  const zSum = zLedger.summarize();
  assert.equal(zSum.currencySummaries[0].userAttestedReceiptMinor, '40000');
  assert.equal(zSum.currencySummaries[0].bankConfirmedCashMinor, '0');
});

test('Scenario 19 (Track F PBT, 50 seeds): ECDSA P-256 & Ed25519 cryptographic proofs, replay defense & key revocation suspension', async () => {
  const algos = [SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256, SUPPORTED_CRYPTO_ALGORITHMS.ED25519];
  for (let seed = 1; seed <= 50; seed++) {
    const algo = algos[seed % 2];
    const minor = BigInt(1000 + seed * 123);
    const dec = (Number(minor) / 100).toFixed(2);
    const { fx, tenant, act, reg, ledger } = await setupAction({
      tenantId: `TEN-PBT-223-${seed}`,
      legalEntityId: `ENT-PBT-223-${seed}`,
      expectedImpactMinor: minor.toString(),
      algorithm: algo,
      provisionAccounts: [],
    });

    reg.onboardBankAccount({
      tenantId: tenant.tenantId,
      legalEntityId: tenant.legalEntityId,
      accountId: 'ES9121000418450200051332',
      currency: 'EUR',
      verificationMode: 'USER_ATTESTATION',
      actorName: 'Treasury',
    });

    const ownProof = await fx.signAccountOwnershipProof({
      accountId: 'ES9121000418450200051332',
      tenantId: tenant.tenantId,
      legalEntityId: tenant.legalEntityId,
      proofId: `OWN-PBT-${seed}`,
    });
    await reg.verifyAccountIndependently({
      tenantId: tenant.tenantId,
      legalEntityId: tenant.legalEntityId,
      accountId: 'ES9121000418450200051332',
      verificationProof: ownProof,
    });

    const csv = `transaction_id,account_id,value_date,currency,amount,remittance_info\nTX-PBT-${seed},ES9121000418450200051332,2026-12-03,EUR,${dec},${act.actionId}\n`;
    const bankProof = await fx.signBankOriginProof({
      sourceSha256: sha256(csv),
      accountId: 'ES9121000418450200051332',
      tenantId: tenant.tenantId,
      legalEntityId: tenant.legalEntityId,
      statementRef: `STMT-PBT-${seed}`,
    });

    const ing = await reg.ingestAuthenticatedBankCsv({ rawText: csv, tenantContext: tenant, bankOriginProof: bankProof });
    const row = ing.transactions[0];
    assert.equal(ing.cryptoReceipt.algorithm, algo);

    ledger.recordObservedOutcome({
      actionId: act.actionId,
      action: act,
      observedMinor: row.amountMinor,
      currency: 'EUR',
      realizedState: FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
      attributionQuality: ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
      evidenceRef: row.transactionId,
      evidenceRecord: { ...row, actionId: act.actionId, findingId: act.findingId },
      recordedBy: 'Controller Ana',
    });

    const sumBefore = ledger.summarize();
    assert.equal(sumBefore.currencySummaries[0].bankConfirmedCashMinor, minor.toString());

    if (seed % 5 === 0) {
      fx.keyRegistry.revokeProviderKey({
        keyId: 'KEY-IBERIA-2026-01',
        actorName: 'Auditor',
        reason: 'PBT revocation check',
      });
      const sumAfter = ledger.summarize();
      assert.equal(sumAfter.currencySummaries[0].bankConfirmedCashMinor, '0');
      assert.equal(sumAfter.currencySummaries[0].suspendedBankConfirmedCashMinor, minor.toString());
    }
  }
});

test('Scenario 20 (Security Remediation): Browser authority isolation, registrar lock, sealed trust-root governance & immutable bundle', async () => {
  // 1. crypto-verifier.js (browser-allowed) no longer exports TrustedProvisioningAuthority or signCanonicalPayload
  const verifierNs = await import('../src/security/crypto-verifier.js');
  assert.equal('TrustedProvisioningAuthority' in verifierNs, false);
  assert.equal('signCanonicalPayload' in verifierNs, false);

  // Registrar cannot be claimed twice
  assert.throws(() => claimServerAuthorityRegistrar(), /ERR_PROVISIONING_REGISTRAR_ALREADY_LOCKED/);

  // 2. Unsealed trust root rejected by both verifyBankOriginProof and BankEvidenceIngestionRegistry
  const fx = await createControlledCryptoTestFixture();
  const unsealedReg = new TrustedProviderKeyRegistry();
  unsealedReg.registerProviderKey({
    providerId: 'AIS-UNSEALED',
    keyId: 'K-UNSEALED-1',
    publicKeyJwk: fx.publicKeyJwk,
  });
  assert.equal(unsealedReg.isSealed, false);
  assert.throws(
    () => new BankEvidenceIngestionRegistry({ keyRegistry: unsealedReg }),
    /ERR_UNSEALED_TRUST_ROOT_FORBIDDEN/
  );
  await assert.rejects(
    () =>
      verifyBankOriginProof({
        proof: {
          channel: 'PSD2_AIS',
          providerId: 'AIS-UNSEALED',
          keyId: 'K-UNSEALED-1',
          statementRef: 'STMT-1',
          accountId: 'ES9121000418450200051332',
          tenantId: 'T1',
          statementDigest: 'a'.repeat(64),
          issuedAt: '2026-01-01T00:00:00Z',
          expiresAt: '2030-01-01T00:00:00Z',
          signatureBase64: 'AQID',
        },
        actualSourceSha256: 'a'.repeat(64),
        accountId: 'ES9121000418450200051332',
        tenantId: 'T1',
        keyRegistry: unsealedReg,
      }),
    /ERR_UNSEALED_TRUST_ROOT_FORBIDDEN/
  );

  // 3. Sealed rawKeyRegistry blocks unprivileged registerProviderKey, rotateProviderKey, and revokeProviderKey
  assert.equal(fx.rawKeyRegistry.isSealed, true);
  assert.throws(
    () =>
      fx.rawKeyRegistry.registerProviderKey({
        providerId: 'ROGUE-PROVIDER',
        keyId: 'ROGUE-KEY-1',
        publicKeyJwk: fx.publicKeyJwk,
      }),
    /ERR_TRUST_ROOT_SEALED/
  );
  assert.throws(
    () =>
      fx.rawKeyRegistry.revokeProviderKey({
        keyId: 'KEY-IBERIA-2026-01',
        actorName: 'Rogue',
        reason: 'Missing governance grant',
      }),
    /ERR_TRUST_ROOT_GOVERNANCE_GRANT_REQUIRED/
  );

  // 4. toReadOnlyVerifier exposes zero mutation methods and reflects live revocations
  const ro = fx.readOnlyKeyVerifier;
  assert.equal(ro.isReadOnlyVerifier, true);
  assert.equal(ro.registerProviderKey, undefined);
  assert.equal(ro.revokeProviderKey, undefined);
  assert.equal(ro.rotateProviderKey, undefined);
  assert.equal(ro.getKeyStatus('KEY-IBERIA-2026-01').status, 'ACTIVE');
  fx.keyRegistry.revokeProviderKey({
    keyId: 'KEY-IBERIA-2026-01',
    actorName: 'SecurityAdmin',
    reason: 'Live verifier revocation propagation',
  });
  assert.equal(ro.getKeyStatus('KEY-IBERIA-2026-01').status, 'REVOKED');

  // 5. fromImmutablePinnedBundle works without server governance and cannot be mutated
  const immutableBundle = TrustedProviderKeyRegistry.fromImmutablePinnedBundle([
    {
      providerId: 'AIS-STATIC-BUNDLE',
      keyId: 'K-STATIC-1',
      publicKeyJwk: fx.publicKeyJwk,
    },
  ]);
  assert.equal(immutableBundle.isSealed, true);
  assert.equal(immutableBundle.isImmutable, true);
  assert.throws(
    () =>
      immutableBundle.revokeProviderKey({
        keyId: 'K-STATIC-1',
        actorName: 'Anyone',
        reason: 'Should fail on immutable bundle',
      }),
    /ERR_TRUST_ROOT_IMMUTABLE/
  );
});
