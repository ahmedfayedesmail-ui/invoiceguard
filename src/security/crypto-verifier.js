// InvoiceGuard Isomorphic Cryptographic Proof Verifier & Pinned Provider Key Registry
// Cycle 2.2.3 Hardened — Verifies signatures only; server signing & provisioning authority live solely in server-provisioning.js.
//
// Guarantees:
// 1. Separates proof schema validation from actual cryptographic signature verification.
// 2. Verifies signatures strictly against a SEALED, pinned provider public-key registry (or immutable browser bundle).
// 3. Rejects inline public keys inside proof objects and rejects unsealed/mutable trust roots.
// 4. Binds signed payloads canonically to actual source SHA-256, provider, channel, account,
//    tenant, legal entity, statementRef, issuedAt, and expiresAt.
// 5. Excludes signing primitives and TrustedProvisioningAuthority completely from browser-served code.

import { canonicalJsonStringify } from '../evidence/provenance.js';
import { TRUSTED_ACCOUNT_VERIFICATION_PROVIDERS, TRUSTED_BANK_ORIGIN_CHANNELS } from '../platform/contracts.js';

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const REGISTERED_SERVER_AUTHORITIES = new WeakSet();
const TRUSTED_KEY_VERIFIERS = new WeakSet();
const INTERNAL_IMMUTABLE_CTOR_TOKEN = Symbol('INVOICEGUARD_IMMUTABLE_KEY_BUNDLE');
let serverRegistrarClaimed = false;

export function isBrowserLikeRuntime() {
  if (typeof window !== 'undefined' || typeof document !== 'undefined') return true;
  if (typeof self !== 'undefined' && typeof process === 'undefined') return true;
  return false;
}

export function isTrustedProvisioningAuthority(obj) {
  if (isBrowserLikeRuntime()) return false;
  return Boolean(obj && typeof obj === 'object' && REGISTERED_SERVER_AUTHORITIES.has(obj));
}

/**
 * One-shot Node-only capability claim exclusively invoked by server-provisioning.js.
 * Any second claim or browser runtime invocation fails closed.
 */
export function claimServerAuthorityRegistrar() {
  if (isBrowserLikeRuntime() || typeof process === 'undefined' || !process.versions?.node) {
    throw makeErr(
      'ERR_BROWSER_PROVISIONING_AUTHORITY_FORBIDDEN',
      'Server provisioning authority cannot be claimed in a browser or non-Node runtime.'
    );
  }
  if (serverRegistrarClaimed) {
    throw makeErr(
      'ERR_PROVISIONING_REGISTRAR_ALREADY_LOCKED',
      'Server provisioning registrar has already been claimed.'
    );
  }
  serverRegistrarClaimed = true;
  return Object.freeze({
    registerAuthority(instance) {
      if (instance && typeof instance === 'object') {
        REGISTERED_SERVER_AUTHORITIES.add(instance);
      }
    },
    registerTrustedVerifierHandle(handle) {
      if (handle && typeof handle === 'object') {
        TRUSTED_KEY_VERIFIERS.add(handle);
      }
    },
  });
}

export const SUPPORTED_CRYPTO_ALGORITHMS = Object.freeze({
  ECDSA_P256_SHA256: 'ECDSA_P256_SHA256',
  ED25519: 'Ed25519',
});

export const PROOF_PURPOSE = Object.freeze({
  BANK_ORIGIN: 'INVOICEGUARD_BANK_ORIGIN_ATTESTATION_V1',
  ACCOUNT_OWNERSHIP: 'INVOICEGUARD_ACCOUNT_OWNERSHIP_VERIFICATION_V1',
});

