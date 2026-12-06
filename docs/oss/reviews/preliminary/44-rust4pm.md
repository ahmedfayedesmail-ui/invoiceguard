# Preliminary Component Review — Rust4PM / process_mining (#44)

**Review status:** PRELIMINARY — read-only source, manifest, CI and security-policy inspection. No source copied, Cargo package installed, code built, upstream tests run, benchmark executed or customer data processed.  
**Review date:** 2026-12-06  
**Reviewed upstream ref:** `main` at immutable commit `ae6c7c90db8d6d1ba606c1872b672431a6c0f061` (2026-12-02).

## A. Identity

- Candidate ID: 44
- Project: Rust4PM; core crate `process_mining`
- Canonical upstream: https://github.com/aarkue/rust4pm
- Root and core-crate declared license: dual-licensed `MIT OR Apache-2.0`; both `LICENSE-MIT` and `LICENSE-APACHE` exist at root and in the core crate/subcrates.
- Core package version at reviewed ref: `process_mining@0.7.1`.
- Runtime/toolchain contract: Rust edition 2021, declared MSRV Rust 1.89. Optional `extraction-dbcon-postgres` requires Rust 1.94 and optional Polars `dataframes` requires Rust 1.95; do not assume all-features works at MSRV.
- Inspected paths:
  - root `Cargo.toml`, `Cargo.lock`, `LICENSE-MIT`, `LICENSE-APACHE`, `deny.toml`, `README.md`;
  - `process_mining/Cargo.toml`, `README.md`, `LICENSE-MIT`, `LICENSE-APACHE`;
  - `.github/workflows/checks.yml`, `.github/workflows/test.windows.yml`;
  - XES streaming importer `process_mining/src/core/event_data/case_centric/xes/stream_xes.rs` and `import_xes.rs`;
  - event-log model `process_mining/src/core/event_data/case_centric/event_log_struct.rs`;
  - OCEL bundle importer `process_mining/src/core/event_data/object_centric/ocel_bundle/import.rs`;
  - alignment search `process_mining/src/conformance/case_centric/alignments/mod.rs`;
  - memory-limit regression tests `process_mining/tests/alignment_memory.rs`.

## B. Proposed use

- Acquisition path under consideration: **DEPEND / ADAPT behind a narrow Rust worker**, after a reproducible benchmark. No integration is approved.
- Capabilities relevant to InvoiceGuard:
  - XES case-centric event logs;
  - OCEL 2.0 JSON/XML/SQLite/DuckDB and an OCEL bundle format;
  - Directly-Follows Graphs, Alpha and Inductive Miner discovery;
  - Petri nets, object-centric Petri nets and OC-DECLARE;
  - conformance alignments, fitness, escaping-edges precision and optional token-based replay;
  - event/object statistics and relational extraction blueprints from SQLite/CSV/Parquet/PostgreSQL/DuckDB.
- This is materially more complete than a CSV-only process-mining library and is actively maintained. It is an attractive independent benchmark comparator for InvoiceGuard's current WITNESS-derived engine.
- Recommended first use: synthetic, ground-truth-controlled benchmark only. Compare identical event logs and injected anomalies across Rust4PM and WITNESS for discovery quality, conformance precision/recall, variant coverage, runtime, memory, cancellation and deterministic output.
- If the benchmark demonstrates a worthwhile advantage, prefer a dedicated, low-privilege Rust CLI/worker or an explicitly bounded WASM build rather than embedding all optional database connectors into the main Node process.
- Keep financial decisions outside the process miner. The engine can describe observed event behaviour and deviations; it cannot establish that an invoice is paid, that a seller committed fraud, that a tax treatment is correct, or that a source record is authentic.
- Feature selection must be deliberate. The crate's default feature is `visualization`; use `default-features = false` for a service worker and enable only features demonstrated by the benchmark. Avoid optional Polars, DuckDB, PostgreSQL, SQLite and Parquet dependencies unless a specific approved ingestion path needs them.

## C. License and provenance

- The upstream README and `process_mining/Cargo.toml` both declare dual license `MIT OR Apache-2.0`. Both license texts exist at repository root and in the core crate/subcrates.
- The SPDX expression lets the recipient choose either MIT or Apache-2.0 for the relevant crate, subject to the chosen license's conditions. Retain the applicable license text, copyright notices and any required Apache NOTICE/attribution material. Apache-2.0 includes its contributor patent grant and termination provisions; MIT has no separate express patent grant. Neither license grants trademark rights.
- The repository is a Cargo workspace with `macros_process_mining`, `process_mining` and `r4pm`; inspect all three packages' manifests, licenses and actual redistribution boundary before selecting a binary or crate.
- The core crate has a relatively broad optional feature set: `duckdb`, `rusqlite`, `polars`, `parquet`, `zip`, `dbcon`, `graphlay`, and others. A minimal no-default-features build has a substantially different dependency closure from the full feature set.
- Upstream `deny.toml` contains a cargo-deny license allowlist (including MIT, Apache-2.0, BSD-2/3, Unicode-3.0, Zlib, Unlicense, ISC, etc.), which is a useful supply-chain control. However, cargo-deny was not executed during this review; the policy file itself is not an SBOM and does not prove that every resolved dependency is acceptable to InvoiceGuard.
- The inspected `deny.toml` also contains explicit advisory suppressions, including zip-related advisories, unmaintained `paste`, `chrono` and `chrono-tz`. Each has an upstream rationale, but every suppression must be independently checked against the exact selected dependency graph and current RustSec database before adoption.
- No independent per-file license scan, full resolved dependency SBOM, binary notice audit, source archive checksum validation or third-party attribution review was performed.
- Rights status: **ROOT/CORE LICENSE APPEARS PERMISSIVE; COMPLETE DEPENDENCY AND ARTIFACT CLOSURE NOT CLEARED**.

