# Cycle 2.2.1 — Bank Evidence Semantic & Allocation Integrity & Threat Model

## 1. Scope & Foundation Chain
- **Branch:** `cycle-2-2-1/bank-evidence-semantic-allocation-integrity`
- **Commit Chain:**
  1. `5cf6c96ed8980219b8e41fedd68e85777c6624d9` — PR #16 Global Platform Foundation
  2. `e17857ea23d4a23417513a38893d2d7629ea12d2` — Cycle 2.1 Financial Truth & Legal Safety Hardening
  3. `9ac019a417f2bf924aad2a3a1fb5f687961bfbbb` — Cycle 2.1.1 Financial Evidence & Integration Integrity
  4. `d3947accff1297c230a3b056ded6e6fd86026408` — Cycle 2.2 Evidence-Backed Value Realization & Reconciliation
  5. **Cycle 2.2.1** — Bank Evidence Semantic & Allocation Integrity

## 2. Implemented Guarantees (Tracks A–F)

### Track A — Fail-Closed Bank Account Authorization
- **No fail-open defaults:** An absent or empty `authorizedBankAccounts` allowlist never treats accounts as authorized.
- **Distinct authority states (`ACCOUNT_AUTHORITY_STATE`):**
  - `ACCOUNT_AUTHORITY_VERIFIED`: Backed by verified ownership evidence (`VERIFIED_OWNERSHIP_EVIDENCE`). Required for `BANK_CONFIRMED_CASH`.
  - `ACCOUNT_USER_ATTESTED`: Local Zero-IT self-attestation (`USER_ATTESTATION`) with explicit `zeroItLimitation` recorded. Blocked from `BANK_CONFIRMED_CASH` unless verified evidence is supplied.
  - `ACCOUNT_AUTHORITY_UNVERIFIED`: Account seen without verification.
  - `ACCOUNT_NOT_AUTHORIZED`: Account outside tenant/legal-entity scope or rejected.
- **No caller override:** `parseAndRegisterBankCsv()` rejects caller-supplied `authorizedBankAccounts` overrides (`ERR_CALLER_ACCOUNT_ALLOWLIST_OVERRIDE_FORBIDDEN`) and enforces tenant + legal-entity ownership checks.

### Track B — Bank Date Semantics
- Distinct semantic roles (`DATE_SEMANTIC_ROLE`): `BANK_VALUE_DATE`, `BOOKING_POSTING_DATE`, `POSTING_DATE`, `TRANSACTION_DATE`, `PAYMENT_INITIATION_DATE`, `SETTLEMENT_DATE`, `AMBIGUOUS_GENERIC_DATE`.
- Generic `date`, `booking_date`, and `transaction_date` columns are **never** silently promoted to `BANK_VALUE_DATE`.
- Ambiguous dates are quarantined (`dateQuarantined: true`) unless an explicit user mapping confirmation is recorded in `dateProvenance` (`sourceFieldName`, `semanticRole`, `mappingDecision`).
- `ValueRealizationLedger` enforces `requireBankValueDate` before certifying `BANK_CONFIRMED_CASH`.

### Track C — Strict Currency Integrity
- Never falls back to `tenantContext.baseCurrency` when bank currency is missing (`ERR_MISSING_BANK_CURRENCY`).
- Validates currency against account-specific currency (`ERR_ACCOUNT_CURRENCY_MISMATCH`) and preserves exact ISO-4217 minor-unit exponents (`0`, `2`, `3`, `4` decimals) using `BigInt`.
- Cross-currency attribution is blocked without an evidenced FX conversion model.

### Track D — Partial Settlement & Append-Only Aggregation
- `ValueRealizationLedger` stores append-only settlement records (`SET-${actionId}-${seq}`) per action instead of overwriting `REAL-${actionId}`.
- Supports N:1 partial settlements with exact `BigInt` aggregation, independent provenance, and per-settlement revocation (`revokeObservedOutcome({ settlementId })`) preserving `correctionHistory`.
- Enforces documented supported-amount caps (`ERR_REALIZATION_EXCEEDS_SUPPORTED_AMOUNT`) unless an explicit reviewed `overAllocationException` is provided.

### Track E — Allocation Conservation & Matching Safety
- `EXACT_CANDIDATE` requires exact amount equality, compatible currency, unique business reference, non-quarantined date/currency, and zero ambiguity.
- Transactions exceeding outstanding action amount are not auto-attributed in full (`TRANSACTION_EXCEEDS_ACTION_OUTSTANDING_AMOUNT`).
- Grouped deposits (`1:N` split) are quarantined (`QUARANTINED_GROUPED_DEPOSIT`) rather than silently allocated.
- Conservation invariant `sum(allocations) <= tx.amountMinor` is enforced in `BankEvidenceIngestionRegistry`, preserving `unallocatedRemainderMinor` and reporting `unallocatedBankCashByCurrency`.

### Track F — Encapsulation & Browser-Only Threat Model Limitations
- `ActionCenter`, `BankEvidenceIngestionRegistry`, and `ValueRealizationLedger` encapsulate internal `Map`s and arrays behind ES private `#` fields and return frozen snapshots (`Object.freeze`) on reads/list/summary calls.
- **Explicit Browser-Only Threat Model Limitation:**
  - In a **local-only, zero-egress browser runtime** (`/local/platform`), ES private `#` fields and `Object.freeze` protect against accidental state mutation, cross-module bugs, and UI-layer bypasses within the running JS VM.
  - They **do not** provide cryptographic or multi-party tamper-resistance against a local user or compromised browser extension with DevTools/memory access, nor do they replace a **server-side append-only ledger with cryptographic signatures, hardware/IdP-backed RBAC, and external bank-feed verification (e.g., PSD2/AIS or signed CAMT.053)**.
  - Any multi-user, external-audit, or legally binding production deployment requires moving the trust boundary to an authenticated server-side ledger.

## 3. Out-of-Scope Boundaries
- Full CAMT.053 / CAMT.054 / MT940 XML/SWIFT parsers and multi-currency FX conversion engines remain out of scope for Cycle 2.2.1.