function makeErr(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function normAccount(accountId) {
  return String(accountId ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function base64ToUint8Array(b64) {
  if (typeof b64 !== 'string' || !b64.trim()) {
    throw makeErr('ERR_INVALID_SIGNATURE_ENCODING', 'Signature must be a non-empty base64 string.');
  }
  const clean = b64.trim();
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function uint8ArrayToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function importPublicKey(publicKeyJwk, algorithm) {
  if (!publicKeyJwk || typeof publicKeyJwk !== 'object') {
    throw makeErr('ERR_INVALID_PUBLIC_KEY_JWK', 'publicKeyJwk object is required.');
  }
  const algo = String(algorithm || '').trim();
  if (algo === SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256) {
    return globalThis.crypto.subtle.importKey(
      'jwk',
      publicKeyJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
  }
  if (algo === SUPPORTED_CRYPTO_ALGORITHMS.ED25519) {
    return globalThis.crypto.subtle.importKey('jwk', publicKeyJwk, { name: 'Ed25519' }, false, ['verify']);
  }
  throw makeErr('ERR_UNSUPPORTED_CRYPTO_ALGORITHM', `Unsupported algorithm "${algorithm}".`);
}

async function verifySignatureBytes(canonicalPayload, signatureBase64, cryptoKey, algorithm) {
  const data = new TextEncoder().encode(canonicalPayload);
  const sigBytes = base64ToUint8Array(signatureBase64);
  if (algorithm === SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256) {
    return globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, sigBytes, data);
  }
  if (algorithm === SUPPORTED_CRYPTO_ALGORITHMS.ED25519) {
    return globalThis.crypto.subtle.verify('Ed25519', cryptoKey, sigBytes, data);
  }
  return false;
}

export function buildBankOriginSignedPayload({
  sourceSha256,
  providerId,
  channel,
  accountId,
  tenantId,
  legalEntityId = null,
  statementRef,
  issuedAt,
  expiresAt,
}) {
  return canonicalJsonStringify({
    purpose: PROOF_PURPOSE.BANK_ORIGIN,
    sourceSha256: String(sourceSha256 || '').trim().toLowerCase(),
    providerId: String(providerId || '').trim(),
    channel: String(channel || '').trim().toUpperCase(),
    accountId: normAccount(accountId),
    tenantId: String(tenantId || '').trim(),
    legalEntityId: legalEntityId ? String(legalEntityId).trim() : null,
    statementRef: String(statementRef || '').trim(),
    issuedAt: String(issuedAt || '').trim(),
    expiresAt: String(expiresAt || '').trim(),
  });
}

export function buildAccountOwnershipSignedPayload({
  accountId,
  tenantId,
  legalEntityId = null,
  providerType,
  providerId,
  verifierIdentity,
  proofId,
  issuedAt,
  expiresAt,
}) {
  return canonicalJsonStringify({
    purpose: PROOF_PURPOSE.ACCOUNT_OWNERSHIP,
    accountId: normAccount(accountId),
    tenantId: String(tenantId || '').trim(),
    legalEntityId: legalEntityId ? String(legalEntityId).trim() : null,
    providerType: String(providerType || '').trim().toUpperCase(),
    providerId: String(providerId || '').trim(),
    verifierIdentity: String(verifierIdentity || '').trim(),
    proofId: String(proofId || '').trim(),
    issuedAt: String(issuedAt || '').trim(),
    expiresAt: String(expiresAt || '').trim(),
  });
}

/**
 * Pure schema validator — checks structure ONLY and NEVER establishes trust.
 */
export function validateBankOriginProofSchema(proof) {
  const errors = [];
  if (!proof || typeof proof !== 'object') return { validSchema: false, errors: ['Proof must be an object'] };
  const channel = String(proof.channel || '').trim().toUpperCase();
  if (!TRUSTED_BANK_ORIGIN_CHANNELS.has(channel)) errors.push('Invalid channel');
  if (!proof.providerId || !String(proof.providerId).trim()) errors.push('Missing providerId');
  if (!proof.keyId || !String(proof.keyId).trim()) errors.push('Missing keyId');
  if (!proof.statementRef || !String(proof.statementRef).trim()) errors.push('Missing statementRef');
  if (!proof.accountId || !normAccount(proof.accountId)) errors.push('Missing accountId');
  if (!proof.tenantId || !String(proof.tenantId).trim()) errors.push('Missing tenantId');
  if (!proof.statementDigest || !SHA256_HEX_RE.test(String(proof.statementDigest).trim())) errors.push('Invalid statementDigest');
  if (!proof.issuedAt || !Number.isFinite(Date.parse(String(proof.issuedAt)))) errors.push('Invalid issuedAt');
  if (!proof.expiresAt || !Number.isFinite(Date.parse(String(proof.expiresAt)))) errors.push('Invalid expiresAt');
  if (!proof.signatureBase64 || !String(proof.signatureBase64).trim()) errors.push('Missing signatureBase64');
  return { validSchema: errors.length === 0, errors };
}

/**
 * Pure schema validator — checks structure ONLY and NEVER establishes trust.
 */
export function validateAccountOwnershipProofSchema(proof) {
  const errors = [];
  if (!proof || typeof proof !== 'object') return { validSchema: false, errors: ['Proof must be an object'] };
  const pType = String(proof.providerType || '').trim().toUpperCase();
  if (!TRUSTED_ACCOUNT_VERIFICATION_PROVIDERS.has(pType)) errors.push('Invalid providerType');
  if (!proof.providerId || !String(proof.providerId).trim()) errors.push('Missing providerId');
  if (!proof.keyId || !String(proof.keyId).trim()) errors.push('Missing keyId');
  if (!proof.proofId || !String(proof.proofId).trim()) errors.push('Missing proofId');
  if (!proof.verifierIdentity || !String(proof.verifierIdentity).trim()) errors.push('Missing verifierIdentity');
  if (!proof.accountId || !normAccount(proof.accountId)) errors.push('Missing accountId');
  if (!proof.tenantId || !String(proof.tenantId).trim()) errors.push('Missing tenantId');
  if (!proof.issuedAt || !Number.isFinite(Date.parse(String(proof.issuedAt)))) errors.push('Invalid issuedAt');
  if (!proof.expiresAt || !Number.isFinite(Date.parse(String(proof.expiresAt)))) errors.push('Invalid expiresAt');
  if (!proof.signatureBase64 || !String(proof.signatureBase64).trim()) errors.push('Missing signatureBase64');
  return { validSchema: errors.length === 0, errors };
}

/**
 * Pinned, explicitly trusted provider public-key registry.
 * Public keys are registered out-of-band / via trusted configuration, NEVER from inside proofs.
 * Must be sealed before verification; browser runtimes can only instantiate immutable pinned bundles.
 */
export class TrustedProviderKeyRegistry {
  #brand = true;
  #keysById = new Map();
  #revokedKeys = new Map();
  #rotatedTo = new Map();
  #sealed = false;
  #immutable = false;
  #governanceAuthority = null;

  constructor(options = {}) {
    const internalToken = options?.internalToken ?? null;
    if (isBrowserLikeRuntime() && internalToken !== INTERNAL_IMMUTABLE_CTOR_TOKEN) {
      throw makeErr(
        'ERR_BROWSER_MUTABLE_TRUST_ROOT_FORBIDDEN',
        'Mutable TrustedProviderKeyRegistry cannot be constructed in browser runtime; use fromImmutablePinnedBundle().'
      );
    }
  }

  static isTrustedInstance(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return #brand in obj || TRUSTED_KEY_VERIFIERS.has(obj);
  }

  static fromImmutablePinnedBundle(entries = []) {
    if (!Array.isArray(entries) || entries.length === 0) {
      throw makeErr('ERR_EMPTY_PINNED_KEY_BUNDLE', 'Immutable pinned key bundle requires at least one key entry.');
    }
    const reg = new TrustedProviderKeyRegistry({ internalToken: INTERNAL_IMMUTABLE_CTOR_TOKEN });
    for (const entry of entries) {
      reg.#registerInternal(entry);
    }
    reg.#sealed = true;
    reg.#immutable = true;
    return reg;
  }

  get isSealed() {
    return this.#sealed;
  }

  get isImmutable() {
    return this.#immutable;
  }

  seal({ governanceAuthority = null, immutable = false } = {}) {
    if (isBrowserLikeRuntime()) {
      throw makeErr('ERR_BROWSER_MUTABLE_TRUST_ROOT_FORBIDDEN', 'Trust root sealing belongs on the server boundary.');
    }
    if (governanceAuthority !== null && !isTrustedProvisioningAuthority(governanceAuthority)) {
      throw makeErr(
        'ERR_TRUSTED_PROVISIONING_AUTHORITY_REQUIRED',
        'seal() governanceAuthority must be a server-registered TrustedProvisioningAuthority.'
      );
    }
    if (this.#sealed && this.#governanceAuthority && governanceAuthority && this.#governanceAuthority !== governanceAuthority) {
      throw makeErr('ERR_TRUST_ROOT_ALREADY_SEALED', 'TrustedProviderKeyRegistry is already sealed under another authority.');
    }
    this.#sealed = true;
    if (immutable) this.#immutable = true;
    if (governanceAuthority) this.#governanceAuthority = governanceAuthority;
    return this;
  }

  #registerInternal({
    providerId,
    keyId,
    algorithm = SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256,
    publicKeyJwk,
    allowedPurposes = [PROOF_PURPOSE.BANK_ORIGIN, PROOF_PURPOSE.ACCOUNT_OWNERSHIP],
    validFrom = '2020-01-01T00:00:00Z',
    validUntil = '2035-01-01T00:00:00Z',
  }) {
    if (!providerId || !String(providerId).trim()) throw makeErr('ERR_PROVIDER_ID_REQUIRED', 'providerId is required.');
    if (!keyId || !String(keyId).trim()) throw makeErr('ERR_KEY_ID_REQUIRED', 'keyId is required.');
    if (!Object.values(SUPPORTED_CRYPTO_ALGORITHMS).includes(algorithm)) {
      throw makeErr('ERR_UNSUPPORTED_CRYPTO_ALGORITHM', `Unsupported algorithm "${algorithm}".`);
    }
    if (!publicKeyJwk || typeof publicKeyJwk !== 'object') {
      throw makeErr('ERR_INVALID_PUBLIC_KEY_JWK', 'publicKeyJwk is required.');
    }
    const cleanKeyId = String(keyId).trim();
    if (this.#keysById.has(cleanKeyId)) {
      throw makeErr('ERR_DUPLICATE_KEY_ID', `Key "${cleanKeyId}" is already registered.`);
    }
    const entry = Object.freeze({
      providerId: String(providerId).trim(),
      keyId: cleanKeyId,
      algorithm,
      publicKeyJwk: Object.freeze({ ...publicKeyJwk }),
      allowedPurposes: Object.freeze([...allowedPurposes]),
      validFrom: new Date(validFrom).toISOString(),
      validUntil: new Date(validUntil).toISOString(),
      registeredAt: new Date().toISOString(),
    });
    this.#keysById.set(cleanKeyId, entry);
    return entry;
  }

  registerProviderKey(spec) {
    if (isBrowserLikeRuntime()) {
      throw makeErr('ERR_BROWSER_MUTABLE_TRUST_ROOT_FORBIDDEN', 'registerProviderKey() is forbidden in browser runtimes.');
    }
    if (this.#immutable) {
      throw makeErr('ERR_TRUST_ROOT_IMMUTABLE', 'Cannot register keys on an immutable trust root.');
    }
    if (this.#sealed) {
      throw makeErr('ERR_TRUST_ROOT_SEALED', 'Cannot register arbitrary keys after TrustedProviderKeyRegistry is sealed.');
    }
    return this.#registerInternal(spec);
  }

  #assertLifecycleAuthorized(operation, keyId, governanceGrant) {
    if (isBrowserLikeRuntime()) {
      throw makeErr('ERR_BROWSER_MUTABLE_TRUST_ROOT_FORBIDDEN', `${operation} is forbidden in browser runtimes.`);
    }
    if (this.#immutable) {
      throw makeErr('ERR_TRUST_ROOT_IMMUTABLE', `Cannot ${operation.toLowerCase()} keys on an immutable trust root.`);
    }
    if (this.#sealed) {
      if (!this.#governanceAuthority || !isTrustedProvisioningAuthority(this.#governanceAuthority)) {
        throw makeErr(
          'ERR_TRUST_ROOT_IMMUTABLE_NO_AUTHORITY',
          'Sealed TrustedProviderKeyRegistry has no bound server governance authority and cannot mutate keys.'
        );
      }
      if (!governanceGrant || typeof governanceGrant !== 'object') {
        throw makeErr(
          'ERR_TRUST_ROOT_GOVERNANCE_GRANT_REQUIRED',
          `Sealed registry requires a governanceGrant minted by TrustedProvisioningAuthority to ${operation.toLowerCase()} keys.`
        );
      }
      this.#governanceAuthority.verifyKeyLifecycleGrant(governanceGrant, { operation, keyId });
    }
  }

  revokeProviderKey({ keyId, actorName, reason, governanceGrant = null }) {
    const cleanKeyId = String(keyId || '').trim();
    this.#assertLifecycleAuthorized('REVOKE', cleanKeyId, governanceGrant);
    const entry = this.#keysById.get(cleanKeyId);
    if (!entry) throw makeErr('ERR_UNKNOWN_PROVIDER_KEY', `Key "${cleanKeyId}" is not registered.`);
    if (!actorName || !String(actorName).trim()) throw makeErr('ERR_REVOCATION_ACTOR_REQUIRED', 'actorName is required.');
    if (!reason || !String(reason).trim()) throw makeErr('ERR_REVOCATION_REASON_REQUIRED', 'reason is required.');
    const rev = Object.freeze({
      keyId: cleanKeyId,
      revokedBy: String(actorName).trim(),
      reason: String(reason).trim(),
      revokedAt: new Date().toISOString(),
    });
    this.#revokedKeys.set(cleanKeyId, rev);
    return rev;
  }

  rotateProviderKey({ oldKeyId, newKeyEntry, actorName, reason = 'Scheduled key rotation', governanceGrant = null }) {
    const cleanOld = String(oldKeyId || '').trim();
    this.#assertLifecycleAuthorized('ROTATE', cleanOld, governanceGrant);
    const oldEntry = this.#keysById.get(cleanOld);
    if (!oldEntry) throw makeErr('ERR_UNKNOWN_PROVIDER_KEY', `Old key "${cleanOld}" not found.`);
    const registered = this.#registerInternal({
      providerId: oldEntry.providerId,
      ...newKeyEntry,
    });
    this.#rotatedTo.set(cleanOld, registered.keyId);
    const rev = Object.freeze({
      keyId: cleanOld,
      revokedBy: String(actorName || 'KeyRotationAdmin').trim(),
      reason: `${reason} (rotated to ${registered.keyId})`,
      revokedAt: new Date().toISOString(),
    });
    this.#revokedKeys.set(cleanOld, rev);
    return registered;
  }

  getKeyStatus(keyId, nowIso = new Date().toISOString()) {
    const cleanKeyId = String(keyId || '').trim();
    const entry = this.#keysById.get(cleanKeyId);
    if (!entry) return Object.freeze({ status: 'UNKNOWN', keyId: cleanKeyId });
    if (this.#revokedKeys.has(cleanKeyId)) {
      return Object.freeze({
        status: this.#rotatedTo.has(cleanKeyId) ? 'ROTATED_REVOKED' : 'REVOKED',
        keyId: cleanKeyId,
        revocation: this.#revokedKeys.get(cleanKeyId),
        rotatedTo: this.#rotatedTo.get(cleanKeyId) || null,
      });
    }
    const nowMs = Date.parse(nowIso);
    if (nowMs < Date.parse(entry.validFrom) || nowMs > Date.parse(entry.validUntil)) {
      return Object.freeze({ status: 'EXPIRED', keyId: cleanKeyId, entry });
    }
    return Object.freeze({ status: 'ACTIVE', keyId: cleanKeyId, entry });
  }

  assertKeyActive(keyId, { providerId, purpose, nowIso = new Date().toISOString() }) {
    if (!this.#sealed) {
      throw makeErr(
        'ERR_UNSEALED_TRUST_ROOT_FORBIDDEN',
        'TrustedProviderKeyRegistry must be sealed before keys can verify proofs.'
      );
    }
    const st = this.getKeyStatus(keyId, nowIso);
    if (st.status === 'UNKNOWN') {
      throw makeErr('ERR_UNKNOWN_PROVIDER_OR_KEY', `Key "${keyId}" is not in the pinned TrustedProviderKeyRegistry.`);
    }
    if (st.status === 'REVOKED' || st.status === 'ROTATED_REVOKED') {
      throw makeErr('ERR_PROVIDER_KEY_REVOKED', `Key "${keyId}" has been revoked (${st.revocation?.reason}).`);
    }
    if (st.status === 'EXPIRED') {
      throw makeErr('ERR_PROVIDER_KEY_EXPIRED', `Key "${keyId}" is outside its validity window.`);
    }
    const entry = st.entry;
    if (String(entry.providerId) !== String(providerId || '').trim()) {
      throw makeErr(
        'ERR_KEY_PROVIDER_MISMATCH',
        `Key "${keyId}" belongs to provider "${entry.providerId}", not "${providerId}".`
      );
    }
    if (purpose && !entry.allowedPurposes.includes(purpose)) {
      throw makeErr(
        'ERR_KEY_PURPOSE_MISMATCH',
        `Key "${keyId}" is not authorized for purpose "${purpose}".`
      );
    }
    return entry;
  }

  listKeys() {
    return [...this.#keysById.values()].map((k) =>
      Object.freeze({
        ...k,
        status: this.getKeyStatus(k.keyId).status,
      })
    );
  }

  /**
   * Returns an immutable read-only verifier handle exposing zero key-mutation methods.
   * Requires the registry to be sealed first.
   */
  toReadOnlyVerifier() {
    if (!this.#sealed) {
      throw makeErr(
        'ERR_UNSEALED_TRUST_ROOT_FORBIDDEN',
        'Cannot derive a read-only verifier before TrustedProviderKeyRegistry is sealed.'
      );
    }
    const self = this;
    const verifier = Object.freeze({
      get isSealed() {
        return self.isSealed;
      },
      get isImmutable() {
        return self.isImmutable;
      },
      isReadOnlyVerifier: true,
      getKeyStatus(keyId, nowIso) {
        return self.getKeyStatus(keyId, nowIso);
      },
      assertKeyActive(keyId, opts) {
        return self.assertKeyActive(keyId, opts);
      },
      listKeys() {
        return self.listKeys();
      },
    });
    TRUSTED_KEY_VERIFIERS.add(verifier);
    return verifier;
  }
}

