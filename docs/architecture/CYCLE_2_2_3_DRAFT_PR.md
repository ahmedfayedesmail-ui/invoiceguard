# Draft PR — Cycle 2.2.3: Cryptographic Proof Verification & Provisioning Boundary Integrity

**Branch:** `cycle-2-2-3/crypto-proof-verification-provisioning-boundary`  
**Base:** `669966f03e1c4cfc1de0b8b8563171663b5c939a` (`cycle-2-2-2/evidence-origin-auth-trusted-authority`)  
**PR #16 Ancestor:** `5cf6c96ed8980219b8e41fedd68e85777c6624d9`  
**Status:** Isolated from `main`; no merge or production deployment performed.

## Summary of Implemented Changes

1. **Isomorphic WebCrypto Verification (`src/security/crypto-verifier.js`):**
   - Added `TrustedProviderKeyRegistry`, `TrustedProvisioningAuthority`, schema validators, `verifyBankOriginProof()`, `verifyAccountOwnershipProof()`, and `signCanonicalPayload()` supporting `ECDSA P-256 SHA-256` and `Ed25519` with zero `node:*` imports.
   - Enforced pinned key lookup by `(provider, keyId)`, inline public key rejection, canonical payload binding, key rotation, expiry, and revocation.
2. **Server-Only Provisioning Boundary (`src/security/server-provisioning.js`, `src/platform/contracts.js`, `src/platform/server-routes.js`):**
   - Removed `trustedProvisioningBoundary` boolean across `contracts.js`, `bank-evidence-ingestion.js`, and `POST /api/platform/analyze` (`ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN`).
   - Protected `provisionTrustedAccounts()` with `TrustedProvisioningAuthority` grants and excluded `security/server-provisioning.js` from `ALLOWED_BROWSER_SRC_MODULES` (while including `security/crypto-verifier.js`).
3. **Ingestion & Value Realization Trust-State Consistency (`src/financial-intelligence/bank-evidence-ingestion.js`, `src/financial-intelligence/value-realization.js`):**
   - Added `async verifyAccountIndependently()`, `async ingestAuthenticatedBankCsv()`, replay protection (`#usedOwnershipProofIds`, `#usedBankOriginProofKeys`), and active key/source checks (`isSourceCryptographicallyActive()`, `isAccountCryptographicallyActive()`).
   - Suspended revoked/invalidated `BANK_CONFIRMED_CASH` settlements in `ValueRealizationLedger.summarize()` (`suspendedBankConfirmedCashMinor`, `suspendedSettlementCount`).
4. **ActionCenter Identity Assurance & UI Disclosure (`src/actions/action-center.js`, `public/local/platform.html`, `public/local/platform.js`):**
   - Tagged Zero-IT local actions with `IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED` (`authenticatedIdentity: false`), enforced `ALLOWED_EXCEPTION_ROLES` and separation of duties (`ERR_SELF_APPROVAL_FORBIDDEN`), and blocked unverified WebAuthn claims (`ERR_WEBAUTHN_ASSERTION_VERIFICATION_UNAVAILABLE`).
   - Surfaced suspended bank settlements and `MANUALLY_RECORDED_UNAUTHENTICATED` disclosures in the Zero-IT UI without external egress.

## Verification Summary

- **Cycles 2.1–2.2.3 Security & Integrity Suites:** `43 / 43` passed (`0` failed), including 19 adversarial scenarios, ECDSA P-256 + Ed25519 proofs, and 50-seed property-based tests.
- **Campaign Harness (`tools/campaign.mjs --no-live`):** `1,005` cases / `10,488` assertions passed (`0` failures).
- **Full `npm test`:** `473 / 485` passed (`0` non-browser failures). **12 headless Chrome E2E tests** failed with `net::ERR_BLOCKED_BY_ADMINISTRATOR` on `http://127.0.0.1:*` due to sandbox policy blocking loopback browser navigation. These 12 browser E2E tests **require an unrestricted GitHub Actions `browser-e2e` CI run** before merge.
- **Static Zero-Egress & Allowlist Check:** Verified `src/security/crypto-verifier.js` has zero `node:*` imports and zero `fetch`/`XHR`, `ALLOWED_BROWSER_SRC_MODULES` includes `security/crypto-verifier.js` and excludes `security/server-provisioning.js`, and `public/local/platform.js` contains no external URLs.

---

## Separate Innovation Proposals (Not Implemented in Cycle 2.2.3)

| Proposal | Business Value | Complexity | Risks | Dependencies | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Hardware-Backed WebAuthn / FIDO2 Assertion Verification** | Upgrades local CFO/controller approvals from `MANUALLY_RECORDED_UNAUTHENTICATED` to phishing-resistant, non-repudiable `WEBAUTHN_VERIFIED` audit trails for high-value exceptions. | Medium | Browser RP ID binding in offline/local deployments; recovery flows if a security key is lost. | Server-side WebAuthn challenge store + attestation/assertion verifier (`@simplewebauthn/server` or native WebCrypto COSE parser). | **Proceed in Cycle 2.3** for enterprise-tier deployments; keep `MANUALLY_RECORDED_UNAUTHENTICATED` for Zero-IT mode. |
| **2. Automated Bank Key-Transparency & JWKS Pinning Sync** | Eliminates manual provider key rotation by fetching signed provider JWKS bundles with transparency log inclusion proofs. | High | Introduces controlled network egress if run in-browser; key-pinning downgrade risk if log quorum is weak. | Server-side ingestion worker, signed root manifest, and offline-capable key bundle export for Zero-IT users. | **Defer to Cycle 2.4**; maintain explicit offline `TrustedProviderKeyRegistry` bundles for Zero-IT parity. |
| **3. Merkle-Chained Evidence Export Dossier** | Allows external auditors to verify an exported ZIP/JSON realization dossier offline against a single root hash without database access. | Low | Canonical JSON serialization drift across versions if schema versions are not pinned. | Existing `crypto-verifier.js` canonical serializer + `EvidenceEnvelope` hashes. | **Proceed in Cycle 2.3** as a low-risk, high-value auditability upgrade. |
