# InvoiceGuard — Product Moat Architecture

**Document ID:** `MIS-08-PRODUCT-MOAT-ARCHITECTURE`  
**Strategy Principle:** Build an un-fakeable deterministic trust & provenance core first; compound network-free workflow advantages as Phase 1 transitions to Phase 2 (VAT Bad-Debt) and Phase 3 (EU Rule Packs & E-Invoicing XML).

---

## 1. Minimum Viable Moat (Live in Phase 1 Today)

1. **Zero-Egress Verifiable Architecture (`connect-src 'none'`):**  
   Unlike SaaS ERPs (`Holded`, `Anfix`) or collections platforms (`Chaser`, `Kolleno`, `Esker`) that demand uploading sensitive multi-client ledgers to third-party servers before showing results, Phase 1 isolates all intake, BigInt arithmetic, and PDF/ZIP export inside `/local/entitlement` with CSP browser enforcement (`test/entitlement-workbench.test.js`). That removes Gestoría GDPR/secrecy friction on day zero.

2. **Exact-Rational Legal Provenance (`BigInt` + Versioned Gazette Pack):**  
   Spreadsheets fail audit scrutiny due to IEEE-754 float drift, missing semi-annual *BOE* transitions, leap-year bugs (`366` vs `365`), unescaped CSV formulas, and undocumented cutoffs. Every Phase 1 entitlement row carries an exact reduced fraction (`124800/73`), 6-decimal EUR check string (`17.095890`), *Ley 46/1998* half-up residual reconciliation, published *BOE* citation (`BOE-A-2025-27201`, `BOE-A-2026-14327`), and deterministic 64-hex `calculation_hash`.

3. **Explicit Uncertainty Quarantine & Convention Sensitivity Transparency:**  
   Instead of guessing `delivery_date = invoice_issue_date` or ignoring `Art. 9.1` 30%/100% rate floors, the engine separates `VERIFIED` from `POTENTIAL`, flags >=1095-day prescription hazards (*STS 756/2026*, *STS 1514/2025*), and calculates sensitivity deltas (`convention_dependent_delta_cents`) across `365 Fixed` and `Art. 1173 CC`. Competitors who show inflated speculative claims lose accountant credibility.

---

## 2. Long-Term Defensible Moat (Phases 2–4 Sequencing Only After Proof)

| Layer | Compounding Mechanism | Why Hard to Copy Quickly | Precondition Before Building |
| :--- | :--- | :--- | :--- |
| **1. Gestoría ERP Mapping Templates** | Pre-verified deterministic column mappers for *Wolters Kluwer a3innuva*, *Sage Despachos*, *Holded*, *Contasol*, *SAP B1* Spanish exports without leaking customer data. | Built directly from messy real-world export dialect quirks encountered across dozens of accounting firms. | Collect real export headers during 10-Gestoría validation pilot. |
| **2. Versioned Cross-Border Legal Packs** | Modular rule packs inheriting shared `BigInt` timeline/rational core (`src/entitlement/`) while encoding local law: `ES` (`Ley 3/2004`) -> `IT` (`D.Lgs. 231/2002`) -> `PL` (`EUR 40/70/100` tiers) -> `FR` (`L441-10`). | Multi-jurisdiction statutory edge cases (foral prescription, acceptance verification limits, tiered lump sums) verified against primary gazettes + counsel sign-off. | Phase 1 ES unit economics + `DEC-01..11` clearance. |
| **3. Structured E-Invoicing Rail Leverage** | Leveraging existing repo `FatturaPA` (IT), `KSeF` (PL), and incoming Spanish `RD 238/2026` / `Orden HAC/1028/2026` mandatory B2B payment-date schemas (`2027-10-06` / `2028-10-06`). | Mandatory Spanish B2B e-invoicing adds machine-readable *fecha efectiva de cobro* and invoice status events directly feeding Phase 1 & Phase 2 (`Art. 80 LIVA`). | Phase 1 validated; no speculative early rewrite. |
| **4. Multi-Entitlement Audit History** | Combining Phase 1 *Ley 3/2004* interest dossiers with Phase 2 *Art. 80.Cuatro LIVA* bad-debt VAT rectification timelines under one cryptographic evidence ledger. | One clean evidence dossier triggers either debtor settlement negotiation or AEAT VAT recovery without re-mapping exports. | Pass Phase 1 pilot gate first; keep Phase 1 & Phase 2 legally decoupled. |

---

## 3. Anti-Moat Traps Explicitly Avoided

- **Zero Cross-Office Data Pooling:** Competitors may pitch opaque peer benchmarks, risking client confidentiality breaches and competition-law exposure. InvoiceGuard strictly forbids cross-office data aggregation (`cross_office_merge_forbidden: true`).
- **Zero Opaque LLM Legal Opinions:** Replacing deterministic *BOE* rules with external AI calls introduces hallucinations, privacy egress, and irreproducibility. Legal interpretation updates strictly via versioned rule packs after counsel sign-off.
