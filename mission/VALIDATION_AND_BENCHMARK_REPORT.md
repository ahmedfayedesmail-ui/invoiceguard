# InvoiceGuard — Validation and Benchmark Report

**Document ID:** `MIS-14-VALIDATION-AND-BENCHMARK`  
**Branch:** `feat/entitlement-registry-phase1` (from `main` `b0cf9468fad125034029a18636fd20cf8a7256d6`)  
**Rule Pack Version:** `ES-LEY-3-2004-v1.1.0`  
**Phase Legal Sign-Off Status:** `BLOCKED_PENDING_LEGAL_DECISION` (`DEC-01`..`DEC-11`)  
**External Customer Validation Status:** `ZERO_EXTERNAL_CUSTOMERS_TESTED`

---

## 1. Summary of Test Suites Verified (All 0 Failures)

| Suite / Command | Scope Covered | Registered Test Blocks / Executed Cases | Latest Result | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `node --test --test-force-exit --no-warnings test/entitlement-golden.test.js` | Rule Pack v1.1.0 BOE rate verification + **75 Golden Test Cases** (`GT-001`..`GT-075`) across 9 categories | `11` test blocks executing all `75` fixture cases + completeness guard | **11/11 pass, 0 fail** (verified deterministic x5 consecutive runs) | Sync category grouping eliminates Node 22 `--test-force-exit` premature flush races |
| `node --test --test-force-exit --no-warnings test/entitlement-adversarial.test.js` | **28 Adversarial Security & Financial Integrity Cases** (`AT-001`..`AT-028`) covering Spec §45 & Art. 9.1 / STS 756/2026 | `5` test blocks (4 stage batches × 7 cases + completeness guard = `28` cases) | **5/5 pass, 0 fail** (verified deterministic x5 consecutive runs) | Covers consent, formula injection, Art. 9.1 `<=30%`/`<100%`, reversals, shared `debt_unit_ref`, prescription |
| `node --test --test-force-exit --no-warnings test/entitlement-pbt.test.js` | **14 Mathematical & Financial Invariants × 500 Deterministic Seeds** | `14` invariant properties = **7,000 randomized runs** | **14/14 pass, 0 fail** | Hashing, permutation invariance, idempotency, rational additivity, monotonicity, office isolation, CSV safety |
| `node --test --test-force-exit --no-warnings test/entitlement-workbench.test.js` | Isolated bundle freshness + zero-egress static scan + `LOCAL_CSP` HTTP + `DISABLE_ENTITLEMENT_PAGE=1` + Headless Chrome E2E | `4` tests | **4/4 pass, 0 fail** | Chrome verifies `0` outbound requests, `0` IndexedDB/LS/cookies, blocked fetch probe, valid ZIP + `%PDF-` dossier |
| `npm test` | Full repository suite (all legacy VAT, VIES, PDF, KSeF, FatturaPA, browser vault/loop, security tests + 4 new Phase 1 files) | **456** registered test blocks (`422` baseline + `34` Phase 1 blocks covering `75` Golden + `28` Adversarial + `14` PBT × 500 + `4` Workbench) | **456/456 pass, 0 fail** | `python3-lxml` installed in test VM matching CI workflow |
| `node tools/campaign.mjs --no-live` | Full legacy VAT synthetic validation campaign | **1,005 cases / 10,488 assertions** | **1,005/1,005 pass, 0 failures** | Confirms zero regressions on existing issuing/repair engine |

---

## 2. Deterministic Benchmark Results (`SYNTHETIC_FIXTURE_ONLY_NOT_REAL_CUSTOMER_EVIDENCE`)

Source file: [mission/benchmarks/phase1_benchmark_results.json](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/mission/benchmarks/phase1_benchmark_results.json)  
Benchmark runner: [tools/entitlement-benchmark.mjs](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/tools/entitlement-benchmark.mjs)

### A. Single Accounting Office Representative Run (1 Office × 12 Clients × 20 Invoices = 240 Invoices)
- **CSV Intake & Formula Check (`csv-intake.js`):** `61.51 ms`
- **Deterministic 12-Stage Engine (`engine.js`):** `133.44 ms`
- **Office Portfolio Aggregation (`office-aggregator.js`):** `1.42 ms`
- **Claim Dossier ZIP + PDF Generation (`dossier.js`):** `113.95 ms` (`1,376,496` bytes ZIP, manifest SHA-256 `20861bce6c178839e443b52b42b416f43ed18f48372c1c68e91d25053cc21dd7`)
- **Total Software Execution Time:** **`310.32 ms`** (`0.31 seconds`)
- **4-Minute End-to-End Target Note:** `human_prep_and_review_ms: null` — fast software speed is NOT full customer time-to-value; manual CSV export & accounting review time must still be measured with real external Gestorías.

### B. 50-Office Multi-Portfolio Stress Run (50 Offices × 12 Clients × 20 Invoices = 12,000 Unique Invoices)
- **Payments Parsed:** `10,800` | **Adjustments Parsed:** `1,200`
- **CSV Intake:** `525.30 ms`
- **Engine Processing (after O(N+M) `Map` index optimization; improved 20.7x from `52,895.72 ms` O(N×M)):** **`2,556.91 ms`** (**`4,693.2 invoices/sec`**)
- **Office Aggregation:** `16.72 ms` (`all_offices_client_reconciliation_ok: true`)
- **Total Pipeline Duration:** `3,098.93 ms` (`3,872.3 invoices/sec` E2E software throughput)
- **Heap Memory Delta:** `57.65 MB`
- **Deterministic Output Portfolio Digest (`SHA-256`):** `641d3f3725def3e8802e345d9db912b7e1277c8a265b7f204719d1c18067680b`
- **Synthetic Classification Split:** `6,000` Verified, `1,200` Potential Review, `1,200` Out of Scope, `3,600` Timely/Not Due
- **Synthetic Financial Output (`NOT CUSTOMER EVIDENCE`):** Verified Entitlements `€2,175,763.44`, Potential Entitlements `€886,936.68`, Bank Cash Recovered `€0.00` (all `50/50` synthetic offices >= €500.00).

---

## 3. Baseline & Known Environment Facts
- Initial pre-fix baseline `npm test` on clean `main` failed 4 tests in `test/ksef.test.js` due to missing Python `lxml` in the VM pyenv Python (`pip install lxml` resolved `ksef.test.js` to 7/7 pass, matching `.github/workflows/ci.yml`).
- Node 22 `node --test --test-force-exit` dropped asynchronous/queued top-level tests when a single file registered 76 or 28 separate root tests (`41-76` flaky runs observed); refactoring `entitlement-golden.test.js` into 11 category tests and `entitlement-adversarial.test.js` into 5 batch tests eliminated subtest drops completely across 5/5 verification runs.

---

## 4. Reproducibility Commands
```bash
node tools/build-local.mjs
npm test
node tools/campaign.mjs --no-live
node tools/entitlement-benchmark.mjs
```
