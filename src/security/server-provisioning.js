// Server-Only & Controlled-Test Provisioning & Key-Governance Boundary
// Cycle 2.2.3 Hardened: NEVER exposed in ALLOWED_BROWSER_SRC_MODULES (server-routes.js).
// Browser Zero-IT mode cannot access TrustedProvisioningAuthority, key lifecycle grants, or signing primitives.

import {
  buildAccountOwnershipSignedPayload,
  buildBankOriginSignedPayload,
  claimServerAuthorityRegistrar,
  isBrowserLikeRuntime,
  isTrustedProvisioningAuthority,
  SUPPORTED_CRYPTO_ALGORITHMS,
  TrustedProviderKeyRegistry,
  uint8ArrayToBase64,
} from './crypto-verifier.js';

function makeErr(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

if (isBrowserLikeRuntime() || typeof process === 'undefined' || !process.versions?.node) {
  throw makeErr(
    'ERR_BROWSER_PROVISIONING_AUTHORITY_FORBIDDEN',
    'Server provisioning module cannot execute in browser or non-Node runtime.'
  );
}

const SERVER_REGISTRAR = claimServerAuthorityRegistrar();

export async function signCanonicalPayload(
  canonicalPayload,
  privateKey,
  algorithm = SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256
) {
  const data = new TextEncoder().encode(canonicalPayload);
  const algo = String(algorithm || '').trim();
  let sigBuf;
  if (algo === SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256) {
    sigBuf = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data);
  } else if (algo === SUPPORTED_CRYPTO_ALGORITHMS.ED25519) {
    sigBuf = await globalThis.crypto.subtle.sign('Ed25519', privateKey, data);
  } else {
    throw makeErr('ERR_UNSUPPORTED_CRYPTO_ALGORITHM', `Unsupported signing algorithm "${algorithm}".`);
  }
  return uint8ArrayToBase64(new Uint8Array(sigBuf));
}

/**
 * Non-browser-exportable capability authority for trusted server-side account provisioning
 * and sealed trust-root lifecycle governance (key rotation / revocation).
 */
export class TrustedProvisioningAuthority {
  #authorityId;
  #issuedGrants = new WeakSet();
  #issuedKeyGrants = new WeakSet();

  constructor(authorityId = 'SERVER_PROVISIONING_AUTHORITY') {
    if (isBrowserLikeRuntime()) {
      throw makeErr(
        'ERR_BROWSER_PROVISIONING_AUTHORITY_FORBIDDEN',
        'TrustedProvisioningAuthority cannot be instantiated in browser runtimes.'
      );
    }
    this.#authorityId = String(authorityId).trim();
    SERVER_REGISTRAR.registerAuthority(this);
  }

  static isTrustedInstance(obj) {
    return isTrustedProvisioningAuthority(obj);
  }

  get authorityId() {
    return this.#authorityId;
  }

  mintProvisioningGrant({ tenantId, legalEntityId = null, accounts = [], provisionedBy = 'ServerProvisioning' }) {
    if (!tenantId || !String(tenantId).trim()) {
      throw makeErr('ERR_TENANT_ID_REQUIRED', 'tenantId is required to mint a provisioning grant.');
    }
    const grant = Object.freeze({
      authorityId: this.#authorityId,
      tenantId: String(tenantId).trim(),
      legalEntityId: legalEntityId ? String(legalEntityId).trim() : null,
      accounts: Object.freeze([...(accounts || [])]),
      provisionedBy: String(provisionedBy).trim(),
      issuedAt: new Date().toISOString(),
    });
    this.#issuedGrants.add(grant);
    return grant;
  }

  verifyGrant(grant, { tenantId = null, legalEntityId = null } = {}) {
    if (!grant || typeof grant !== 'object' || !this.#issuedGrants.has(grant)) {
      throw makeErr(
        'ERR_UNTRUSTED_PROVISIONING_GRANT',
        'Provisioning grant was not minted by the bound TrustedProvisioningAuthority.'
      );
    }
    if (tenantId && grant.tenantId !== String(tenantId).trim()) {
      throw makeErr('ERR_PROVISIONING_TENANT_MISMATCH', 'Provisioning grant tenantId mismatch.');
    }
    if (legalEntityId && grant.legalEntityId && grant.legalEntityId !== String(legalEntityId).trim()) {
      throw makeErr('ERR_PROVISIONING_ENTITY_MISMATCH', 'Provisioning grant legalEntityId mismatch.');
    }
    return true;
  }

