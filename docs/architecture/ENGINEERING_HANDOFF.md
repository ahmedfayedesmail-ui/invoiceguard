# InvoiceGuard Global Platform — Engineering Handoff

**Branch:** `platform/global-process-financial-intelligence-foundation`  
**Base Commit on `main`:** `f9236d4c8a648d9365fde8f075f75fff21c6b34e`  
**Execution & Verification Declaration (MANDATORY):**  
Per Mission §0, §1, §17, and §18 rules, **ZERO tests (`npm test`, `node --test`), ZERO builds (`tools/build-local.mjs`), ZERO benchmarks, ZERO linters, ZERO live browser runs, and ZERO CI watches were executed during this mission.** All code and documentation on this branch represent an **unverified first-pass architectural & source-code foundation** ready for Cycle 2 review, runtime verification, edge-case hardening, and integration tests.

---

## 1. Complete Inventory of Files Created or Updated

### New Core Platform & Engine Modules (Isomorphic ESM — Node 22 + Browser `<script type="module">`)
1. `src/platform/contracts.js` — `PLATFORM_VERSION`, `FINANCIAL_VALUE_STATE` (10 states), `ISO_CURRENCY_DECIMALS`, `BigInt` strict minor-unit parser & currency-safe math, `createTenantContext`, consent/isolation/external-AI guards.
2. `src/platform/registry.js` — `PlatformCapabilityRegistry` & `createDefaultRegistry()` separating `IMPLEMENTED` vs `DESIGNED_NOT_IMPLEMENTED`.
3. `src/platform/orchestrator.js` — Closed-loop `runPlatformAnalysis()` spine connecting all layers.
4. `src/platform/synthetic-scenarios.js` — Clearly flagged `SYNTHETIC_ENTERPRISE_SCENARIO` (*Iberia Industrial S.L.*) spanning 6 O2C + P2P + Ley 3/2004 CSV tables.
5. `src/platform/server-routes.js` — Node HTTP handler serving `/local/platform` + allowlisted browser ESM modules under `LOCAL_CSP` (`connect-src 'none'`; `DISABLE_PLATFORM_PAGE=1` kill-switch) + opt-in `/api/platform/*` (`ENABLE_PLATFORM_API=1`).
6. `src/evidence/provenance.js` — Reuses `src/loop/sha256.js`; implements `SourceArtifact`, `RecordLineage`, SHA-256 `EvidenceEnvelope`, `neutralizeSpreadsheetCell`, and `buildPortableEvidenceBundle`.
7. `src/domain/canonical-model.js` — `ObjectCentricGraph` (`OC-FOG`), 14 object types, 18 event types, 4-clock time semantics, M:N links, lossless `toOcel2` / `fromOcel2`.
8. `src/domain/identity-correlation.js` — Multi-ref resolution (`PO <-> GR <-> SupplierInvoice`, `Payment <-> Invoices`, `CreditNote <-> Invoice`), event propagation, and quarantine of unreferenced/unsplit cash correlations.
9. `src/data/profiler-mapper.js` — Reuses `src/loop/ledger.js` (`readDelimited`, `splitLine`, `dateReadings`); multilingual EN/ES/DE/FR/IT/PL/PT synonym auto-mapper, date/decimal/formula scanning.
10. `src/data/normalizer.js` — Converts raw tables & wide ERP exports into normalized objects, events (including synthetic rework markers), M:N links, and lineage.
11. `src/process-intelligence/discovery.js` — `discoverObjectCentricProcess` (`OC-DFG`), multi-object sync detection, structural loop motifs, `projectLeadObjectPerspective`, and `PROCESS_DISCOVERY_EXTENSIONS` stubs for Inductive Miner & Petri-Net alignment.
12. `src/process-intelligence/variants-performance.js` — Variant clustering, median/P90 waits, bottleneck scoring, rework valuation, statistical `attributeRootCauses` lift.
13. `src/process-intelligence/conformance-simulation.js` — `checkDeclarativeConformance` (`P2P-CONF-01..03`, `O2C-CONF-01..02`) + `simulateProcessIntervention` counterfactual calculator.
14. `src/rules/rule-engine.js` — `RulePackRegistry` covering Global O2C/P2P, `ES-LEY-3-2004` (`BLOCKED_PENDING_LEGAL_DECISION`), and `DESIGNED_NOT_IMPLEMENTED` country/VAT packs.
15. `src/financial-intelligence/finding-model.js` — Common `FinancialValueFinding` factory and currency-safe state-separated `rollupFinancialFindings`.
16. `src/financial-intelligence/engines/ar-revenue-engine.js` — 4 O2C detectors (`AR_UNBILLED_DELIVERY`, `AR_SHORT_PAYMENT_DEDUCTION`, `AR_UNAPPLIED_OR_AMBIGUOUS_CASH`, `AR_PAYMENT_TERM_DRIFT_DRAG`).
17. `src/financial-intelligence/engines/ap-procurement-engine.js` — 5 P2P detectors (`AP_DUPLICATE_SUPPLIER_BILL`, `AP_THREE_WAY_MATCH_OVERBILLING`, `AP_UNAPPLIED_SUPPLIER_CREDIT`, `AP_MISSED_EARLY_DISCOUNT_BOTTLENECK`, `AP_RETROACTIVE_PO_OR_SPLIT_ORDER`).
18. `src/financial-intelligence/adapters/es-late-payment-adapter.js` — Bounded adapter into Phase 1 `src/entitlement/*` (Node dynamic import) + isomorphic browser fallback.
19. `src/decision/prioritizer.js` — Confidence/effort/urgency decision ranker linking process causes and financial leaks.
20. `src/actions/action-center.js` — Human-approval state machine (`PROPOSED` → `APPROVED_BY_HUMAN` → `EXECUTED_LOCALLY`).
21. `src/financial-intelligence/value-realization.js` — Before/after outcome ledger strictly separating projections from confirmed cash/prevented loss.
22. `src/ai/grounded-assistant.js` — Local deterministic Q&A synthesizer + `EXTERNAL_AI_DISABLED_BY_DEFAULT` gate.

