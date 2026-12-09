# Draft PR: Cycle 2.2.2 — Evidence Origin Authentication & Trusted Authority Hardening

- **Base Branch / Commit:** `cycle-2-2-1/bank-evidence-semantic-allocation-integrity` (`c48fbe657539eff426e2a6d7bc6391ea1db600c6`)
- **Head Branch:** `cycle-2-2-2/evidence-origin-auth-trusted-authority`
- **Foundation Chain:** `5cf6c96e` (PR #16) → `e17857ea` (Cycle 2.1) → `9ac019a4` (Cycle 2.1.1) → `d3947acc` (Cycle 2.2) → `c48fbe65` (Cycle 2.2.1) → Cycle 2.2.2

## Changed-File Matrix
| File | Track | Summary |
|---|---|---|
| `src/platform/contracts.js` | A, B, E | Version `0.2.4-evidence-origin-trusted-authority`; `ACCOUNT_AUTHORITY_STATE` (`USER_ATTESTED`, `DOCUMENT_REFERENCE_SUPPLIED`, `DOCUMENT_MANUALLY_REVIEWED`, `INDEPENDENTLY_VERIFIED`, `NOT_AUTHORIZED`); `SOURCE_AUTHENTICITY_STATE`; `HUMAN_REVIEWED_RECEIPT` & `USER_ATTESTED_RECEIPT`; `isValidVerificationProof()`, `isValidBankOriginProof()`; hardened `createTenantContext()` & `trustedProvisioningBoundary`. |
| `src/actions/action-center.js` | C, D | Private `#brand` + `ActionCenter.isTrustedInstance()`; `grantOverAllocationException()`, `revokeOverAllocationException()`, `verifyOverAllocationException()`, `listOverAllocationExceptions()` with expiry/revocation/cap/scope enforcement. |
| `src/financial-intelligence/bank-evidence-ingestion.js` | A, B, C | Private `#brand` + `isTrustedInstance()`; removed `ownershipEvidenceRef` auto-promotion; added `reviewAccountOwnershipDocument()`, `verifyAccountIndependently()`, `provisionTrustedAccounts()`, `recordSourceHumanReview()`, `invalidateSourceAuthenticity()`, `getSourceAuthenticity()`; `verifyEvidenceRecord()` enforces `BANK_ORIGIN_AUTHENTICATED` & `INDEPENDENTLY_VERIFIED` for `BANK_CONFIRMED_CASH`. |
| `src/financial-intelligence/value-realization.js` | B, C, D, E | Enforces `isTrustedInstance()` on bindings & forbids rebinding/caller dependency overrides (`ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN`, `ERR_COUNTERFEIT_AUTHORITY_INSTANCE`); enforces `ActionCenter.verifyOverAllocationException()`; separates `bankConfirmedCashMinor`, `humanReviewedReceiptMinor`, and `userAttestedReceiptMinor` in `summarize()`. |
| `src/platform/orchestrator.js` | A, C | Uses `provisionTrustedAccounts()` only when `tenantContext.trustedProvisioningBoundary === true`. |
| `src/platform/synthetic-scenarios.js` | A | Sets demo account `ES9121000418450200051332` to `DOCUMENT_REFERENCE_SUPPLIED` rather than self-asserted verified. |
| `public/local/platform.html` & `public/local/platform.js` | A, B, E | Removed `VERIFIED_OWNERSHIP_EVIDENCE` self-promotion option; added manual account review (`Mark Manually Reviewed`), `Record Human Source Review`, explicit `Source Authenticity` display, and separate summary buckets (`Verified Bank Cash`, `Human-Reviewed Receipts`, `User-Attested Receipts`). |
| `test/platform-cycle2-2-2-origin-authority.test.js` | F | 14 adversarial scenarios + 100-seed reproducible PBT + zero-egress/tenant-isolation check. |
| `test/platform-cycle2-1*.test.js`, `test/platform-cycle2-2*.test.js`, `test/platform-browser-e2e.test.js` | F, G | Updated fixtures to supply `bankOriginProof` / `verificationProof` / `trustedProvisioningBoundary` where testing `BANK_CONFIRMED_CASH` and updated E2E assertions for Cycle 2.2.2 UI. |
| `docs/architecture/CYCLE_2_2_2_ORIGIN_AUTHENTICITY_AND_THREAT_MODEL.md` | F | Epistemic truth-layer model & browser-only threat model disclosures. |

## Verification Results
- **Cycle 2.1–2.2.2 Test Suites (`node --test`):** **37 / 37 PASS** (including all 14 Cycle 2.2.2 adversarial scenarios + 100-seed PBT).
- **1005-Case Campaign (`node tools/campaign.mjs --no-live`):** **1,005 / 1,005 PASS** (10,488 assertions, 0 failures).
- **Full `npm test`:** **486 / 498 PASS**, **12 FAIL** (all 12 are sandbox Chrome loopback blocks `net::ERR_BLOCKED_BY_ADMINISTRATOR` on `http://127.0.0.1:*` in `entitlement-workbench.test.js` [1], `history-idb.test.js` [1], `local-engine.test.js` [1], `loop-ui.test.js` [2], `platform-browser-e2e.test.js` [1], and `vault-ui.test.js` [6]; static scan + CSP enforcement in `platform-browser-e2e.test.js` passed).
- **Browser E2E GitHub Actions Workflow Status:** **Not executed from this environment** (`gh` CLI is unauthenticated/unavailable and direct push access is unavailable in this sandbox). The updated `test/platform-browser-e2e.test.js` and `.github/workflows/ci.yml` (`browser-e2e` job) are included in the branch/bundles for execution upon push to GitHub.

## Remaining Blockers
1. **Unrestricted Browser E2E CI Execution:** Must be triggered on GitHub Actions (`browser-e2e` job in `.github/workflows/ci.yml`) after pushing the bundle.
2. **Browser-Only Trust Boundary:** Local JS `#brand` encapsulation cannot stop a local DevTools user; server-side signed ledger required for multi-user/audit-grade tamper-resistance.
3. **Out-of-Scope Parsers & FX:** CAMT.053/054/MT940 and FX conversion remain out of scope.

## Innovation Proposals (Separate from Implemented Changes)
1. **WebAuthn / Hardware-Key Signed Human Approvals & Source Reviews:**
   - *Business Value:* Binds human approvals, account document reviews, and over-allocation exceptions to hardware-backed FIDO2/WebAuthn assertions even in Zero-IT deployments.
   - *Technical Design:* Sign canonical JSON payloads (`actionId`, `sourceSha256`, `exceptionId`, `timestamp`) with `navigator.credentials.get()` and store the signature + public key credential ID in `approvalAudit` / `reviewRecord`.
   - *Complexity:* Medium.
   - *Risks:* Key loss without backup passkeys; browser origin binding.
   - *Dependencies:* HTTPS or `localhost` secure context.
   - *Recommendation:* Implement in Cycle 2.3 for high-value exception approvals.
2. **PSD2 / Open Banking AIS Read-Only Connector for `BANK_ORIGIN_AUTHENTICATED`:**
   - *Business Value:* Upgrades tenants seamlessly from `HUMAN_REVIEWED_RECEIPT` to `BANK_CONFIRMED_CASH` with cryptographic/provider-signed `bankOriginProof` and `verificationProof`.
   - *Technical Design:* Server-side AIS token broker (GoCardless/Tink/TrueLayer) emitting signed JSON-LD `bankOriginProof` + `verificationProof` digests verifiable offline by `/local/platform`.
   - *Complexity:* High (OAuth, bank aggregation, server deployment).
   - *Risks:* PSD2 90-day re-consent friction and bank API rate limits.
   - *Dependencies:* Authenticated tenant backend (cannot run under `connect-src 'none'`).
   - *Recommendation:* Build as the primary enterprise upgrade path above Zero-IT mode.
3. **Detached Signature Verification for Bank-Signed PDF/CSV Statements:**
   - *Business Value:* Allows Zero-IT users who download bank-signed statements (e.g., e-signed PDFs or PGP/CMS-signed exports) to verify origin locally with zero bank API integration.
   - *Technical Design:* WebCrypto/WASM CMS/X.509 signature verifier checking bank CA chains against a bundled trust store to emit `bankOriginProof`.
   - *Complexity:* Medium-High.
   - *Risks:* Diverse bank signing formats across EU/global banks.
   - *Dependencies:* Curated bank X.509/CA trust list.
   - *Recommendation:* Evaluate alongside CAMT.053/054 XML signature support in Cycle 2.3+.
