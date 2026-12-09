# InvoiceGuard — Strategic Red Team Report

**Document ID:** `MIS-06-STRATEGIC-RED-TEAM`  
**Role:** Adversarial Engineering & Commercial Reviewer  
**Status:** Independent challenge to Phase 1 thesis, legal assumptions, and current repository direction.

---

## 1. The Case AGAINST the Winning Thesis (Steel-Man Critique)

1. **Relationship Paralysis ("Nobody Sues Active B2B Customers for 10.40% Interest"):**  
   Even though *Ley 3/2004 Art. 5* makes late-payment interest automatic, in Spanish commercial practice PYME suppliers frequently waive interest and €40 indemnities against active repeat buyers to protect future revenue. If *Gestorías* discover €1,200 in verified entitlements across a client's active buyers and convert €0 into recovered cash because nobody will mail the demand, churn after month 1 could approach 100%.

2. **Missing Supply/Delivery Receipt Dates in Accounting CSVs (`INSUFFICIENT_DATA` Flood):**  
   *Ley 3/2004 Art. 4* forbids assuming `goods_or_service_receipt_date = invoice_issue_date`. Yet standard Spanish SME exports from *a3innuva*, *Holded*, *Quipu*, or *Sage* often export only `fecha_factura` and `fecha_vencimiento`, omitting signed *albarán* / delivery receipt proof. In real portfolios, 40%–80% of overdue rows could immediately land in `INSUFFICIENT_DATA`, producing minimal verified EUR unless the client attaches delivery dates.

3. **Bank Value Date vs Accounting Posting Date Distortion:**  
   Accounting ledgers track *fecha asiento* (accounting posting date), not bank *fecha valor* (`CJEU C-306/06`, `DEC-02`). Using ERP payment dates without bank statement confirmation risks overstating or understating accrued days or mistaking returned *recibos SEPA* for final settlement.

4. **Blocked Legal Conventions Mean Zero Current External Claim Certification:**  
   Every one of `DEC-01`..`DEC-11` carries explicit material legal or euro sensitivity (*Actual/366* vs *365* = €0.29 difference on a single €10k leap-year invoice; *Art. 1173 CC* principal-first vs interest-first imputation changes partial-payment accruals; *DEC-04* VAT-inclusive vs net shifts principal by 21%; *IRPF* retention creates 15% ambiguity; *STS 756/2026* & *STS 1514/2025* enforce a sharp 3-year expiry hazard for *distinto tráfico* goods). Until Spanish legal counsel signs off `DEC-01..11`, no output may be represented as legally cleared for collection.

5. **Repo Engineering Sprawl ("Building a Celonis Clone Before Having One User"):**  
   Inspection of the existing GitHub repository exposes severe strategic drift across open PRs `#2`–`#14`:
   - PR `#13` (`integration/ocel-sfa-20261207`): `+91,803` lines (OCEL 2.0 + Settlement Fee Auditor)
   - PR `#7` (`feat/sfa-v2-next-1`): `+83,823` lines across 851 files
   - PR `#2` (`fix/blank-flag-unknown`): `+65,766` lines across 224 files
   - PR `#3` (`feat/phase-b-reconciliation-integrity`): `+26,800` lines across 99 files
   - PR `#14` (`platform/m1-financial-truth`): `+3,333` lines across 24 files
   - PRs `#4, #5, #6, #8, #9, #10, #11, #12`: another `~13,300` lines across WITNESS process mining, Celonis reverse-engineering, 76 OSS project reviews, bank statement slices, etc.  
   Total: **>284,000 lines of speculative code and research PRs stacked against `main` with `ZERO_EXTERNAL_CUSTOMERS_TESTED`**. Continuing that trajectory would guarantee fatal organizational complexity and zero product-market fit.

---

## 2. The Case FOR the Winning Thesis (Counter-Evidence & Structural Mitigations)

1. **Why Relationship Friction Is Survivable & Commercializable (3 Non-Aggressive Uses of Verified Entitlements):**  
   - **Negotiation Leverage / Settlement Shield:** When a slow debtor demands a discount, extended terms, or disputes a *factura rectificativa*, a deterministic PDF schedule showing €840 in undisputed statutory interest gives the supplier concrete offsetting leverage without ever going to court.  
   - **Churned / Terminated / Litigated Accounts:** When a supplier stops trading with a chronic slow payer (or escalates via *monitorio*), there is zero future relationship to protect — *Ley 3/2004* recovery + €40 per invoice (`C-585/20`, `STS 5012/2025`) is direct found profit often abandoned only because computing historical BOE split rates manually is painful.  
   - **Gestoría Value Wedge -> Phase 2 Tax Cash (`Art. 80.Cuatro LIVA`):** Once Phase 1 maps the Gestoría's unpaid receivables safely, Phase 2 unlocks VAT recovery directly from the Spanish Tax Agency (AEAT) where debtor confrontation is irrelevant — multiplying the economic value per office while keeping Phase 1 strictly clean.

