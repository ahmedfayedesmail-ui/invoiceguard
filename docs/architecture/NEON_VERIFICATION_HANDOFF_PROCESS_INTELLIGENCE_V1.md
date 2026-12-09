# Neon Verification & Adversarial Audit Handoff — Process Intelligence V1 & Cycle 2.2.3 Security Remediation

**Branch:** `platform/process-intelligence-v1-object-centric`  
**Base Commit Reconciled:** `5cf6c96ed8980219b8e41fedd68e85777c6624d9`  
**Merge / Deploy Status:** **DO NOT MERGE TO `main` OR DEPLOY UNTIL NEON VERIFICATION PASSES.** Draft PR opened for inspection only.

---

## 1. Explicit Commit & Provenance Disclosure

1. **Commit 1 (`d0ec09a`) — Cumulative Source Patch Import (Honest History Disclosure)**:  
   Applied `cycle-2-2-3-from-pr16.patch` (SHA-256 `f9dc80388e1db85cfdad30b44ead6d8f0bd8e2d89e26c2daee932cf1fca545d5`) cleanly over `5cf6c96ed8980219b8e41fedd68e85777c6624d9` across 38 files (+12,166 / -506).  
   **Important:** Because this recovery used a cumulative unified diff patch rather than a Git bundle, the original intermediate Neon Git commit objects (`e17857ea..4fbf7b88`) were **not** recreated verbatim; Commit `d0ec09a` is an explicitly labeled cumulative source import.
2. **Commit 2 (`e4662aa`) — Cycle 2.2.3 Security Remediation**:  
   Addressed the two security vulnerabilities documented in `CYCLE_2_2_3_CRYPTO_AND_PROVISIONING_THREAT_MODEL.md` before building Process Intelligence V1:
   - Isolated `TrustedProvisioningAuthority` and `signCanonicalPayload` out of browser-allowlisted [`src/security/crypto-verifier.js`](../../src/security/crypto-verifier.js) strictly into Node-only [`src/security/server-provisioning.js`](../../src/security/server-provisioning.js), enforced a runtime browser refusal guard (`isBrowserLikeRuntime()`), single-shot `claimServerAuthorityRegistrar()`, and kept `server-provisioning.js` excluded from `ALLOWED_BROWSER_SRC_MODULES`.
   - Hardened `TrustedProviderKeyRegistry` with `seal()`, immutable bundle construction (`fromImmutablePinnedBundle()`), governance-grant enforcement (`mintKeyLifecycleGrant` / `verifyKeyLifecycleGrant`), and read-only verifier views (`toReadOnlyVerifier()`) enforced inside [`src/financial-intelligence/bank-evidence-ingestion.js`](../../src/financial-intelligence/bank-evidence-ingestion.js).
   - Appended Scenario 20 to [`test/platform-cycle2-2-3-crypto-provisioning.test.js`](../../test/platform-cycle2-2-3-crypto-provisioning.test.js) covering browser authority isolation, registrar locking, unsealed trust-root refusal, post-seal mutation blocks, read-only verifier enforcement, and immutable bundles.
3. **Commit 3 (`HEAD` after final commit) — Process Intelligence V1**:  
   Modular object-centric Process Intelligence V1 engine under `src/process-intelligence/`, orchestrator/server routing updates, `/local/process` zero-egress workspace UI, and `docs/architecture/` specifications.

---

## 2. Checks Executed vs. Deferred to Neon

### Executed Locally (Passed in This Devbox)
- `node --test test/platform-cycle2-2-3-crypto-provisioning.test.js test/platform-cycle2-2-2-origin-authority.test.js` -> Run cleanly against Commit 2 (`e4662aa`) AND re-run after Commit 3 edits (exact results reported in PR & final handoff).
- `node --check` syntax verification on all new and edited `.js` modules.
- Lightweight 1-shot synthetic smoke test calling `runPlatformAnalysis` (`SYNTHETIC_ENTERPRISE_SCENARIO`), verifying JSON serializability, exercising all 6 perspectives, filters, OCEL 2.0 round-trip, `submitRecommendationToActionCenter`, static zero-egress scan, and `ALLOWED_BROWSER_SRC_MODULES` integrity.

### NOT Executed Here (Explicitly Deferred to Neon Verification Environment)
- **Full repository test suite** (`npm test`) — skipped intentionally to respect fast handoff budget.
- **Headless Chrome / Puppeteer browser E2E suite** against `/local/platform` and `/local/process` (note prior Cycle 2.2.3 environment observed 12 Chrome sandbox loopback policy issues in constrained containers; Neon should verify in a browser-capable runner).
- **Large-scale property-based stress campaigns** (`tools/campaign.mjs`) and **Phase 1 regression suites** (`test/phase1*.test.js`).

---

## 3. Recommended Neon Verification Plan

1. **Full Regression & Protected Subsystem Audit**:
   - Run `npm test` to confirm zero regressions across Phase 1 Spanish Ley 3/2004 engine (`src/entitlement/`), Cycle 2.1, Cycle 2.2.1, Cycle 2.2.2, and Cycle 2.2.3 tests.
   - Independently audit `TrustedProvisioningAuthority`, `claimServerAuthorityRegistrar()`, `TrustedProviderKeyRegistry.seal()`, and `ALLOWED_BROWSER_SRC_MODULES` against `/local/platform/src/security/server-provisioning.js` returning HTTP 404.
2. **Process Intelligence V1 Unit & Property-Based Tests (New Suite Recommended)**:
   - Verify `filterObjectCentricGraph` invariance & non-mutation of source graph.
   - Property-test `computeQuantilesSampleAware` monotonicity ($p_{25} \le \text{med} \le p_{75} \le p_{90} \le p_{95}$) and unknown/negative duration exclusion.
   - Verify multi-currency test fixture keeps EUR, GBP, JPY separated everywhere without conversion.
   - Verify `INSUFFICIENT_DATA` and `POSSIBLE_VIOLATION` handling in `evaluateDeclarativeConformanceV1` across missing delivery, date-only ties, and posting-date fallback inputs.
   - Verify `submitRecommendationToActionCenter` produces `PROPOSED` action items with zero alteration of `ValueRealizationLedger` `bankConfirmedCashMinor`.
3. **Browser E2E & Zero-Egress CSP Tests for `/local/process`**:
   - Serve the app locally and confirm `GET /local/process` returns HTTP 200 with `content-security-policy` containing `connect-src 'none'` and `form-action 'none'`.
   - Assert zero console errors, zero failed network requests, interactive SVG node/edge click drill-down, perspective switching, filter execution, What-If slider recomputation, human-gated Action Center proposal creation, and local CSV/TSV + OCEL 2.0 JSON upload workflows.
4. **Merge Gate**:
   - Only merge to `main` after Neon signs off on Security Remediation (Track S), Full Regression (`npm test`), and `/local/process` browser verification.
