# Cycle 2.2.2 — Evidence Origin Authentication, Trusted Authority & Threat Model

## 1. Foundation Chain
- **Branch:** `cycle-2-2-2/evidence-origin-auth-trusted-authority`
- **Commit Chain:**
  1. `5cf6c96ed8980219b8e41fedd68e85777c6624d9` — PR #16 Global Platform Foundation
  2. `e17857ea23d4a23417513a38893d2d7629ea12d2` — Cycle 2.1 Financial Truth & Legal Safety Hardening
  3. `9ac019a417f2bf924aad2a3a1fb5f687961bfbbb` — Cycle 2.1.1 Financial Evidence & Integration Integrity
  4. `d3947accff1297c230a3b056ded6e6fd86026408` — Cycle 2.2 Evidence-Backed Value Realization & Reconciliation
  5. `c48fbe657539eff426e2a6d7bc6391ea1db600c6` — Cycle 2.2.1 Bank Evidence Semantic & Allocation Integrity
  6. **Cycle 2.2.2** — Evidence Origin Authentication & Trusted Authority Hardening

## 2. Core Epistemic Separation
InvoiceGuard strictly separates five distinct truth layers so they never become interchangeable:
1. **What the user says happened:** `USER_ATTESTED` account ownership, `USER_ATTESTED_BANK_DOCUMENT` / `USER_SUPPLIED_UNAUTHENTICATED` CSV, `USER_ATTESTED_RECEIPT`.
2. **What the imported document contains:** Immutable `sourceSha256` and `canonicalRowHash` (proves file consistency only, never bank-origin authenticity).
3. **What a human reviewed:** `DOCUMENT_MANUALLY_REVIEWED` account ownership, `HUMAN_REVIEWED_BANK_DOCUMENT` source review (`cryptographicallyVerified: false, bankOriginAuthenticated: false`), `HUMAN_REVIEWED_RECEIPT`.
4. **What an independently authenticated source proves:** `INDEPENDENTLY_VERIFIED` account ownership (`verificationProof` or explicit `trustedProvisioningBoundary`) + `BANK_ORIGIN_AUTHENTICATED` source (`bankOriginProof` via `PSD2_AIS` / `EBICS_SIGNED` / `BANK_SIGNED_STATEMENT` / `SWIFT_AUTHENTICATED_FEED`).
5. **What the platform can legitimately report as verified financial value:** `BANK_CONFIRMED_CASH` is **only** permitted when `INDEPENDENTLY_VERIFIED` + `BANK_ORIGIN_AUTHENTICATED` + `BANK_VALUE_DATE` all hold simultaneously; Zero-IT local CSVs are reported under separate `HUMAN_REVIEWED_RECEIPT` and `USER_ATTESTED_RECEIPT` buckets.

## 3. Trust Boundaries & Hardened Controls (Tracks A–E)
- **Account Ownership (`contracts.js`, `bank-evidence-ingestion.js`):** Removed automatic `VERIFIED_OWNERSHIP_EVIDENCE` promotion from `ownershipEvidenceRef` strings (`ERR_INDEPENDENT_VERIFICATION_PROOF_REQUIRED`). Forged structured tenant configs claiming `INDEPENDENTLY_VERIFIED` without `verificationProof` or `trustedProvisioningBoundary` fail closed (`ERR_FORGED_ACCOUNT_AUTHORITY_STATE`).
- **Source Authenticity (`bank-evidence-ingestion.js`):** Every imported CSV carries an explicit `SOURCE_AUTHENTICITY_STATE` independent of `sourceSha256`. `recordSourceHumanReview()` and `invalidateSourceAuthenticity()` record auditable transitions without downgrading `BANK_ORIGIN_AUTHENTICATED`.
- **Unforgeable Authoritative Dependencies (`action-center.js`, `bank-evidence-ingestion.js`, `value-realization.js`):** `ActionCenter` and `BankEvidenceIngestionRegistry` carry ES private `#brand` checks (`static isTrustedInstance()`). `ValueRealizationLedger` rejects duck-typed counterfeits (`ERR_COUNTERFEIT_AUTHORITY_INSTANCE`), locks bound instances once initialized, and forbids caller-supplied `actionCenter`, `evidenceRegistry`, or `authorizedAccounts` overrides on `recordObservedOutcome()`, `recordUnconfirmedOutcome()`, and `revokeObservedOutcome()` (`ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN`).
- **Over-Allocation Exception Governance (`action-center.js`, `value-realization.js`):** Free-form `overAllocationException` objects are rejected (`ERR_UNTRUSTED_OR_FORGED_OVER_ALLOCATION_EXCEPTION`). Exceptions must be granted via `ActionCenter.grantOverAllocationException()`, bound to `actionId`, `findingId`, `tenantId`, `legalEntityId`, `originalSupportedMinor`, `additionalAuthorizedMinor`, `currency`, `approverName`, `approverRole`, and `expiresAt`, and checked against expiry, revocation, and cap.

## 4. Browser-Only Threat Model Limitations
- In the local zero-egress browser runtime (`/local/platform`), ES private `#brand` fields and `Object.freeze` snapshots protect against in-VM module spoofing, accidental mutation, and UI/API bypasses.
- They do **not** protect against a local user or malicious browser extension modifying code/memory via DevTools in a single-user browser session. Multi-user or external-audit deployments require moving `ActionCenter`, `BankEvidenceIngestionRegistry`, and `ValueRealizationLedger` to an authenticated server-side append-only ledger with cryptographic signatures and hardware/IdP-backed RBAC.