### Frontend UI & Existing File Integration
23. `public/local/platform.html` & `public/local/platform.js` — Zero-egress 5-tab UI (Executive Cockpit, SVG OC-DFG + Simulator, Financial Value Engines, Action Center + Realization Ledger, Data Quality + OCEL 2.0 Export).
24. `src/app.js` — Minimal 2-line hook delegating `/local/platform*` and `/api/platform/*` to `handlePlatformRoutes`. **All other routes, tests, legacy VAT/repair modules, Phase 1 Entitlement modules, and `--help` untouched.**

### Architecture Documentation
25–30. All 6 files under `docs/architecture/` (`INVOICEGUARD_GLOBAL_PLATFORM_BLUEPRINT.md`, `CORE_DOMAIN_AND_EVENT_MODEL.md`, `PROCESS_INTELLIGENCE_ARCHITECTURE.md`, `FINANCIAL_VALUE_ENGINE_ARCHITECTURE.md`, `CAPABILITY_PORTFOLIO.md`, `ENGINEERING_HANDOFF.md`).

---

## 2. Known Unverified Areas & Likely Edge Cases for Cycle 2 Engineers to Inspect First

1. **Dynamic Loading of `src/entitlement/engine.js` from Bounded Adapter:** Verify in Node 22 that `import('../../entitlement/engine.js')` resolves JSON assertion (`with { type: 'json' }`) cleanly, and test fallback behavior inside headless Chrome at `/local/platform` (`entitlementRuntime` uninjected -> isomorphic fallback).
2. **Non-2-Decimal Currencies in UI Display (`public/local/platform.js`):** One UI line (`(Number(preventSumMinor) / 100).toFixed(2)`) currently assumes 2 decimals in the cockpit Hold card; switch to `formatMinorToDecimal(preventSumMinor, curSummary.currency)` from `contracts.js` for JPY/KWD correctness.
3. **Interactive Column Mapping UI Confirmation (`public/local/platform.html`):** Auto-profiler detects and reports ambiguous columns (`AMBIGUOUS_NEEDS_CONFIRMATION`), but `platform.html` Tab 5 currently displays warnings read-only; add dropdown overrides wired to `mappingOverrides` in `runAnalysis()`.
4. **Wide Supplier/AR Export Duplicate Payment Creation:** In `normalizer.js`, if a user uploads *both* a wide `ap_supplier_bills_payments.csv` containing `paid_at` *and* a separate `AR_PAYMENTS` file referencing the same `BILL-xxx`, verify `seenByVendorDoc` / `SETTLES_INVOICE` doesn't attach double `PAYMENT_RELEASED` events.
5. **Existing Repo Regression Check (`npm test`):** Confirm the 2-line hook in `src/app.js` causes zero side effects on `test/app.test.js`, `test/site.test.js`, `test/security.test.js`, or `test/entitlement-workbench.test.js` (note `/api/platform/*` intentionally returns 404 JSON when `ENABLE_PLATFORM_API !== '1'`, matching `site.test.js` unknown-path conventions only for `/local/platform` & `/api/platform/`).
6. **CSP Verification:** Run Puppeteer test proving zero outbound network requests from `/local/platform`, `0` IndexedDB/localStorage writes, and full DOM XSS escaping on malicious CSV cells (`<img src=x onerror=...>`, `=CMD(...)`).

---

## 3. Exact Next Sequence Across Team

1. **Owner & ChatGPT (Architecture & Legal Review):**
   - Review PR on `platform/global-process-financial-intelligence-foundation` focusing on the category pivot (`OC-FOG` Financial Process Intelligence + Value Realization) and verify capability boundary vs `PR #2`–`#14` (recommend closing/archiving redundant speculative drafts once reviewed).
   - Provide written Spanish Legal Counsel sign-off on Phase 1 `DEC-01`..`DEC-11` independently before exposing Spanish interest figures externally.
2. **Cycle 2 Verification & Hardening Engineer:**
   - Run `npm test` and `node tools/campaign.mjs --no-live` first to confirm zero regressions on `main` baselines (`459/459` CI + `1,005/1,005`).
   - Fix item #2 (`formatMinorToDecimal` in cockpit card), add interactive column override dropdowns on Tab 5, and write targeted tests covering:
     - M:N `ObjectCentricGraph` & OCEL 2.0 round-trip fidelity,
     - Process bottleneck + conformance + root-cause statistical lift calculations,
     - AP duplicate/3-way-match/missed-discount & AR unbilled/short-pay/unapplied-cash detectors,
     - Phase 1 `es-late-payment-adapter` equivalence & legal-hold preservation,
     - Headless Chrome E2E on `/local/platform` (`LOCAL_CSP`, zero egress, human approval -> realization ledger transition).
3. **Neon / Infrastructure & Customer Validation Track (Only After Cycle 2 Green):**
   - Wire optional tenant-isolated Postgres storage adapter (for `PRIVATE_TENANT_SERVER` mode when explicitly authorized) cleanly behind repository interfaces—never breaking `/local/platform` zero-egress execution.
   - Run supervised local-file discovery with 5–10 real accounting practices / mid-market controllers to measure real messy-CSV quality, bottleneck accuracy, and whether duplicate-hold + O2C leakage discovery drives repeat usage and willingness to pay.
