# InvoiceGuard — Product Breakthrough Blueprint

**Document ID:** `MIS-07-PRODUCT-BREAKTHROUGH-BLUEPRINT`  
**Product Identity:** **ENTITLEMENT REGISTRY**  
**Phase 1 Wedge:** Spanish Commercial Late-Payment Interest & €40 Fixed Recovery-Cost Compensation (*Ley 3/2004*)  
**Next Roadmap Capability (Outside Phase 1):** Bad-Debt VAT Recovery (*Ley 37/1992 Art. 80.Cuatro LIVA*)

---

## 1. Core Operating Principle

> **The software discovers. The accounting professional judges. The client receives a defensible financial result.**

InvoiceGuard is NOT an accounting ERP, NOT a dunning email robot, and NOT an autonomous legal decision-maker. It turns raw local invoice and collection exports from a **Spanish Accounting Firm / Gestoría** into mathematically exact, statutory-linked entitlement schedules while preserving zero customer integration friction and explicit professional review gates.

---

## 2. Target Customer & Portfolio Accounting Unit

- **Paying Customer (Evaluation Unit for €500 Annual Threshold):** **Accounting Firm / Gestoría** managing multiple Spanish B2B PYME portfolios (`office_id`), aggregating independently verified results across its managed `end_client_id` portfolios.
- **Worked Portfolio Example:** An accounting firm overseeing 5 end-client companies at €120 verified entitlement each achieves **€600.00 >= €500.00** at the office level (`evaluateDatasetEntitlements` + `aggregateOfficePortfolio`).
- **Strict Tenant Isolation & No Premature Extrapolation:**
  - `cross_office_merge_forbidden: true` — records from distinct `office_id` accounts never combine.
  - Per-client subtotals reconcile to exact cents (`reconciliation_ok === true`).
  - Partial `<12m` observation windows (`complete_12m: false`) set `threshold_500_eur_evaluated = false`, `observed_annual_verified_cents = null`, and label any annualized extrapolation explicitly `ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL`.

---

## 3. Zero-Friction "Four-Minute Target" Workflow (`/local/entitlement`)

> Positioning statement: **"No mandatory registration, no integrations, and no prior technical configuration. The customer uploads local files with explicit consent."**

The 4-minute threshold (`240,000 ms`) is treated strictly as an **unverified experimental performance target (`UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE`)**, NEVER as an established marketing promise until measured repeatedly across real Gestoría files.

1. **Consent & Context:** Clerk opens `/local/entitlement` (served under `connect-src 'none'`), grants explicit local-processing consent (`consent-check`), confirms office ID, decimal profile (`STRICT_ISO_DOT` or `SPANISH_COMMA`), and cutoff date.
2. **Local CSV/TSV Selection:** Drops invoice CSV, collections/payments CSV, and optional credit-note/offset CSV. Input SHA-256 is computed locally (`src/loop/sha256.js`) and dangerous formula strings (`=`, `+`, `-`, `@`) are flagged and escaped on export.
3. **12-Stage Deterministic Audit:** Executes completely in-tab (`public/local/entitlement-engine.js`, `177.7 KB` standalone bundle) with zero outbound HTTP calls.
4. **Honest Evidence Triage:** Separates items cleanly into `VERIFIED` (passes all Art. 3/4/6/7/8 checks), `POTENTIAL / REVIEW_REQUIRED` (unconfirmed performance, >60d or Art. 9.1 sub-statutory clause, shared `debt_unit_ref` instalments, IRPF, or reversal), `INSUFFICIENT_DATA` (missing receipt date or unallocated payment), `OUT_OF_SCOPE` (consumer, concurso, cambiario, public sector, foreign law, non-EUR), and `NO_ENTITLEMENT_TIMELY_PAYMENT`.
5. **Mandatory Human Review & Local Dossier Generation:** The clerk ticks `#human-review-check`, unlocking local generation (`src/entitlement/dossier.js`) of a single `claim-dossier-<office>.zip` containing `manifest.json` (with 64-hex SHA-256), `schedule.csv`, and `claim_dossier.pdf`.

---

## 4. Mandatory 6-Stage Timing Measurement vs Software Execution Time

Phase 1 prohibits equating fast software CPU speed (`~310 ms` for 240 invoices in synthetic benchmark) with real customer time-to-value. `aggregateOfficePortfolio` records and displays separately:
1. `file_preparation_ms` (exporting CSVs from *a3innuva*, *Holded*, *Sage*, etc.)
2. `file_selection_load_ms`
3. `data_mapping_ms`
4. `engine_processing_ms`
5. `human_review_ms` (time elapsed reviewing flagged items & clicking human confirmation)
6. `claim_dossier_prep_ms`
- **Combined operational metric:** `END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS`.

---

## 5. Ten Strictly Separated Financial Measures

Never merged into a single misleading "Recovered Value" number:
1. `verified_interest_cents` + `verified_fixed_compensation_cents` = `verified_entitlement_cents`
2. `potential_entitlement_cents` (always segregated; zero inclusion in verified metrics)
3. `convention_dependent_delta_cents` (sensitivity variance from `DEC-03` 365 Fixed & `DEC-09` Art. 1173 CC)
4. `submitted_claim_cents` (Phase 1 never auto-advances without human claim submission)
5. `acknowledged_debt_cents`
6. `bank_confirmed_recovered_cash_cents` (EUR 0.00 until actual bank receipt proves interest/indemnity settlement)
7. `non_cash_settlement_cents` (credit notes & statutory offsets tracked separately)
8. `waived_for_relationship_cents` (commercially forgiven by creditor)
9. `disputed_rejected_cents`
10. `measured_time_savings` (6-stage operational clock metrics)
