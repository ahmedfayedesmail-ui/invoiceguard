# Draft PR: Cycle 2.2.1 — Bank Evidence Semantic & Allocation Integrity

- **Target Base Branch:** `cycle-2-2/evidence-backed-value-realization` (`d3947accff1297c230a3b056ded6e6fd86026408`)
- **Head Branch:** `cycle-2-2-1/bank-evidence-semantic-allocation-integrity`
- **Foundation Chain:** `5cf6c96e` (PR #16) → `e17857ea` (Cycle 2.1) → `9ac019a4` (Cycle 2.1.1) → `d3947acc` (Cycle 2.2) → Cycle 2.2.1

## Summary of Implemented Changes
- **Track A (Fail-Closed Bank Account Authorization):** Added `ACCOUNT_AUTHORITY_STATE` (`ACCOUNT_AUTHORITY_VERIFIED`, `ACCOUNT_USER_ATTESTED`, `ACCOUNT_AUTHORITY_UNVERIFIED`, `ACCOUNT_NOT_AUTHORIZED`) in `src/platform/contracts.js` and `onboardBankAccount()` in `src/financial-intelligence/bank-evidence-ingestion.js`. Removed fail-open missing-allowlist behavior, blocked caller allowlist overrides (`ERR_CALLER_ACCOUNT_ALLOWLIST_OVERRIDE_FORBIDDEN`), enforced tenant + legal-entity scoping, and separated `USER_ATTESTATION` (Zero-IT) from `VERIFIED_OWNERSHIP_EVIDENCE` in `#bank-onboarding-card` (`public/local/platform.html`, `public/local/platform.js`).
- **Track B (Bank Date Semantics):** Separated `BANK_VALUE_DATE`, `BOOKING_POSTING_DATE`, `TRANSACTION_DATE`, `PAYMENT_INITIATION_DATE`, and `SETTLEMENT_DATE`; prevented silent mapping of generic `date`/`booking_date`/`transaction_date` to `BANK_VALUE_DATE`; added `dateProvenance` and date quarantine; enforced `requireBankValueDate` for `BANK_CONFIRMED_CASH`.
- **Track C (Strict Currency Integrity):** Removed `baseCurrency` fallback on bank imports (`ERR_MISSING_BANK_CURRENCY`), enforced account currency consistency (`ERR_ACCOUNT_CURRENCY_MISMATCH`), preserved ISO-4217 `0/2/3/4`-decimal precision with `BigInt`, and blocked cross-currency allocation without an evidenced FX model.
- **Track D (Partial Settlement Aggregation):** Refactored `ValueRealizationLedger` (`src/financial-intelligence/value-realization.js`) to append-only `SET-${actionId}-${seq}` settlements with exact `BigInt` aggregation, per-settlement revocation (`correctionHistory` preserved), and supported-amount cap enforcement unless an explicit `overAllocationException` is supplied.
- **Track E (Over-Allocation & Matching Safety):** Tightened `EXACT_CANDIDATE` criteria, quarantined grouped deposits (`QUARANTINED_GROUPED_DEPOSIT`) and amount-exceeding transactions (`TRANSACTION_EXCEEDS_ACTION_OUTSTANDING_AMOUNT`), enforced `sum(allocations) <= tx.amountMinor`, tracked `allocatedMinor`, `unallocatedRemainderMinor`, `isManualOverride`, and `unallocatedBankCashByCurrency`.
- **Track F (Trust Boundary & State Integrity):** Encapsulated `ActionCenter`, `BankEvidenceIngestionRegistry`, and `ValueRealizationLedger` with ES private `#` fields and frozen snapshot returns. Documented browser-only threat model limitations in `docs/architecture/CYCLE_2_2_1_SEMANTIC_INTEGRITY_AND_THREAT_MODEL.md`.
- **Track G (Adversarial & PBT Verification):** Added `test/platform-cycle2-2-1-semantic-integrity.test.js` covering all 16 adversarial scenarios and 100-seed 0/2/3/4-decimal property-based testing.

## Verification Status
- `node --test test/platform-cycle2-2-1-semantic-integrity.test.js`: **7 / 7 PASS**
- `node --test test/platform-cycle2-2-reconciliation.test.js test/platform-cycle2-1-1-integrity.test.js test/platform-cycle2-1-hardening.test.js`: **24 / 24 PASS**
- `node tools/campaign.mjs --no-live`: **1005 / 1005 cases PASS** (10,488 assertions, 0 failures)
- Full `npm test`: **480 / 492 PASS**, **12 FAIL (sandbox Chrome loopback `net::ERR_BLOCKED_BY_ADMINISTRATOR` on `http://127.0.0.1:*`)**: `entitlement-workbench.test.js` (1), `history-idb.test.js` (1), `local-engine.test.js` (1), `loop-ui.test.js` (2), `platform-browser-e2e.test.js` (1), `vault-ui.test.js` (6). Zero product logic failures; unrestricted CI execution is configured in `.github/workflows/ci.yml` (`browser-e2e` job).

## Remaining Limitations
1. **Browser-Only Trust Boundary:** Client-side `#` private fields and frozen snapshots do not prevent tampering by a local user with DevTools access; multi-user/audit-grade deployments require a signed server-side ledger.
2. **CAMT.053 / CAMT.054 / MT940 & FX:** Structured XML/SWIFT bank parsers and evidenced FX conversion tables remain out of scope for Cycle 2.2.1.
3. **1:N Grouped Deposit Splitting:** Grouped deposits are safely quarantined rather than split across multiple actions in this cycle.

## Innovation Proposals (Separate from Implemented Changes)
1. **Signed Local Audit Bundle Export (Hash-Chained JSON-LD + WebCrypto ECDSA):**
   - *Business Value:* Gives Zero-IT finance teams portable, tamper-evident proof packages for external auditors without requiring cloud infrastructure.
   - *Complexity:* Medium (WebCrypto keypair generation + hash-chained settlement export).
   - *Risks:* Local key management if the browser profile is cleared.
   - *Recommendation:* Prioritize for Cycle 2.3 alongside server-side ledger sync.
2. **Guided 1:N Grouped Deposit Splitter with Conservation Lock:**
   - *Business Value:* Unlocks reconciliation for batch remittance/clearinghouse payouts that currently quarantine.
   - *Complexity:* Medium-High (interactive split UI + BigInt conservation invariant across child allocations).
   - *Risks:* Misallocation if remittance advice lines are incomplete.
   - *Recommendation:* Implement after CAMT.054 batch-detail parsing.
3. **CAMT.053 / CAMT.054 Native Zero-Egress Parser:**
   - *Business Value:* Eliminates CSV column-mapping ambiguity (`BANK_VALUE_DATE` and ISO-4217 currency are natively typed in ISO 20022 XML).
   - *Complexity:* Medium (browser DOM/XML parser with strict schema validation).
   - *Risks:* Bank-specific dialect extensions.
   - *Recommendation:* High priority for European enterprise readiness.