  mintKeyLifecycleGrant({ operation, keyId, providerId = null, actorName = 'SecurityAdmin' }) {
    const cleanOp = String(operation || '').trim().toUpperCase();
    const cleanKeyId = String(keyId || '').trim();
    if (cleanOp !== 'ROTATE' && cleanOp !== 'REVOKE') {
      throw makeErr('ERR_INVALID_KEY_LIFECYCLE_OP', `Unsupported key lifecycle operation "${operation}".`);
    }
    if (!cleanKeyId) {
      throw makeErr('ERR_KEY_ID_REQUIRED', 'keyId is required for a key lifecycle grant.');
    }
    const grant = Object.freeze({
      authorityId: this.#authorityId,
      operation: cleanOp,
      keyId: cleanKeyId,
      providerId: providerId ? String(providerId).trim() : null,
      actorName: String(actorName || 'SecurityAdmin').trim(),
      issuedAt: new Date().toISOString(),
    });
    this.#issuedKeyGrants.add(grant);
    return grant;
  }

  verifyKeyLifecycleGrant(grant, { operation, keyId }) {
    if (!grant || typeof grant !== 'object' || !this.#issuedKeyGrants.has(grant)) {
      throw makeErr(
        'ERR_TRUST_ROOT_GOVERNANCE_GRANT_REQUIRED',
        'Key lifecycle grant was not minted by the bound TrustedProvisioningAuthority.'
      );
    }
    if (grant.operation !== String(operation || '').trim().toUpperCase()) {
      throw makeErr('ERR_KEY_GRANT_OPERATION_MISMATCH', 'Key lifecycle grant operation mismatch.');
    }
    if (grant.keyId !== String(keyId || '').trim()) {
      throw makeErr('ERR_KEY_GRANT_KEY_ID_MISMATCH', 'Key lifecycle grant keyId mismatch.');
    }
    return true;
  }
}

export function createServerProvisioningAuthority(authorityId = 'IG_SERVER_PROVISIONING_V1') {
  return new TrustedProvisioningAuthority(authorityId);
}

/**
 * Controlled test fixture generating real WebCrypto ECDSA P-256 / Ed25519 keypairs,
 * a sealed pinned TrustedProviderKeyRegistry bound to TrustedProvisioningAuthority,
 * read-only verifier handle, and signed bank-origin / ownership proofs.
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
  const provisioningAuthority = new TrustedProvisioningAuthority('TEST_PROVISIONING_AUTHORITY');

  const rawKeyRegistry = new TrustedProviderKeyRegistry();
  rawKeyRegistry.registerProviderKey({
    providerId,
    keyId,
    algorithm,
    publicKeyJwk,
  });
  rawKeyRegistry.seal({ governanceAuthority: provisioningAuthority });

  const readOnlyKeyVerifier = rawKeyRegistry.toReadOnlyVerifier();

  // Server-governed handle: verification callers & existing fixtures get sealed verification + authorized lifecycle ops,
  // while registerProviderKey remains sealed (ERR_TRUST_ROOT_SEALED).
  const keyRegistry = Object.freeze({
    get isSealed() {
      return rawKeyRegistry.isSealed;
    },
    get isImmutable() {
      return rawKeyRegistry.isImmutable;
    },
    getKeyStatus(kid, nowIso) {
      return rawKeyRegistry.getKeyStatus(kid, nowIso);
    },
    assertKeyActive(kid, opts) {
      return rawKeyRegistry.assertKeyActive(kid, opts);
    },
    listKeys() {
      return rawKeyRegistry.listKeys();
    },
    toReadOnlyVerifier() {
      return readOnlyKeyVerifier;
    },
    registerProviderKey(spec) {
      return rawKeyRegistry.registerProviderKey(spec);
    },
    revokeProviderKey({ keyId: kid, actorName, reason }) {
      const grant = provisioningAuthority.mintKeyLifecycleGrant({
        operation: 'REVOKE',
        keyId: kid,
        actorName,
      });
      return rawKeyRegistry.revokeProviderKey({ keyId: kid, actorName, reason, governanceGrant: grant });
    },
    rotateProviderKey({ oldKeyId, newKeyEntry, actorName, reason }) {
      const grant = provisioningAuthority.mintKeyLifecycleGrant({
        operation: 'ROTATE',
        keyId: oldKeyId,
        actorName,
      });
      return rawKeyRegistry.rotateProviderKey({
        oldKeyId,
        newKeyEntry,
        actorName,
        reason,
        governanceGrant: grant,
      });
    },
  });
  SERVER_REGISTRAR.registerTrustedVerifierHandle(keyRegistry);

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
    rawKeyRegistry,
    readOnlyKeyVerifier,
    keyRegistry,
    provisioningAuthority,
    signBankOriginProof,
    signAccountOwnershipProof,
  };
}
