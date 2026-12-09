# InvoiceGuard — Pricing and Unit Economics

**Document ID:** `MIS-10-PRICING-AND-UNIT-ECONOMICS`  
**Commercial Status:** `HYPOTHESIS_UNVALIDATED` | `ZERO_EXTERNAL_CUSTOMERS_TESTED`  
**Owner Subscription Anchor:** `proposed_annual_subscription_cents = null` (`BLOCKED_PENDING_OWNER_PRICING_LOCK` in `rules/entitlement/ES-LEY-3-2004.json`)

---

## 1. Exact Relationship Between the €500 Annual Threshold & Subscription Economics

Per Owner Lock (`Part I.2`):
- **Economic Threshold:** **€500.00 / year** (`50000` cents), evaluated strictly at the **Accounting Office / Gestoría** aggregate level over a **complete 12-month observation period** across that office's managed client portfolios.
- **Role of Threshold:** It is an owner-defined minimum value validation floor (e.g., 5 end-clients × €120 = €600 >= €500). It does **NOT** equal recovered cash, net customer profit, or proven willingness to pay.
- **Proposed Annual Subscription (`S_annual`):** Left explicitly as `null` in code (`office-aggregator.js` outputs `coverage_ratio_string: null` unless supplied by Owner configuration). Do not invent a price lock without Owner authorization.
- **Economic Logic:** For an accounting firm to view software as economically self-funding on Phase 1 discovery alone, annual verified value uncovered (`V_office`) minus recovery friction/fees must comfortably exceed `S_annual`. The €500 threshold establishes the lower bound on annual office discovery needed before testing typical B2B accounting SaaS price bands (say **€150–€360/year hypothesis**, subject to Owner selection and live elasticity testing).

---

## 2. Candidate Pricing Hypotheses (Unvalidated Models to Test After Gate)

| Hypothesis ID | Model Description | Indicative Range (`UNVALIDATED`) | Pros for Gestorías | Risks / Failure Modes |
| :--- | :--- | :--- | :--- | :--- |
| **P-H1 (Recommended First Test)** | Flat annual Office Diagnostic License (unlimited client portfolios, local zero-egress execution) | EUR 180 – EUR 300 / office / year (`proposed_annual_subscription_cents` TBD by Owner) | Predictable budget; fits `2x–3x` minimum coverage if office hits >=€500 verified discovery; aligns with zero-egress local software | Offices finding €500 may still waive B2B claims and balk even at €180 unless dossier saves >=4 hrs labor |
| **P-H2** | Tiered per-managed-client bundle (e.g. up to 25 clients vs 100 clients) | EUR 150 / base + tiering | Captures larger *asesorías* generating multi-thousand euro discoveries | Discourages dropping messy low-margin SME portfolios onto day-one triage (`Friction Risk`) |
| **P-H3 (Rejected for Phase 1)** | Contingency % cut of recovered B2B cash | N/A (`REJECTED_PHASE_1`) | Sounds risk-free | Violates zero-egress architecture (requires tracking private third-party bank settlements & collection policing) |

---

## 3. Unit Economics & Cost Structure (Browser-Executed Architecture)

Because `public/local/entitlement-engine.js` runs completely inside the user's browser tab:
- **Marginal Compute & Storage Cost per Diagnostic Run:** Effectively **€0.00** server CPU / **€0.00** database storage (only static CDN asset delivery of `~176 KB` JS + HTML).
- **Primary Real Cost Drivers (Not Server Infrastructure):**
  1. **Legal Maintenance & Rule Pack Verification:** Spanish counsel review of semi-annual *BOE* updates (June/December), Supreme Court doctrine changes (*STS 756/2026*), and Phase 2 *Art. 80 LIVA* expansion.
  2. **Customer Acquisition & Onboarding Support (CAC):** Helping a *Gestoría* export its first clean CSV from *a3innuva* / *Sage* / *Holded*.
  3. **Support Burden on Data-Mapping Exceptions:** Resolving ambiguous column names or missing receipt dates.

---

## 4. Sensitivity Matrix (`HYPOTHESIS_UNVALIDATED` — Illustrative Math Only)

Assuming hypothetical Owner-selected annual office subscription scenarios vs the fixed **€500/yr** economic threshold (assuming 100% local static execution COGS < €15/office/year for static delivery + proportionate telemetry-free updates):

| Metric | Case A (€150/yr Sub Hypothesis) | Case B (€250/yr Sub Hypothesis) | Case C (€400/yr Sub Hypothesis) |
| :--- | :---: | :---: | :---: |
| **Min Office Discovery at Threshold** | €500.00 | €500.00 | €500.00 |
| **Gross Discovery / Sub Coverage Ratio** | `3.33x` | `2.00x` | `1.25x` |
| **Cash Conversion Needed to Break Even (assuming 25% recovered cash rate)** | Fails Cash Breakeven (€125 < €150) — relies on labor savings + leverage | Fails Cash Breakeven (€125 < €250) | Fails Cash Breakeven |
| **Portfolio Size Needed at 25% Real Cash Conversion** | >= €600+ verified (e.g., 10 clients × €120 = €1,200 -> €300 cash) | >= €1,000+ verified (`2.0x` threshold) | >= €1,600+ verified (`3.2x` threshold) |
| **Implication** | Price comfortably inside SME advisor budget **OR** prove larger multi-client discovery (`>= €1,500+/yr/office`) + labor time savings (`>= 5 hrs/yr`) via real 10-office validation! |

**Critical Insight:** Because real cash collection rates on overdue B2B interest may sit at 10%–35% (versus 100% paper entitlement), a €500/year threshold barely covers a €150–€250 SaaS price unless the typical Gestoría uncovers **€1,500–€5,000+** across 15–50 managed SMEs OR values the Phase 2 *Art. 80 LIVA* VAT cash unlock. Measuring true distribution of discovered EUR across 10 real Gestorías is therefore mandatory before locking pricing.
