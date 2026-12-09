# InvoiceGuard — Global Value Discovery Report

**Document ID:** `MIS-01-GLOBAL-VALUE-DISCOVERY`  
**Repository Baseline:** `ahmedfayedesmail-ui/invoiceguard` (branched from `main` `b0cf9468fad125034029a18636fd20cf8a7256d6`)  
**Prepared:** `2026-12-09`  
**Classification Status:** `PHASE_1_ENGINE_AND_WORKBENCH_TESTED` | Legal Sign-Off: `BLOCKED_PENDING_LEGAL_DECISION` | Commercial Status: `ZERO_EXTERNAL_CUSTOMERS_TESTED`

---

## Executive Summary Ordering (Owner Lock)

All InvoiceGuard product strategy, legal specifications, and roadmap decisions follow this strict priority order:

1. **FIRST (Phase 1 — Implemented Deterministic Engine & Zero-Egress Workbench):**  
   **Spanish Commercial Late-Payment Interest and €40 Fixed Recovery-Cost Compensation** under *Ley 3/2004, de 29 de diciembre* (`BOE-A-2004-21830`), targeting **Accounting Firms / Gestorías** managing portfolios of Spanish B2B SMEs.
2. **SECOND (Phase 2 — Explicitly Excluded from Phase 1 Implementation):**  
   **Recovery of VAT Relating to Qualifying Bad Debts** (*modificación de base imponible por créditos incobrables*, *Ley 37/1992 Art. 80.Cuatro LIVA*). Strictly outside Phase 1 code and scope; queued only after Phase 1 legal sign-off and real external Gestoría validation.

---

## 1. Repository Forensic Reality (Verified on `main` `b0cf9468`)

A direct read-only inspection of the repository prior to Phase 1 implementation established:
- **What actually existed on `main`:** InvoiceGuard was previously an Amazon/pan-EU VAT invoicing & compliance toolkit (`src/invoice.js`, `src/repair.js`, `src/pipeline.js`, `src/vies.js`, `src/pdf.js`, `src/reconcile.js`, SQLite `src/db.js`, Polish KSeF `src/pl-ksef`, Italian FatturaPA `src/it-fatturapa`), plus a privacy-first browser vault/loop prototype (`public/local/{index.html,page.js,loop.html,loop.js}`, `src/loop/{ledger.js,sha256.js,store.js,vault.js,pilot.js}`).
- **What was missing:** Zero commercial late-payment entitlement engine, zero `BigInt` rational BOE rate engine, zero Gestoría multi-client portfolio aggregator, zero `claim_dossier` ZIP/PDF generator, zero external paying customers.
- **Reused verified building blocks:** `src/loop/sha256.js` (deterministic SHA-256), `src/loop/ledger.js` (`readDelimited`/`splitLine`), and `public/local/` zero-egress `LOCAL_CSP` architecture — kept cleanly separated from `src/invoice.js`, `src/repair.js`, `src/db.js`, and `src/vies.js`.
- **Unmerged platform sprawl on GitHub:** PRs `#2`–`#14` hold >280,000 unmerged added lines across speculative experiments (OCEL 2.0, Celonis reverse-engineering, SFA v2, M1 Financial Truth) without validated customer pull.

---

## 2. Opportunity Synthesis Across 36 Candidates & 32 Competitors

Across 36 evaluated opportunities (`FINANCIAL_OPPORTUNITY_MATRIX.csv`) and 32 competitive categories (`GLOBAL_COMPETITIVE_MATRIX.csv`):
- **Why incumbents fail this wedge:** Spanish accounting/tax ERPs (`Wolters Kluwer a3innuva`, `Sage Despachos`, `Holded`, `Anfix`, `Quipu`) automate bookkeeping and *VeriFactu* tax compliance, while enterprise AR tools (`Esker`, `Sidetrade`, `HighRadius`, `Chaser`, `Kolleno`, `Upflow`) require heavyweight ERP integration for single-tenant dunning. Legal calculators (`Lefebvre`, `Iberley`) require manual single-invoice typing. None ingest raw local CSV exports from a Gestoría across 5–100 client portfolios in a zero-egress browser tab and output mathematically reproducible *Ley 3/2004* claim dossiers with exact *BOE* provenance and prescription alerts.
- **Why Spain Phase 1 -> Europe Sequence Works:** Spain combines automatic accrual (`Ley 3/2004 Art. 5`), `ECB MRO + 8 pp` statutory rates (`10.15%` in 2026 H1, `10.40%` in 2026 H2), `EUR 40.00` fixed recovery indemnity per overdue invoice (`C-585/20` / `STS 5012/2025`), upcoming structured B2B e-invoicing (`RD 238/2026` / `Orden HAC/1028/2026`), and concentrated SME accounting distribution through *Gestorías*. EU countries (`IT` using repo FatturaPA assets, `PL` using repo KSeF assets, `FR`, `PT`, `DE`) share the Directive 2011/7/EU core.

---

## 3. Direct Answers to All 18 Mission Strategic Questions (§20)

