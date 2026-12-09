# InvoiceGuard — Global Platform Blueprint

**Version:** `0.2.0-foundation-unverified`  
**Branch:** `platform/global-process-financial-intelligence-foundation`  
**Verification Status:** **INTENTIONALLY UNVERIFIED FIRST-PASS SOURCE FOUNDATION** (per Global Platform Foundation Mission — no tests, builds, benchmarks, or CI executed during this pass).

---

## 1. Category Decision & Core Product Identity

InvoiceGuard evolves from a narrow VAT compliance toolkit / late-payment registry into an:

> **Object-Centric Financial Process Intelligence & Value Realization Platform**  
> *(How Work & Money Actually Move → Where Value Is Trapped or Leaking → Why It Happens → Controlled Action → Confirmed Realized Value)*

### Why This Category Wins Over Narrow Calculators and Heavyweight Process Mining
1. **Against Standalone Calculators:** Statutory interest or duplicate-invoice scripts spot isolated symptoms but miss *why* invoices are approved after discount windows close, why deliveries sit unbilled, or why AP invoices loop through manual rework.
2. **Against Enterprise Process Mining Incumbents (Celonis, Signavio, UiPath):** Enterprise incumbents charge heavyweight platform fees, require PQL/SQL/OCEL specialists and multi-month data engineering, and bolt on BI widgets without transaction-grade BigInt financial truth or strict separation of projected vs confirmed cash.
3. **InvoiceGuard Synthesis:** Hide event logs, OCEL schemas, and SQL/PQL behind zero-egress CSV auto-profiling, object-centric O2C/P2P modeling, BigInt multi-currency financial truth, SHA-256 evidentiary lineage, and human-gated actions.

---

## 2. Target Buyer, Economic Wedge & Expansion Logic

- **Immediate Target Buyers:**
  1. **Multi-Client Accounting & Advisory Firms (*Gestorías*, Outsourced CFO / BPO Finance Practices):** Deploy `/local/platform` (`connect-src 'none'`) across client CSV exports with zero integration friction, bundling *O2C Revenue/Entitlement Recovery* and *P2P Cost/Control Protection* under one office practice.
  2. **Mid-Market CFOs & Financial Controllers (€10M–€250M Revenue):** Use O2C + P2P leakage discovery (duplicate bill holds, 3-way match overbilling, unapplied credits, missed early-payment discounts, slow approval bottlenecks) where preventing even one mid-sized duplicate payment or billing gap justifies recurring software adoption (*hypothesis to be validated with real pilot data; not pre-proven revenue*).
- **Closed Product Loop Implemented in Foundation Code:**
  `Consent & Upload (src/data/)` → `Object-Centric Graph & M:N Correlation (src/domain/)` → `Process Discovery, Variants, Bottlenecks, Conformance & Root Cause (src/process-intelligence/)` → `Financial Engines: AP, AR, Bounded ES Ley 3/2004 (src/financial-intelligence/)` → `Ranked Decision Recommendations (src/decision/)` → `Human-Gated Action Center (src/actions/)` → `Projected vs Confirmed Value Realization Ledger` → `Grounded Zero-Egress Copilot (src/ai/)`.

---

## 3. Modular Monolith Architecture & Dual Deployment Boundary

Every core engine uses isomorphic standard ES2022+ JavaScript (`.js` extensions, zero `node:*` imports, zero JSON assertions) so identical code runs in:
1. **Local Zero-Egress Browser Mode (`/local/platform`):** Served under strict `LOCAL_CSP` (`connect-src 'none'; form-action 'none'`), processing consent-approved local CSV/TSV files inside the user's browser tab with `0` persistence unless exported locally (`DISABLE_PLATFORM_PAGE=1` kill-switch).
2. **Opt-In Hybrid Server API Mode (`/api/platform/*`):** Gated behind `ENABLE_PLATFORM_API=1` for programmatic workflows without duplicating business logic.

```
public/local/platform.html + platform.js (Calm Executive UI, SVG Flow Map)
         │  (imports pure ESM modules under LOCAL_CSP connect-src 'none')
         ▼
src/platform/orchestrator.js ◄───────── src/platform/server-routes.js (/api/platform/*)
  ├── src/data/profiler-mapper.js & normalizer.js (reusing src/loop/ledger.js)
  ├── src/domain/canonical-model.js (OC-FOG + OCEL 2.0) & identity-correlation.js
  ├── src/process-intelligence/ (discovery, variants-performance, conformance-simulation)
  ├── src/rules/rule-engine.js (Global O2C/P2P + ES Ley 3/2004 pack + intl stubs)
  ├── src/financial-intelligence/
  │     ├── engines/ar-revenue-engine.js (4 O2C value detectors)
  │     ├── engines/ap-procurement-engine.js (5 P2P leak & bottleneck detectors)
  │     └── adapters/es-late-payment-adapter.js ──► bounded Phase 1 (src/entitlement/*)
  ├── src/decision/prioritizer.js ──► src/actions/action-center.js (human gate)
  ├── src/financial-intelligence/value-realization.js (Before/After ledger)
  ├── src/evidence/provenance.js (SHA-256 lineage, reusing src/loop/sha256.js)
  └── src/ai/grounded-assistant.js (Local deterministic Q&A; external AI off by default)
```

---

## 4. Honesty & Legacy Boundary Compliance

- **Phase 1 Entitlement Registry Preserved:** `src/entitlement/`, `rules/entitlement/`, `fixtures/entitlement/`, and `/local/entitlement` were kept 100% untouched. Integration occurs cleanly via `src/financial-intelligence/adapters/es-late-payment-adapter.js`, preserving `BLOCKED_PENDING_LEGAL_DECISION` (`DEC-01`..`DEC-11`).
- **Clean-Room IP Discipline:** Zero files copied from experimental `PR #9` (`WITNESS` non-commercial evaluation code) or third-party proprietary systems.
- **What Is Built vs Deferred:** See [`CAPABILITY_PORTFOLIO.md`](CAPABILITY_PORTFOLIO.md) and [`ENGINEERING_HANDOFF.md`](ENGINEERING_HANDOFF.md).
