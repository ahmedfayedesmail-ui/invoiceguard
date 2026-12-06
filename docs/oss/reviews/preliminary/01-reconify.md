# Preliminary source review — Reconify

**Catalogue ID:** 01  
**Upstream:** https://github.com/ReconifyHQ/reconify  
**Branch/ref reviewed:** `main`  
**Pinned upstream HEAD:** `2ca491fda0a19f2c977be1acf030f65b5e9bd6bc` (author date 2026-10-08)  
**Review type:** Read-only source and repository metadata inspection  
**Review date:** 2026-12-06  
**Status:** PRELIMINARY — not a completed license/security review; no code copied.

## Decision snapshot

- **Source report disposition:** PILOT.
- **Preliminary InvoiceGuard recommendation:** PRIORITY P0 reconciliation-engine bake-off.
- **Acquisition path under consideration:** SERVICE / isolated Go worker first; ADAPT only if a small package slice is proven valuable and rights/dependency scope is clear.
- **Current gate:** TECHNICAL-REVIEW.
- **Copy/integration approval:** NOT APPROVED.

Reconify is the strongest-looking reconciliation candidate in this first-pass source inspection. It is a substantial Go engine, not a small matching helper. It has features InvoiceGuard must compare directly against its own matching and settlement logic: reference matching, one-to-many/many-to-many, subset sum, duplicate policy, constrained search, financial expectations and batch/streaming processing. This is a reason to benchmark it, not a reason to adopt it blindly.

## Exact source evidence inspected

| Upstream path | Blob SHA | What was inspected |
|---|---|---|
| `LICENSE` | `5110bd3a64411c8d5a09def08e6f4a3bd9cc738f` | MIT text; copyright ReconifyHQ 2024-present. |
| `go.mod` | `b0fe54b58b3f51c597538594d22947870a5de42e` | Go 1.25.0; direct and indirect module declarations. |
| `engine/matching/match_candidates.go` | `605815cea0cf09ec6d8f4f783c0aaebf32b1f775` | Reference matching and grouped one-to-many matching logic. |
| `engine/matching/match_subset_sum.go` | `3942a341826c0eecb0aac578f2a3adedb8ae56ee` | Bounded subset-sum algorithm, candidate/timeout limits, ambiguity handling. |
| `engine/matching/match_subset_sum_test.go` | `fe0aa23753cc3194e75c214a27789d191ba9001b` | Subset-sum tests; source inspected, not executed. |
| `engine/financial/financial.go` | `f4c002ff0d1e5693c4f25ab8ecd71f9727faef51` | Financial expectation calculation and checked arithmetic. |
| `engine/reconcile/reconcile_batch.go` | `7a044f2ce8a6478f347cef627400861c28908afe` | Batch orchestration, currency tracking, financial checks, passes, summary totals. |
| `evals/README.md` | `05e55e414470948f43d546a55e67518aabdde589` | 15-scenario agent configuration evaluation corpus and scoring. |
| `Makefile` | `e2b548ea68e8b42ff8eb1eab839ed342ebd85554` | Local checks, race/coverage tests, lint/security and benchmark targets. |
| `README.md` | `aa0bb42e598b8b186a81c4aa4d9712cfce2d6bc3` | Product capabilities and usage claims. |

The root LICENSE is MIT and explicitly requires retaining its copyright and permission notice. This does **not** complete transitive or file-level license clearance. No dependency licenses, nested notices, generated assets, samples or submodule rights were fully inventoried in this review.

## Technical observations

### Strengths to test against InvoiceGuard

1. **Several reconciliation strategies:** reference matching, name-token matching, one-to-many and many-to-many passes, duplicate policy, and subset-sum.
2. **Conservative subset-sum limits:** configurable candidate count, subset size, number of alternatives and per-row timeout. A candidate overflow or timeout is reported as skipped rather than silently treated as a match.
3. **Ambiguity is represented:** subset searches that find multiple valid subsets emit an ambiguity result and consume the involved candidates so that later passes do not accidentally reuse them. One-to-many code also has explicit ambiguity handling when several left rows share a group key.
4. **Financial checks:** expectation forms include field, fixed, percentage, fixed-plus-percentage and component sums. Checked integer arithmetic is used; percentage rates are converted to rational values from their shortest decimal representation before calculation.
5. **Currency handling in batch reconciliation:** the inspected batch path uses a currency tracker and rejects a run that mixes non-empty currencies, rather than silently adding unlike currencies. It does not thereby provide FX conversion.
6. **Evaluation infrastructure:** the repo has a graded 15-scenario corpus covering clean and messy exports, small scale, repair and ask-user/ambiguity behavior. Its Makefile exposes race-tested Go tests, lint/security checks and benchmarks.

### Risks / questions before adoption

- **Runtime fit:** Go 1.25.0 and a large Go module graph are a different deployment/runtime from InvoiceGuard's observed Node.js 22 ESM application. A separate process/worker adapter is safer to evaluate than importing broad engine internals or translating the implementation.
- **Dependency/license closure:** `go.mod` includes direct modules such as Excelize and modernc SQLite plus many indirect modules. No SBOM or transitive license scan was performed. Every dependency and any bundled asset needs independent review.
- **Currency semantics:** mixed non-empty currencies are rejected in the inspected batch path. Confirm behavior when one side has a blank currency, where source parsers default or infer currency, and how invoice datasets with multiple currencies are partitioned.
- **Financial correctness:** test sign conventions, debit/credit normalization, fee/net/gross comparisons, partial settlement, reversals, refunds, chargebacks, FX, duplicate handling and grouped allocations against InvoiceGuard's canonical model.
- **Subset-sum safety:** test ambiguous alternatives, same-row reuse, negative values, integer overflow, very large candidate pools, cancellation and deterministic output across input order. Timeout/skip outcomes must never become accepted reconciliations.
- **Evaluation interpretation:** agent-eval scenarios grade an agent's ability to configure the engine. They are not equivalent to independent proof that the financial engine is correct on InvoiceGuard's full operating domain.
- **Operational economics:** establish binary size, cold start, memory, throughput, concurrency, cancellation and support burden in InvoiceGuard's actual target host before choosing worker/service deployment.

## Required next proof

1. Freeze InvoiceGuard's current matching result and source revision as baseline.
2. Construct paired ground-truth synthetic datasets with exact/near matches, duplicate references, grouped payouts, partial payments, one-to-many, many-to-many, fee/net/gross, multi-currency, missing identifiers and date/FX edge cases.
3. Add clean negative controls and injected failure cases; repeat with fixed random seeds.
4. Compare precision, recall, false-positive/false-negative rates, ambiguity/abstention, allocation conservation, deterministic replay, latency and peak memory.
5. Reconcile every result back to source rows and ensure unknown evidence never becomes a match.
6. Reproduce upstream tests and inspect exact dependency licenses/SBOM and security advisories.
7. Decide between no adoption, a separate versioned Go worker, or a small path-scoped adaptation.

## Final preliminary decision

**PILOT for benchmark only.** Do not copy code or add a runtime dependency yet. Reconify currently warrants the first reconciliation-engine bake-off, but it has not passed InvoiceGuard's domain, security, license-closure, performance or integration gates.

**Evidence limitation:** This was a read-only GitHub source inspection. No build, upstream tests, security scanner, license scanner, SBOM, benchmark or InvoiceGuard integration was run.