1. **What is InvoiceGuard today, based on verified repository and product evidence?**  
   On `main` (`b0cf9468`), InvoiceGuard is an Amazon/EU VAT compliance and local browser-vault toolkit verified at `456/456` local (`459/459` CI with `lxml`) tests on this Phase 1 branch and a 1,005-case/10,488-assertion synthetic campaign harness, plus zero validated external paying customers. On branch `feat/entitlement-registry-phase1`, we added an isolated, tested Phase 1 deterministic Spanish *Ley 3/2004* entitlement engine, zero-egress workbench (`/local/entitlement`), and Claim Dossier generator — with provisional legal conventions (`BLOCKED_PENDING_LEGAL_DECISION`) and zero external customer tests (`ZERO_EXTERNAL_CUSTOMERS_TESTED`).

2. **What should InvoiceGuard become?**  
   **ENTITLEMENT REGISTRY**: the system of record for accounting professionals (*Gestorías*, *Commercialistas*, *Experts-Comptables*, *Steuerberater*) that deterministically discovers legally and contractually due financial entitlements, proves every euro back to primary law and source documents, preserves tamper-evident audit hashes, and enforces qualified human review before action.

3. **What is the single strongest customer problem?**  
   Spanish accounting firms oversee hundreds of overdue SME invoices every year where statutory interest (*Ley 3/2004 Art. 7*) and fixed recovery compensation (*Art. 8* €40) legally accrue automatically, yet go uncalculated, untracked, or silently expire under 3-year/5-year civil limitation (*STS 756/2026*, *STS 1514/2025*) because splitting multi-semester BOE rates, partial payments, and Article 4/6/9 evidentiary checks manually in Excel takes hours and breaks easily.

4. **Who is the first buyer and why?**  
   **The Accounting Firm / Gestoría** (NOT individual SMEs). A single Gestoría manages dozens to hundreds of PYME client ledgers, letting one office aggregate verified annual entitlement discovery across all its client portfolios to surpass the €500/year office economic threshold (`5 clients x €120 = €600 >= €500`), while acting as a trusted fiduciary reviewer.

5. **What is the first workflow that creates measurable value?**  
   Zero-integration, zero-registration local file triage: with explicit consent, the Gestoría drops CSV/TSV invoice and payment exports into a `connect-src 'none'` browser page (`/local/entitlement`); InvoiceGuard detects schema columns, neutralizes formula injections, runs the 12-stage *Ley 3/2004* deterministic engine, separates `VERIFIED` vs `POTENTIAL` vs `OUT_OF_SCOPE` vs `INSUFFICIENT_DATA`, surfaces >=1095-day prescription risks, and after explicit human review confirmation emits a reproducible ZIP + PDF + JSON manifest dossier locally.

6. **Why is it better than extending existing software?**  
   Extending ERP accounting suites (`a3innuva`, `Holded`) or OAuth AR tools fails the zero-integration, zero-data-egress trust bar for first discovery and mixes bookkeeping with evidential legal provenance. Meanwhile, InvoiceGuard's existing Amazon VAT/FatturaPA/KSeF engine (`src/invoice.js`) carries DB, VIES, and PDFKit coupling that belongs cleanly decoupled; isolating `src/entitlement/` keeps Phase 1 fast, auditable, and safe.

7. **What is the strongest competitive differentiation?**  
   **Refusal-to-lie determinism + zero-egress local architecture:** BigInt exact rational arithmetic (`0` IEEE-754 rounding drift), versioned BOE rate tables that block on uncovered future periods instead of guessing, fail-closed `REVIEW_REQUIRED` / `INSUFFICIENT_DATA` quarantine on missing delivery dates or sub-statutory interest clauses (*Art. 9.1*), strict 10-metric accounting separation (never conflating potential claims with bank cash recovered), and Chrome-proven `connect-src 'none'` execution.

8. **What is the plausible durable moat?**  
   A four-layer compounding moat: (1) auditable jurisdiction rule packs verified against primary gazettes/jurisprudence, (2) accumulated Gestoría ERP export mapping templates (without exfiltrating client financial data), (3) court/counterparty-grade evidence dossiers linked to deterministic SHA-256 provenance, and (4) forward integration with mandatory e-invoicing rails (Spain *RD 238/2026*, Italy *FatturaPA*, Poland *KSeF*) as multi-entitlement workflows expand.

9. **Which countries and segments should come next?**  
   Phase 2 in Spain: **Bad-Debt VAT Recovery (`Art. 80.Cuatro LIVA`)** for the same Gestorías (converting stalled receivables into recoverable cash from AEAT rather than debtor confrontation). Phase 3 EU expansion prioritized by structured e-invoicing + Directive 2011/7/EU fit: **Italy (`FatturaPA`), Poland (`KSeF` EUR 40/70/100 tiers), France (`Art. L441-10` 12.40% reference + 2026-2027 mandate), Portugal (`SAF-T PT`), and Germany (`BGB s.288`)**.

