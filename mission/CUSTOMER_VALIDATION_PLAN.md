# InvoiceGuard — Customer Validation Plan

**Document ID:** `MIS-09-CUSTOMER-VALIDATION-PLAN`  
**Current Validation Status:** `ZERO_EXTERNAL_CUSTOMERS_TESTED`  
**Mandatory Prerequisite Gate Before External Dossier Usage:** Spanish Commercial Counsel + Owner sign-off on `BLOCKING_DECISIONS_REGISTER.md` (`DEC-01`..`DEC-11`).

---

## 1. Truthful Baseline (No Fabricated Demand)

- External Accounting Firms (*Gestorías*) interviewed: **0**
- Consented real-world CSV datasets uploaded: **0**
- Paid pilots signed: **0**
- Bank-confirmed interest/compensation cash recovered: **€0.00**
- Verified end-to-end 4-minute field timings recorded on real user exports: **0**

---

## 2. Two-Stage Zero-Integration Pilot Protocol (10 Spanish Gestorías)

### Stage A: Legal Sign-Off Gate (Internal / Counsel Only)
Do NOT hand Claim Dossiers for external collection letters before counsel resolves `DEC-01`..`DEC-11` (*Actual/366* vs *365*, *DEC-02* value-date proof, *DEC-04* VAT inclusion, *DEC-06* Art. 9.1 30%/100% floor, *DEC-07* single-debt-unit instalments, *DEC-08* credit notes, *DEC-09* Art. 1173 CC, *DEC-10* IRPF net/gross, *DEC-11* 3y vs 5y prescription). Until then, external tests run under **"Consented Diagnostic Prototype — Non-Binding Preliminary Analysis"** disclosure.

### Stage B: Supervised Local-File Diagnostic (10 Accounting Offices, 3–5 SME Clients Each)
1. **Recruitment Target:** 10 independent Spanish Gestorías / Asesorías Fiscal-Contables managing 15–150 PYME B2B clients using *Wolters Kluwer a3innuva*, *Sage Despachos*, *Holded*, *Quipu*, *Anfix*, or *Contasol*.
2. **Protocol (Inside the Office's Own Laptop Using `/local/entitlement`):**
   - Office exports 12 complete months of unpaid/late B2B client invoices and bank/ledger collection exports locally (zero PII ever leaves the firm's machine).
   - Observer measures all 6 workflow clock segments independently:
     1) `file_preparation_ms`
     2) `file_selection_load_ms`
     3) `data_mapping_ms`
     4) `engine_processing_ms`
     5) `human_review_ms`
     6) `claim_dossier_prep_ms`
   - Office aggregates only anonymized non-PII summary counts/diagnostics if they sign explicit consent to share research metrics (`counts`, `INSUFFICIENT_DATA` causes, whether aggregate `verified_entitlement_cents >= EUR 500`, which exported column held `delivery_date`, and measured timings).

---

## 3. Hypotheses, Acceptance Thresholds & Explicit Kill / Pivot Criteria

| Experiment Metric | Hypothesis Target | Hard Falsification / Kill Threshold | Decision Action if Triggered |
| :--- | :--- | :--- | :--- |
| **Office-Level Economic Value (12m)** | `>= 6 of 10` offices exceed `EUR 500.00` verified annual entitlement across managed clients | `< 4 of 10` offices reach `EUR 500.00` across a full 12-month window | Narrow wedge is too small; pivot Phase 1 into *Art. 80.Cuatro LIVA* bad-debt VAT recovery or halt |
| **Delivery Receipt Data Completeness** | `<= 40%` rows blocked as `INSUFFICIENT_DATA` (`MISSING_DELIVERY_RECEIPT_DATE`) | `> 70%` of overdue invoices permanently lack retrievable supply/receipt date in Gestoría exports | Redesign intake around Phase 2 *Art. 80 LIVA* or wait for `RD 238/2026` structured B2B e-invoicing |
| **End-to-End 4-Minute Experience** | Median `END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT` `<= 4 min (240s)` for familiar exports | Median end-to-end time (export + map + review) exceeds `20 min` per batch | Build dedicated one-click export adapters for top 2 Spanish accounting suites (*a3innuva*, *Sage*) |
| **Actionability & Paid Pilot Conversion** | `>= 3 of 10` offices request a paid pilot (willingness to pay Owner-locked annual fee) | `< 2 of 10` offices commit paid pilot after seeing verified schedules due to debtor-relationship veto | Focus purely on churned/litigated debtors + AEAT *Art. 80 LIVA* bad-debt tax recovery |
| **Counterparty Conversion (90-day Follow-Up)** | Track submitted -> acknowledged -> bank-confirmed cash vs waived separately | `0%` bank cash or credit-note leverage across >=5 submitted dossiers | Reassess revenue model; do not market cash-recovery ROI claims |