/**
 * Cryptographically verifies a bank-origin statement proof against a sealed, pinned TrustedProviderKeyRegistry
 * and binds it to the actual imported source SHA-256, account, tenant, legal entity, and validity window.
 */
export async function verifyBankOriginProof({
  proof,
  actualSourceSha256,
  accountId,
  tenantId,
  legalEntityId = null,
  keyRegistry,
  nowIso = new Date().toISOString(),
}) {
  if (!TrustedProviderKeyRegistry.isTrustedInstance(keyRegistry)) {
    throw makeErr(
      'ERR_TRUSTED_KEY_REGISTRY_REQUIRED',
      'Cryptographic proof verification requires a pinned TrustedProviderKeyRegistry instance.'
    );
  }
  if (keyRegistry.isSealed !== true) {
    throw makeErr(
      'ERR_UNSEALED_TRUST_ROOT_FORBIDDEN',
      'TrustedProviderKeyRegistry must be sealed before verifying bank-origin proofs.'
    );
  }
  if (!proof || typeof proof !== 'object') {
    throw makeErr('ERR_INVALID_BANK_ORIGIN_PROOF', 'bankOriginProof object is required.');
  }
  if ('publicKeyJwk' in proof || 'publicKey' in proof) {
    throw makeErr(
      'ERR_UNTRUSTED_INLINE_PUBLIC_KEY',
      'Inline public keys inside bankOriginProof are never trusted; use a pinned TrustedProviderKeyRegistry.'
    );
  }
  const schema = validateBankOriginProofSchema(proof);
  if (!schema.validSchema) {
    throw makeErr('ERR_INVALID_BANK_ORIGIN_PROOF_SCHEMA', schema.errors.join('; '));
  }

  const cleanActualSha = String(actualSourceSha256 || '').trim().toLowerCase();
  const cleanProofSha = String(proof.statementDigest || '').trim().toLowerCase();
  if (!SHA256_HEX_RE.test(cleanActualSha) || cleanActualSha !== cleanProofSha) {
    throw makeErr(
      'ERR_PROOF_SOURCE_DIGEST_MISMATCH',
      `Proof statementDigest (${cleanProofSha.slice(0, 12)}...) does not match actual imported source SHA-256 (${cleanActualSha.slice(0, 12)}...).`
    );
  }

  const normExpectedAcct = normAccount(accountId);
  const normProofAcct = normAccount(proof.accountId);
  if (!normExpectedAcct || normExpectedAcct !== normProofAcct) {
    throw makeErr(
      'ERR_PROOF_ACCOUNT_MISMATCH',
      `Proof accountId "${normProofAcct}" does not match statement account "${normExpectedAcct}".`
    );
  }
  if (String(proof.tenantId).trim() !== String(tenantId || '').trim()) {
    throw makeErr(
      'ERR_PROOF_TENANT_MISMATCH',
      `Proof tenantId "${proof.tenantId}" does not match active tenant "${tenantId}".`
    );
  }
  if (legalEntityId && proof.legalEntityId && String(proof.legalEntityId).trim() !== String(legalEntityId).trim()) {
    throw makeErr(
      'ERR_PROOF_LEGAL_ENTITY_MISMATCH',
      `Proof legalEntityId "${proof.legalEntityId}" does not match "${legalEntityId}".`
    );
  }
  if (legalEntityId && !proof.legalEntityId) {
    throw makeErr('ERR_PROOF_LEGAL_ENTITY_MISMATCH', 'Proof must bind to the active legalEntityId.');
  }

  const nowMs = Date.parse(nowIso);
  if (nowMs < Date.parse(proof.issuedAt) || nowMs > Date.parse(proof.expiresAt)) {
    throw makeErr('ERR_PROOF_EXPIRED', `Bank-origin proof expired (valid ${proof.issuedAt}..${proof.expiresAt}, now=${nowIso}).`);
  }

  const keyEntry = keyRegistry.assertKeyActive(proof.keyId, {
    providerId: proof.providerId,
    purpose: PROOF_PURPOSE.BANK_ORIGIN,
    nowIso,
  });

  const canonicalPayload = buildBankOriginSignedPayload({
    sourceSha256: cleanActualSha,
    providerId: proof.providerId,
    channel: proof.channel,
    accountId: normExpectedAcct,
    tenantId,
    legalEntityId: proof.legalEntityId || null,
    statementRef: proof.statementRef,
    issuedAt: proof.issuedAt,
    expiresAt: proof.expiresAt,
  });

  const cryptoKey = await importPublicKey(keyEntry.publicKeyJwk, keyEntry.algorithm);
  const sigOk = await verifySignatureBytes(canonicalPayload, proof.signatureBase64, cryptoKey, keyEntry.algorithm);
  if (!sigOk) {
    throw makeErr(
      'ERR_INVALID_CRYPTOGRAPHIC_SIGNATURE',
      `Bank-origin signature failed cryptographic verification under pinned key "${keyEntry.keyId}".`
    );
  }

  return Object.freeze({
    verified: true,
    purpose: PROOF_PURPOSE.BANK_ORIGIN,
    providerId: keyEntry.providerId,
    keyId: keyEntry.keyId,
    algorithm: keyEntry.algorithm,
    channel: String(proof.channel).trim().toUpperCase(),
    statementRef: String(proof.statementRef).trim(),
    sourceSha256: cleanActualSha,
    accountId: normExpectedAcct,
    tenantId: String(tenantId).trim(),
    legalEntityId: proof.legalEntityId ? String(proof.legalEntityId).trim() : null,
    issuedAt: proof.issuedAt,
    expiresAt: proof.expiresAt,
    verifiedAt: new Date().toISOString(),
  });
}