10. **What is the business model and why can it support attractive economics?**  
    Annual accounting-office subscription priced well below verified office-level discovered value (anchored to the **€500/yr observed 12-month office threshold**, while exact `proposed_annual_subscription_cents` remains `null` pending Owner lock). Because client-side WebAssembly/JS execution pushes compute cost near €0 per office (`<0.5s` for 240 invoices on the user's browser CPU), software hosting marginal COGS stays near-zero, targeting >85% gross margin once customer acquisition and legal maintenance are amortized. *Status: `HYPOTHESIS_UNVALIDATED`.*

11. **What evidence proves that customers need it?**  
    **Direct statutory & structural market evidence only — zero customer proof yet.** *Ley 3/2004* automatic accrual, official BOE rates (`10.15%`/`10.40%`), *CJEU C-585/20* & *STS 5012/2025*, *STS 756/2026* limitation pressure, and clear functional gaps across 32 named software categories support strong theoretical demand. **However, `ZERO_EXTERNAL_CUSTOMERS_TESTED`: we have zero customer interviews, zero consented real exports, and €0.00 collected revenue.**

12. **What evidence is still missing?**  
    (a) Written Spanish Legal Counsel + Owner sign-off resolving `DEC-01`..`DEC-11`; (b) 10 consented real-world Spanish Gestoría CSV portfolios measuring real missing-delivery-date rates, `INSUFFICIENT_DATA` rates, actual discovered `>= €500/office/12m` yields, and all 6 wall-clock timing stages for the 4-minute target; (c) counterparty acceptance and bank-confirmed cash recovery rates; (d) paid pilot willingness-to-pay validation for a concrete Owner-locked price.

13. **What is the smallest experiment that can falsify the thesis?**  
    A structured 10-Gestoría local-file discovery protocol requiring zero engineering integrations (`CUSTOMER_VALIDATION_PLAN.md`): ask 10 Spanish Gestorías to export 12 months of CSVs for 3–5 SME clients onto their own laptop using `/local/entitlement` (after `DEC-01..11` legal lock). **Falsification condition:** if `<4 of 10` offices uncover `>= €500` in defensible verified entitlements, OR missing `goods_or_service_receipt_date` exceeds 70% blocking automation, OR end-to-end human+tool review exceeds 20 minutes per batch with <2 offices willing to run a paid pilot.

14. **What have you actually built, tested, released, and deployed?**  
    Built and tested on branch `feat/entitlement-registry-phase1`: versioned Rule Pack `ES-LEY-3-2004-v1.1.0`, deterministic engine (`src/entitlement/`), pure-JS ZIP+PDF Claim Dossier builder, isolated 177.7 KB browser bundle (`public/local/entitlement-engine.js`), `/local/entitlement` workbench under `connect-src 'none'`, seeded 12,000-invoice benchmark, and Golden/Adversarial/PBT/Chrome-E2E test suites (`0` failures across existing + new tests and 1,005-case campaign). Opened GitHub PR against `main` and verified CI. **Not live-deployed on external customer production infrastructure; behind `DISABLE_ENTITLEMENT_PAGE=1` operational kill-switch.**

15. **What financial value has actually been confirmed for real customers?**  
    **€0.00.** Verified entitlement discovered on real client data = €0.00; submitted claims = €0.00; bank-confirmed recovered cash = €0.00; external pilots/revenue = €0.00. All numeric totals in `phase1_benchmark_results.json` and `SAMPLE_INVOICES_CSV` are explicitly labeled synthetic test fixtures.

16. **What should be removed, stopped, or never built?**  
    Immediately freeze/stop investing engineering hours into the >280,000 lines of speculative unvalidated platform sprawl across PRs `#2`–`#14` (Celonis reverse-engineering, generic OCEL 2.0 graphs, 76-project OSS catalog, pre-disbursement AP firewall, autonomous collection bots, unverified AI legal advisors, multi-tenant ERP OAuth connectors prior to proof, cross-office data pooling). Never merge VAT bad-debt recovery into Phase 1's legal rules.

17. **What is the most dangerous remaining risk?**  
    Dual risk: **(1) Legal Convention Risk (`DEC-01..DEC-11`)** — shipping a seemingly precise euro figure to a third party where an unresolved convention (e.g., `Actual/366` vs `365`, VAT-inclusive principal vs *IRPF* treatment, `DEC-02` bank value date proof, or an unverified delivery receipt date defaulting to invoice date) causes a legally invalid claim; **(2) Commercial Behavioral Friction** — SMEs and Gestorías recognizing a valid *Ley 3/2004* entitlement but refusing to demand interest from active ongoing clients for relationship reasons (mitigated by Phase 1's audit dossier for churned accounts/settlement bargaining + Phase 2's AEAT-side Art. 80 LIVA VAT recovery).

18. **What is your next autonomous action?**  
    (1) Obtain written Legal Counsel + Owner review & sign-off on `BLOCKING_DECISIONS_REGISTER.md` (`DEC-01`..`DEC-11`) plus lock `proposed_annual_subscription_cents`; (2) Recruit 10 Spanish Gestorías for the zero-egress consented CSV diagnostic pilot under `CUSTOMER_VALIDATION_PLAN.md`; (3) Gate any Phase 2 (*Art. 80.Cuatro LIVA* bad-debt VAT recovery) engineering strictly behind passing those real-data legal and commercial falsification gates.
