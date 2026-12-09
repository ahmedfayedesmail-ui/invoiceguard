# Cycle 2.2.3 — Cryptographic Proof Verification & Provisioning Boundary Threat Model

**Platform Version:** `0.2.5-crypto-proof-provisioning-integrity`  
**Base Commit:** `669966f03e1c4cfc1de0b8b8563171663b5c939a` (`cycle-2-2-2/evidence-origin-auth-trusted-authority`)  
**Branch:** `cycle-2-2-3/crypto-proof-verification-provisioning-boundary`

## 1. Governing Security Principle

InvoiceGuard must never classify an account or bank statement as independently verified merely because a caller supplied a structurally plausible proof object, provider metadata, or a SHA-256 digest. Every independent verification claim must be backed by real WebCrypto signature verification (`ECDSA P-256 SHA-256` or `Ed25519`) against a pinned key in `TrustedProviderKeyRegistry`, and server-side provisioning authority must be unforgeable and strictly excluded from browser-delivered bundles.

## 2. Trust Boundaries & Mitigations

### 2.1 Bank-Origin Cryptographic Proof Verification (Track A)
- **Threat:** Forged `bankOriginProof` objects with plausible `provider`, `keyId`, and `signature`, or attacker-supplied inline `publicKeyJwk` / `publicKeyPem` fields.
- **Mitigation (`src/security/crypto-verifier.js`):**
  - Pure isomorphic WebCrypto (`crypto.subtle`) with zero `node:*` imports so verification runs identically in Node and Zero-IT browser contexts.
  - `validateBankOriginProofSchema()` is strictly separated from `verifyBankOriginProof()`. Schema validity never implies cryptographic authenticity.
  - Inline public keys (`publicKey`, `publicKeyJwk`, `publicKeyPem`, `jwk`, `pem`) are unconditionally rejected (`ERR_INLINE_PUBLIC_KEY_FORBIDDEN`).
  - Signature verification resolves the pinned public key from `TrustedProviderKeyRegistry` by `(provider, keyId)` and verifies canonical JSON payload signatures using `ECDSA P-256 SHA-256` or `Ed25519`.
  - Canonical payload binds: `proofId`, `provider`, `channel`, `tenantId`, `legalEntityId`, `accountId`, `statementRef`, `sourceSha256`, `issuedAt`, `expiresAt`.
  - Supports key rotation (multiple active keys per provider), key expiry, proof expiry, and key revocation.
  - Replay defense: `BankEvidenceIngestionRegistry` tracks `#usedBankOriginProofKeys` (`provider:keyId:proofId`) and rejects duplicate proof submissions.

### 2.2 Account Ownership Cryptographic Verification (Track B)
- **Threat:** Synchronous `onboardBankAccount()` promoting accounts to `INDEPENDENTLY_VERIFIED`, or replaying an ownership proof across tenants/accounts.
- **Mitigation:**
  - `onboardBankAccount()` never promotes an account to `INDEPENDENTLY_VERIFIED`; it remains `USER_ATTESTED` unless provisioned via `TrustedProvisioningAuthority` or verified asynchronously.
  - `async verifyAccountIndependently()` delegates to `verifyAccountOwnershipProof()`, verifying the signature against `TrustedProviderKeyRegistry`, binding `(tenantId, legalEntityId, accountId, iban, provider, proofId, issuedAt, expiresAt)`, and recording `proofId` in `#usedOwnershipProofIds` to block replay.

### 2.3 Provisioning Boundary Isolation (Track C)
- **Threat:** Caller-controlled `trustedProvisioningBoundary: true` boolean in `createTenantContext()`, `BankEvidenceIngestionRegistry`, or `POST /api/platform/analyze`, or browser bundles importing server provisioning helpers.
- **Mitigation:**
  - `trustedProvisioningBoundary` is removed and explicitly rejected (`ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN` in `contracts.js`, `400` in `server-routes.js` along with caller-supplied `authorizedBankAccounts`).
  - `createTenantContext()` blocks `INDEPENDENTLY_VERIFIED` accounts directly.
  - `TrustedProvisioningAuthority` (`src/security/crypto-verifier.js`) issues non-serializable `WeakSet`-backed grants verified via `authorizeGrant()`.
  - `src/security/server-provisioning.js` is excluded from `ALLOWED_BROWSER_SRC_MODULES` in `src/platform/server-routes.js`.

### 2.4 Human Governance, Identity Assurance & WebAuthn Honesty (Track D)
- **Threat:** Unauthenticated Zero-IT local actions mislabeled as cryptographically authenticated, self-approval of over-allocation exceptions, or false WebAuthn verification claims.
- **Mitigation (`src/actions/action-center.js`):**
  - Every local approval/exception carries `identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED` and `authenticatedIdentity: false`.
  - Over-allocation exceptions enforce `ALLOWED_EXCEPTION_ROLES` and separation of duties (`ERR_SELF_APPROVAL_FORBIDDEN` when `requestedBy === approvedBy`).
  - WebAuthn assertion fields without a server-verified assertion fail closed with `ERR_WEBAUTHN_ASSERTION_VERIFICATION_UNAVAILABLE`.
  - `public/local/platform.html` and `public/local/platform.js` disclose `MANUALLY_RECORDED_UNAUTHENTICATED` on local actions while preserving zero external egress.

### 2.5 Cryptographic Trust-State Consistency (Track E)
- **Threat:** Revoking a compromised provider key or invalidating a source leaves previously realized `BANK_CONFIRMED_CASH` totals inflated.
- **Mitigation (`src/financial-intelligence/value-realization.js` & `bank-evidence-ingestion.js`):**
  - `ValueRealizationLedger.summarize()` checks `isSourceCryptographicallyActive()` and `isAccountCryptographicallyActive()` via `#checkSettlementTrustState()`.
  - Dependent `BANK_CONFIRMED_CASH` settlements are immediately suspended into `suspendedBankConfirmedCashMinor` and `suspendedSettlementCount`, and new realizations against revoked keys fail with `ERR_PROVIDER_KEY_REVOKED`.
  - `USER_ATTESTED` workflows remain usable and strictly separated in Zero-IT mode.