2. **Honest Quarantine Beats Silent Fabrication:**  
   Routing missing delivery dates to `INSUFFICIENT_DATA` with exact missing-field explanations (`INSUFF_MISSING_DELIVERY_RECEIPT_DATE`) does not break the product — it trains the Gestoría on *which* `albarán` / delivery date column to include in step 2 (`4-minute` target diagnostic), while guaranteeing precision near 100% on `VERIFIED` rows so professional credibility stays intact.

3. **Zero-Egress Isolation Neutralizes GDPR & Multi-Tenant Breach Risk at Day 0:**  
   Because `/local/entitlement` runs 100% inside the accounting clerk's own browser with CSP `connect-src 'none'` and zero persistence (`0` IndexedDB, `0` localStorage, `0` cookies), InvoiceGuard eliminates server-side PII breach liability and procurement/IT security delays during early 10-Gestoría validation.

4. **Strict Cut of PRs `#2`–`#14` Restores Engineering Discipline:**  
   Focusing 100% on the narrow, 2,475-line `src/entitlement/` engine (`~176 KB` browser bundle, `4,693 invoices/sec` engine throughput) and freezing/closing unfocused platform PRs (`#2`–`#14`) cuts maintenance drag by >95% and lets every engineering hour serve validated Gestoría workflows.

---

## 3. Convention Sensitivity & Adversarial Weakness Checklist (§45 Verification)

| Risk Area | Failure Mode | Verified Technical Control | Proof Test |
| :--- | :--- | :--- | :--- |
| Premature date assumption | Equating `invoice_issue_date` to delivery date | Hard Stage 3 failure (`MISSING_DELIVERY_RECEIPT_DATE`) -> `0` verified EUR | `GT-011`, `AT-002` |
| Art. 9.1 low-rate bypass | Silently using `<=30%` or uncleared `<100%` contractual rate | `rate <= 30% statutory` hard-routed to `REVIEW_REQUIRED`; `<100%` requires `CLEARED_BY_COUNSEL` | `AT-004`, `AT-005`, `GT-034`, `GT-055` |
| Leap-year / imputation ambiguity | Hiding variance between `365 Fixed` vs `Actual` or `Art. 1173 CC` | Explicit `convention_sensitivity` deltas aggregated into `convention_dependent_delta_cents` | `GT-024`, `GT-027`, `GT-049` |
| Non-cash / reversal leakage | Counting credit notes/offsets as bank cash or closing bounced SEPA | Separate `non_cash_settlement_cents` & `bank_cash_recovered_cents`; reversal holds principal | `AT-012`..`AT-014`, `PBT 9/14` |
| Duplicate €40 multiplication | Double counting repeated uploads or contract instalments | Deterministic SHA-256 canonical key dedup + `debt_unit_ref` cardinality guard | `AT-016`..`AT-019`, `PBT 3/14` |
| Cross-office contamination | Merging two offices to cross `>= EUR 500` threshold | Map-isolated per `office_id`; strict `cross_office_merge_forbidden: true` | `AT-020`, `PBT 11/14` |
| Future rate extrapolation | Hardcoding `10.40%` beyond `2026-12-31` | Period lookup rejects gaps with `ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD` | `AT-024`, `PBT 13/14` |
| Spreadsheet formula injection | Exporting malicious `=`, `+`, `-`, `@` invoice numbers | Intake detection + export `neutralizeCsvCell` prefix escaping | `AT-025`, `PBT 14/14` |
| Prescription silent expiry | Allowing `>=1095d` claims to export without legal warning | Automatic `limitation_notice` referencing both 3y *STS 756/2026* & 5y *Art. 1964.2 CC* | `AT-027` |

---

## 4. Red Team Recommendation & Hard Stop Rules

1. **Freeze / Decline Merging Unvalidated Platform Sprawl (`PR #2`–`PR #14`):** Do NOT merge PR `#14` or PR `#13` into `main` ahead of customer proof. Keep `main` clean with isolated Phase 1 entitlement modules (`feat/entitlement-registry-phase1`).
2. **Enforce Binary Legal Gate Before Any Real Client Demand:** Do not allow paid external claim usage until Spanish commercial counsel resolves `DEC-01`..`DEC-11`.
3. **Kill or Pivot Early After 10-Gestoría Diagnostic:** If real CSVs fail either the `< 20 min` usability bar, the `>= 4/10` offices finding `>= €500` verified entitlements bar, or show zero interest in paid conversion after seeing real verified discoveries, do NOT expand into multi-country SaaS — pivot immediately or kill.
