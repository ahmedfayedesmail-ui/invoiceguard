// InvoiceGuard Isomorphic Cryptographic Proof Verifier & Pinned Provider Key Registry
// Cycle 2.2.3 — Tracks A, B, E (Pure ES2022+ WebCrypto; zero node:* imports).
//
// Guarantees:
// 1. Separates proof schema validation from actual cryptographic signature verification.
// 2. Verifies signatures strictly against a pinned, explicitly trusted provider public-key registry.
// 3. Rejects inline public keys inside proof objects (never trusts caller-supplied keys).
// 4. Binds signed payloads canonically to actual source SHA-256, provider, channel, account,
//    tenant, legal entity, statementRef, issuedAt, and expiresAt.
// 5. Enforces key rotation, revocation, expiry, and algorithm checks via globalThis.crypto.subtle.

import { canonicalJsonStringify } from '../evidence/provenance.js';
import { normalizeCurrency, TRUSTED_ACCOUNT_VERIFICATION_PROVIDERS, TRUSTED_BANK_ORIGIN_CHANNELS } from '../platform/contracts.js';

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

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

export async function signCanonicalPayload(canonicalPayload, privateKey, algorithm = SUPPORTED_CRYPTO_ALGORITHMS.ECDSA_P256_SHA256) {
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
 */
export class TrustedProviderKeyRegistry {
  #brand = true;
  #keysById = new Map();
  #revokedKeys = new Map();
  #rotatedTo = new Map();

  static isTrustedInstance(obj) {
    return Boolean(obj && typeof obj === 'object' && #brand in obj);
  }

  registerProviderKey({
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

  revokeProviderKey({ keyId, actorName, reason }) {
    const cleanKeyId = String(keyId || '').trim();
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

  rotateProviderKey({ oldKeyId, newKeyEntry, actorName, reason = 'Scheduled key rotation' }) {
    const cleanOld = String(oldKeyId || '').trim();
    const oldEntry = this.#keysById.get(cleanOld);
    if (!oldEntry) throw makeErr('ERR_UNKNOWN_PROVIDER_KEY', `Old key "${cleanOld}" not found.`);
    const registered = this.registerProviderKey({
      providerId: oldEntry.providerId,
      ...newKeyEntry,
    });
    this.#rotatedTo.set(cleanOld, registered.keyId);
    this.revokeProviderKey({
      keyId: cleanOld,
      actorName: actorName || 'KeyRotationAdmin',
      reason: `${reason} (rotated to ${registered.keyId})`,
    });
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
}

/**
 * Cryptographically verifies a bank-origin statement proof against a pinned TrustedProviderKeyRegistry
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
 * Cryptographically verifies an account-ownership proof against a pinned TrustedProviderKeyRegistry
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

/**
 * Non-browser-exportable capability authority for trusted server-side provisioning.
 * Ordinary callers or browser inputs cannot forge this private-brand authority.
 */
export class TrustedProvisioningAuthority {
  #brand = true;
  #authorityId;
  #issuedGrants = new WeakSet();

  constructor(authorityId = 'SERVER_PROVISIONING_AUTHORITY') {
    this.#authorityId = String(authorityId).trim();
  }

  static isTrustedInstance(obj) {
    return Boolean(obj && typeof obj === 'object' && #brand in obj);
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
}