## D. Security and maintenance

- Repository active at review date; the inspected main commit is dated 2026-12-02.
- XES handling uses a streaming XML reader and documents a maximum nested attribute depth of 128 to avoid stack overflow from recursive attribute handling. The higher-level import converts the trace stream into a complete `Vec<Trace>`, so the full event log remains in memory after parsing; streaming parser internals do not mean bounded total log size.
- Alignment search exposes explicit `max_states` and `max_memory_mib` controls. Its default memory budget is 6 GiB across concurrent alignment searches, so a product worker must override this with an application-specific budget and concurrency policy. The included regression tests measure heap peaks and exercise memory exhaustion/retry.
- OCEL bundle ZIP import rejects paths that escape the extraction directory via `enclosed_name()`, extracts entries in bounded streaming chunks, and limits each entry to 4 GiB and total uncompressed payload to 16 GiB. Those limits are still far too generous for a multi-tenant SaaS import worker and should be reduced at the adapter/service boundary.
- The Windows CI workflow downloads test datasets from an external RWTH Sciebo share before running build/tests. No customer data was used by this review. For reproducible InvoiceGuard pilots, pin and checksum rights-cleared benchmark datasets rather than relying on a mutable external share.
- The crate's optional native backends (DuckDB, SQLite, Polars/Parquet, Postgres) have their own native-code, parser, query and network surface. Keep them out of the first benchmark unless explicitly needed.
- No CVE/advisory scan, fuzzing, malicious XES/OCEL/ZIP test, binary inspection or runtime sandbox test was performed.
- Required production boundary: separate low-privilege process/container; input-size/event/case/object limits; memory/CPU/time limits; no credentials; deny-by-default egress; read-only source staging; strict optional-feature allowlist; explicit cancellation; deterministic error/abstention; and no mutation of InvoiceGuard state.
- Before any adoption, run cargo-deny on the exact chosen feature graph, review every ignored advisory and lockfile change, scan the produced binary/SBOM, and run independent Rust-worker threat testing.

## E. Engineering validation

- Core language: Rust. The crate is not a direct Node.js package. A Rust worker/CLI, WASM boundary or maintained binding would be needed to connect it to the Node.js 22 application.
- Windows support: upstream has a Windows GitHub Actions job that builds and runs tests on Windows with the stable Rust toolchain. The CI fetches test data externally. This is positive platform evidence, not a local Windows 11 / InvoiceGuard build reproduction.
- MSRV: core declares Rust 1.89; optional PostgreSQL and Polars feature groups need Rust 1.94/1.95 respectively.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- No cargo install, code generation, binary launch or customer-data processing performed.
- Proposed benchmark:
  1. Freeze a truth-controlled synthetic XES + OCEL2 corpus with case/object identity, timestamp ordering, lifecycle semantics and incomplete/duplicate records.
  2. Compare WITNESS vs Rust4PM for Inductive Miner/DFG discovery and Petri-net/OC-DECLARE conformance.
  3. Include long-tail variants, missing/extra events, rework, object fan-out, overlapping cases, time-zone changes, out-of-order timestamps and very large traces.
  4. Measure precision/recall, false positives/negatives, abstention, fitness calibration, memory, wall time, CPU, scaling, cancellation and repeatability.
  5. Preserve exact source commit, feature flags, Rust compiler, lockfile, dataset generator/seed and raw outputs.
- No customer validation or production result is claimed.

## F. Decision

- Gate state: **TECHNICAL-REVIEW / HIGH-VALUE SYNTHETIC BENCHMARK CANDIDATE; NOT APPROVED FOR INTEGRATION**.
- Decision: prioritize a head-to-head synthetic process-mining benchmark against WITNESS. Do not copy source code or add the crate to the InvoiceGuard runtime yet.
- Rationale: active upstream, dual permissive core license, rich case/object-centric process-mining capability, explicit alignment memory controls, Windows CI and modular optional features make it the strongest process-mining comparison candidate inspected so far.
- Blockers: Rust worker architecture and Node 22 boundary unproven; full dependency/feature/license closure incomplete; advisory suppressions need review; no reproducible local build, security scan or InvoiceGuard benchmark exists.
- Pass condition: measurable improvement in process discovery/conformance without increasing false alerts or weakening evidence boundaries, with a small pinned feature set, reproducible worker build, acceptable resource usage and independent security/license review.
- No source copied, no package installed, no real customer data processed and no production integration.
