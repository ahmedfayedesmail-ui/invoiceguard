// Server-Only & Controlled-Test Provisioning Fixture
// Cycle 2.2.3 Track C: NEVER exposed in ALLOWED_BROWSER_SRC_MODULES (server-routes.js).
// Browser Zero-IT mode has zero access to TrustedProvisioningAuthority or server provisioning keys.

import {
  buildAccountOwnershipSignedPayload,
  buildBankOriginSignedPayload,
  signCanonicalPayload,
  SUPPORTED_CRYPTO_ALGORITHMS,
  TrustedProvisioningAuthority,
  TrustedProviderKeyRegistry,
} from './crypto-verifier.js';

export function createServerProvisioningAuthority(authorityId = 'IG_SERVER_PROVISIONING_V1') {
  return new TrustedProvisioningAuthority(authorityId);
}

/**
 * Controlled test fixture generating real WebCrypto ECDSA P-256 keypairs,
 * pinned TrustedProviderKeyRegistry, and signed bank-origin / ownership proofs.
 */
export async function createControlledCryptoTestFixture({
  providerId = 'AIS-IBERIA-GATEWAY',
  keyId = 'KEY-IBERIA-2026-01',
  algorithm = SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256,
} = {}) {
  const kp =
    algorithm === SUPPORTED_CRYPTO_ALGORITHMS.ED25519
      ? await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
      : await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);

  const publicKeyJwk = await globalThis.crypto.subtle.exportKey('jwk', kp.publicKey);
  const keyRegistry = new TrustedProviderKeyRegistry();
  keyRegistry.registerProviderKey({
    providerId,
    keyId,
    algorithm,
    publicKeyJwk,
  });

  const provisioningAuthority = new TrustedProvisioningAuthority('TEST_PROVISIONING_AUTHORITY');

  async function signBankOriginProof({
    sourceSha256,
    channel = 'PSD2_AIS',
    accountId,
    tenantId,
    legalEntityId = null,
    statementRef = 'STMT-2026-001',
    issuedAt = '2026-01-01T00:00:00Z',
    expiresAt = '2030-01-01T00:00:00Z',
    overrideProviderId = providerId,
    overrideKeyId = keyId,
  }) {
    const payload = buildBankOriginSignedPayload({
      sourceSha256,
      providerId: overrideProviderId,
      channel,
      accountId,
      tenantId,
      legalEntityId,
      statementRef,
      issuedAt,
      expiresAt,
    });
    const signatureBase64 = await signCanonicalPayload(payload, kp.privateKey, algorithm);
    return {
      channel,
      providerId: overrideProviderId,
      keyId: overrideKeyId,
      statementRef,
      accountId,
      tenantId,
      legalEntityId,
      statementDigest: sourceSha256,
      issuedAt,
      expiresAt,
      signatureBase64,
    };
  }

  async function signAccountOwnershipProof({
    accountId,
    tenantId,
    legalEntityId = null,
    providerType = 'OPEN_BANKING_AIS',
    verifierIdentity = 'Iberia AIS Verifier',
    proofId = `OWN-${Date.now()}`,
    issuedAt = '2026-01-01T00:00:00Z',
    expiresAt = '2030-01-01T00:00:00Z',
    overrideProviderId = providerId,
    overrideKeyId = keyId,
  }) {
    const payload = buildAccountOwnershipSignedPayload({
      accountId,
      tenantId,
      legalEntityId,
      providerType,
      providerId: overrideProviderId,
      verifierIdentity,
      proofId,
      issuedAt,
      expiresAt,
    });
    const signatureBase64 = await signCanonicalPayload(payload, kp.privateKey, algorithm);
    return {
      providerType,
      providerId: overrideProviderId,
      keyId: overrideKeyId,
      proofId,
      verifierIdentity,
      accountId,
      tenantId,
      legalEntityId,
      issuedAt,
      expiresAt,
      signatureBase64,
    };
  }

  return {
    keyPair: kp,
    publicKeyJwk,
    keyRegistry,
    provisioningAuthority,
    signBankOriginProof,
    signAccountOwnershipProof,
  };
}