/**
 * Cryptographically verifies an account-ownership proof against a sealed, pinned TrustedProviderKeyRegistry
 * and binds it to the exact account, tenant, legal entity, proofId, and validity window.
 */
export async function verifyAccountOwnershipProof({
  proof,
  accountId,
  tenantId,
  legalEntityId = null,
  keyRegistry,
  nowIso = new Date().toISOString(),
}) {
  if (!TrustedProviderKeyRegistry.isTrustedInstance(keyRegistry)) {
    throw makeErr(
      'ERR_TRUSTED_KEY_REGISTRY_REQUIRED',
      'Account ownership verification requires a pinned TrustedProviderKeyRegistry instance.'
    );
  }
  if (keyRegistry.isSealed !== true) {
    throw makeErr(
      'ERR_UNSEALED_TRUST_ROOT_FORBIDDEN',
      'TrustedProviderKeyRegistry must be sealed before verifying account ownership proofs.'
    );
  }
  if (!proof || typeof proof !== 'object') {
    throw makeErr('ERR_INVALID_VERIFICATION_PROOF', 'verificationProof object is required.');
  }
  if ('publicKeyJwk' in proof || 'publicKey' in proof) {
    throw makeErr(
      'ERR_UNTRUSTED_INLINE_PUBLIC_KEY',
      'Inline public keys inside verificationProof are never trusted; use a pinned TrustedProviderKeyRegistry.'
    );
  }
  const schema = validateAccountOwnershipProofSchema(proof);
  if (!schema.validSchema) {
    throw makeErr('ERR_INVALID_VERIFICATION_PROOF_SCHEMA', schema.errors.join('; '));
  }

  const normExpectedAcct = normAccount(accountId);
  const normProofAcct = normAccount(proof.accountId);
  if (!normExpectedAcct || normExpectedAcct !== normProofAcct) {
    throw makeErr(
      'ERR_PROOF_ACCOUNT_MISMATCH',
      `Ownership proof accountId "${normProofAcct}" does not match "${normExpectedAcct}".`
    );
  }
  if (String(proof.tenantId).trim() !== String(tenantId || '').trim()) {
    throw makeErr(
      'ERR_PROOF_TENANT_MISMATCH',
      `Ownership proof tenantId "${proof.tenantId}" does not match "${tenantId}".`
    );
  }
  if (legalEntityId && proof.legalEntityId && String(proof.legalEntityId).trim() !== String(legalEntityId).trim()) {
    throw makeErr(
      'ERR_PROOF_LEGAL_ENTITY_MISMATCH',
      `Ownership proof legalEntityId "${proof.legalEntityId}" does not match "${legalEntityId}".`
    );
  }
  if (legalEntityId && !proof.legalEntityId) {
    throw makeErr('ERR_PROOF_LEGAL_ENTITY_MISMATCH', 'Ownership proof must bind to the active legalEntityId.');
  }

  const nowMs = Date.parse(nowIso);
  if (nowMs < Date.parse(proof.issuedAt) || nowMs > Date.parse(proof.expiresAt)) {
    throw makeErr('ERR_PROOF_EXPIRED', `Ownership proof expired (valid ${proof.issuedAt}..${proof.expiresAt}, now=${nowIso}).`);
  }

  const keyEntry = keyRegistry.assertKeyActive(proof.keyId, {
    providerId: proof.providerId,
    purpose: PROOF_PURPOSE.ACCOUNT_OWNERSHIP,
    nowIso,
  });

  const canonicalPayload = buildAccountOwnershipSignedPayload({
    accountId: normExpectedAcct,
    tenantId,
    legalEntityId: proof.legalEntityId || null,
    providerType: proof.providerType,
    providerId: proof.providerId,
    verifierIdentity: proof.verifierIdentity,
    proofId: proof.proofId,
    issuedAt: proof.issuedAt,
    expiresAt: proof.expiresAt,
  });

  const cryptoKey = await importPublicKey(keyEntry.publicKeyJwk, keyEntry.algorithm);
  const sigOk = await verifySignatureBytes(canonicalPayload, proof.signatureBase64, cryptoKey, keyEntry.algorithm);
  if (!sigOk) {
    throw makeErr(
      'ERR_INVALID_CRYPTOGRAPHIC_SIGNATURE',
      `Account ownership signature failed cryptographic verification under pinned key "${keyEntry.keyId}".`
    );
  }

  return Object.freeze({
    verified: true,
    purpose: PROOF_PURPOSE.ACCOUNT_OWNERSHIP,
    proofId: String(proof.proofId).trim(),
    providerType: String(proof.providerType).trim().toUpperCase(),
    providerId: keyEntry.providerId,
    keyId: keyEntry.keyId,
    algorithm: keyEntry.algorithm,
    verifierIdentity: String(proof.verifierIdentity).trim(),
    accountId: normExpectedAcct,
    tenantId: String(tenantId).trim(),
    legalEntityId: proof.legalEntityId ? String(proof.legalEntityId).trim() : null,
    issuedAt: proof.issuedAt,
    expiresAt: proof.expiresAt,
    verifiedAt: new Date().toISOString(),
  });
}
