# InvoiceGuard — Release and Changelog

**Release Scope:** Phase 1 Entitlement Registry (Spanish *Ley 3/2004* Commercial Late-Payment Interest & €40 Fixed Compensation + Zero-Egress Local Workbench + Phase 1 Governance & Research Mission Deliverables)  
**Base Commit on `main`:** `b0cf9468fad125034029a18636fd20cf8a7256d6`  
**Feature Branch:** `feat/entitlement-registry-phase1`  
**PR & CI Verification:** [PR #15](https://github.com/ahmedfayedesmail-ui/invoiceguard/pull/15) on `feat/entitlement-registry-phase1` | GitHub Actions [Run #48270869852](https://github.com/ahmedfayedesmail-ui/invoiceguard/actions/runs/48270869852) (`success`, 459/459 CI tests with `lxml`, 1,005-case / 10,488-assertion campaign `0` failures)

---

## 1. Added and Modified Repository Files

### Added Core Entitlement Engine & Rule Pack
- [rules/entitlement/ES-LEY-3-2004.json](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/rules/entitlement/ES-LEY-3-2004.json) — Versioned Rule Pack `ES-LEY-3-2004-v1.1.0` (6 verified official *BOE* semi-annual rate tables `2024 H1`–`2026 H2`, Art. 3/4/6/7/8/9 parameters, `DEC-01`..`DEC-11` provisional status flags, `proposed_annual_subscription_cents: null`).
- [src/entitlement/rational.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/rational.js) — Exact `BigInt` rational math, strict ISO monetary parser rejecting `'1.234'`, Ley 46/1998 half-up rounding, 6-decimal EUR audit strings.
- [src/entitlement/dates.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/dates.js) — Strict UTC calendar validation & leap-year day bases (`365`/`366`).
- [src/entitlement/rule-pack.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/rule-pack.js) — Official *BOE* interval validator failing closed (`ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD`) on gaps.
- [src/entitlement/csv-intake.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/csv-intake.js) — Zero-guess CSV/TSV intake via `parseTable` wrapper on `src/loop/ledger.js`, formula-injection detection/neutralization, and telemetry timing.
- [src/entitlement/engine.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/engine.js) — Deterministic 12-stage *Ley 3/2004* pipeline with O(N+M) `Map` Stage 5 indexing, Art. 9.1 `<=30%`/`<100%` counsel gate, `limitation_notice` (>=1095d), and `convention_sensitivity` deltas.
- [src/entitlement/office-aggregator.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/office-aggregator.js) — Cross-office isolated Gestoría aggregator computing 10 separated financial metrics, `>= €500` 12-month threshold guard, client reconciliation check, and 6-stage measured timing model.
- [src/entitlement/dossier.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/dossier.js) — Zero-dependency CRC32 PKZIP container, PDF 1.4 writer, neutralized CSV schedule, and mandatory human-review confirmation gate.

### Added Isolated Local Workbench UI & Build Integration
- [web/entitlement-entry.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/web/entitlement-entry.js) — Standalone browser entry with clearly labeled synthetic demo CSVs.
- [public/local/entitlement-engine.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/public/local/entitlement-engine.js) — Built isolated browser bundle (`177.7 KB`, zero `invoice/repair/pipeline/db/vies/app` dependencies).
- [public/local/entitlement.html](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/public/local/entitlement.html) — CSP-compliant UI (`connect-src 'none'`, inline CSS, external script only).
- [public/local/entitlement.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/public/local/entitlement.js) — In-tab local controller with consent gate, 6-stage clock, 10-metric portfolio table, human-review gate, and local `blob:` ZIP/PDF download.
- Modified [tools/build-local.mjs](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/tools/build-local.mjs) — Added `r3` bundle target leaving `engine.js` and `loop-engine.js` unchanged byte-for-byte.
- Modified [src/app.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/app.js) — Added `ENTITLEMENT_FILES` & `/local/entitlement*` handler with `LOCAL_CSP` and `DISABLE_ENTITLEMENT_PAGE=1` kill-switch.

### Added Fixtures, Tests, Benchmarks & Mission Deliverables
- [fixtures/entitlement/golden_cases_es_v1.1.0.json](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/fixtures/entitlement/golden_cases_es_v1.1.0.json) — 75 verified Golden Test fixtures (`ES-LEY-3-2004-v1.1.0`).
- [test/entitlement-golden.test.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/test/entitlement-golden.test.js) — 11 category tests running 75 Golden cases + Rule Pack checks.
- [test/entitlement-adversarial.test.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/test/entitlement-adversarial.test.js) — 5 batch tests running all 28 adversarial tests (`AT-001`..`AT-028`).
- [test/entitlement-pbt.test.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/test/entitlement-pbt.test.js) — 14 properties × 500 seeds = 7,000 randomized runs.
- [test/entitlement-workbench.test.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/test/entitlement-workbench.test.js) — Bundle isolation, static security scan, HTTP CSP/kill-switch, and Headless Chrome zero-egress E2E proof.
- [tools/entitlement-benchmark.mjs](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/tools/entitlement-benchmark.mjs) & [mission/benchmarks/phase1_benchmark_results.json](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/mission/benchmarks/phase1_benchmark_results.json) — 50-office / 12,000-invoice deterministic benchmark.
- All 17 strategic, legal, product, economic, security, validation, and ADR deliverables under `mission/`.

---

## 2. Untouched Legacy Boundaries
- Legacy VAT issuing, VIES, Amazon VIDR, KSeF, FatturaPA, repair pipeline, `src/db.js`, `public/local/{index.html,page.js,engine.js,loop*}`, `.github/workflows/ci.yml`, `package.json`, and root `--help` remain completely untouched.

---

## 3. Rollback & Safe Disablement
- **Immediate Runtime Rollback:** Set environment variable `DISABLE_ENTITLEMENT_PAGE=1` on any HTTP process to return non-200 on all `/local/entitlement*` routes with zero DB migrations required.
- **Full Repository Rollback:** Close PR or run `git revert <merge_commit_sha>` — all Phase 1 code lives cleanly isolated in `src/entitlement/`, `rules/entitlement/`, `fixtures/entitlement/`, `public/local/entitlement*`, `web/entitlement-entry.js`, `mission/`, and 4 standalone test files.
