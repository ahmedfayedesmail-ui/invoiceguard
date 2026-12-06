# Preliminary Component Review — DuckDB (#31)

**Review status:** PRELIMINARY — repository, Node client and security-document inspection only. No package installed, binary executed, upstream tests run, customer file opened, or InvoiceGuard benchmark performed.  
**Review date:** 2026-12-06

## A. Identity

- Candidate ID: 31
- Project: DuckDB
- Core upstream: https://github.com/duckdb/duckdb
- Core reviewed commit: `c3285b74725adf478a95b17c43a17083cf0a1586`
- Core root license: MIT.
- Node client upstream: https://github.com/duckdb/duckdb-node-neo
- Node client reviewed commit: `850fb0fc4e242b4dd172a6d8f0073eeb6869f72a`
- Node package version at the inspected ref: `@duckdb/node-api` 2.0.1-r.1. The legacy `duckdb` package/repository explicitly marks the old Node bindings deprecated; do not select the old package.
- Inspected core paths: `LICENSE`, `README.md`, `SECURITY.md`, `extension/README.md`, `extension/ExtensionDistribution.md`.
- Inspected Node paths: `LICENSE`, `README.md`, `api/pkgs/@duckdb/node-api/package.json`, `api/pkgs/@duckdb/node-api/README.md`, `bindings/pkgs/@duckdb/node-bindings/package.json`, `bindings/pkgs/@duckdb/node-bindings-win32-x64/package.json`.
- Intended capability: in-process analytical SQL for local CSV/JSON/Parquet data profiling, schema checks, large-file grouping and deterministic joins.

## B. Proposed use

- Acquisition path under consideration: **PILOT / DEPEND**, only as an isolated, replaceable import-analysis worker. This is not approval to add a dependency or ship it.
- The new official Node client is the relevant path for InvoiceGuard's Node.js 22 ESM stack. The old `duckdb` Node package is deprecated in favour of `@duckdb/node-api`.
- The inspected new client is Promise-based, wraps released DuckDB binaries, depends on `@duckdb/node-bindings`, and publishes platform-specific bindings including Windows x64.
- Suggested scope:
  - schema discovery and column profiling before mapping confirmation;
  - large-file filtering, grouping, join and duplicate analysis over bounded local import data;
  - repeatable synthetic-data benchmarks against InvoiceGuard's current import pipeline.
- Not in scope:
  - invoice OCR or semantic field extraction;
  - financial truth, payment confirmation, reconciliation acceptance or ledger posting;
  - accepting user-supplied SQL, paths, extension names or arbitrary ATTACH targets;
  - remote file access, S3/HTTP connectors, or runtime extension installation.
- Monetary values must be loaded as exact integer minor-unit strings or explicit DECIMAL values under a confirmed currency precision. Never rely on automatic inference to decide currency, date locale, precision or an authoritative financial amount.
- Proposed isolation: a separate low-privilege worker process or container with an ephemeral per-import database, read-only input staging, an allowlisted file root, no credentials, no network egress, hard memory/CPU/wall-clock limits and controlled temporary storage. Do not embed native DuckDB processing of untrusted customer files inside the primary web process until threat containment is independently validated.
- Expected measurable benefit: lower memory/time and stronger profiling/joins for large exports while retaining row-level provenance and exact financial normalization.

## C. License and provenance

- DuckDB core root `LICENSE` at the pinned core commit is MIT, copyright Stichting DuckDB Foundation (2018-2026).
- The Node client repository root and the inspected `@duckdb/node-api`, `@duckdb/node-bindings`, and Windows x64 platform package metadata all declare MIT at the pinned Node-client commit.
- The old `duckdb-node` project is also MIT but is deprecated; its README says the 1.4.x line is its last planned release and that it will not be updated for 1.5.x. Do not use it for a new integration.
- The inspected Node API package depends on `@duckdb/node-bindings`; bindings depend on `detect-libc` and optional OS/CPU-specific binary packages. No full dependency SBOM or transitive license scan was performed.
- DuckDB core contains many `third_party/*/LICENSE` files. Their exact versions, notices, compiled inclusion and applicable obligations have not been inventoried here.
- Extensions are separate libraries. The inspected distribution documentation describes network-served extension registries; the extension guide distinguishes in-tree, managed out-of-tree and external out-of-tree extensions, with external extensions maintained and distributed by their own maintainers and not necessarily signed.
- No selected extension is required for the initial pilot. Keep runtime extension installation/loading disabled; review any future extension, binary and license separately.
- Binary provenance: the Node API README states that the package wraps released DuckDB binaries rather than rebuilding the engine. Pin package version, platform package and binary artifact digests; verify the actual installed artifacts before any approved deployment.
- Required root notices: preserve MIT license and copyright notices for any redistributed package/binary, plus notices for every included third-party component.
- Patent terms: MIT text inspected contains no separate express patent grant. Trademark rights are not granted.
- License scanner/version/date: not run.
- Rights status: **NOT CLEARED FOR PRODUCTION INTEGRATION**. Root and inspected Node package declarations are MIT, but dependency, compiled third-party and binary closure remains incomplete.

## D. Security and maintenance

- Both upstream repositories were active at the review date; inspected commits are dated 2026-12-05.
- DuckDB's own `SECURITY.md` is explicit that DuckDB is an embedded engine running with the host process's privileges and has no internal privilege boundary or notion of an untrusted user inside the engine.
- The same policy states that SQL can read/write local files, access the network, install/load extensions and consume unbounded CPU, memory and disk. File paths, table names, ATTACH targets and filters can also trigger file/network access.
- The security policy warns that crafted or corrupted data files may crash the process, allocate unbounded memory or read out of bounds. It says not to open data files from untrusted parties as if the format itself were a security boundary.
- Loading an extension executes native code in the host process; community extensions are third-party code and are not covered by the DuckDB core security policy.
- These constraints are material because InvoiceGuard accepts seller/customer financial exports. A parser crash or excessive resource use must not take down the main application or affect another tenant.
- Required containment: separate OS-level process/container/VM; deny-by-default egress; no secrets; no arbitrary SQL; fixed query templates and parameter binding; allowlisted paths; read-only source mounts; extensions disabled; no ATTACH of user-supplied database files; bounded concurrency; file/row/memory/CPU/wall-time limits; temporary-file cleanup; process restart after import; and patched, pinned binaries.
- No current CVE/advisory sweep, native binary scan, malicious-file test, sandbox bypass test or runtime threat test was completed.
- The security policy's scope statement does not treat malformed files that crash or exhaust resources as a DuckDB security vulnerability by default. InvoiceGuard must therefore supply its own containment and fail-safe behavior.

## E. Engineering validation

- Runtime interface: Node.js high-level Promise API over native C API bindings; core engine is C++.
- Platform: inspected Node README lists Windows x64, Linux x64/arm64 (glibc and musl) and macOS x64/arm64 packages. Confirm the exact target platform and runtime in CI before adoption.
- Node.js 22 compatibility: **not yet reproduced**. The inspected package manifest does not establish InvoiceGuard's exact runtime support by itself.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- No package was installed and no user/customer data was read.
- Required proof: compare current importer vs DuckDB on identical synthetic 10k / 100k / 1m row CSV, JSON and Parquet datasets; include decimal-comma exports, leading zero IDs, duplicate headers, bad dates, mixed currencies, null/blank rows, large integers, malformed/corrupted files, cancellation and per-tenant memory ceilings.
- Measure correctness (exact row preservation and dispositions), deterministic replay, memory, CPU, elapsed time, startup overhead and worker crash recovery. A speedup is not acceptable if it loses source rows or changes amounts/types silently.
- Existing financial invariants must remain owned by InvoiceGuard. DuckDB output is profiling/normalization input only.

## F. Decision

- Gate state: **TECHNICAL-REVIEW / PILOT CANDIDATE; NOT APPROVED FOR INTEGRATION**.
- Decision: prioritize a bounded proof-of-integration using the official `@duckdb/node-api`, not the deprecated `duckdb` package. Do not install it in the product branch until the native binary/dependency review and worker sandbox design are approved.
- Rationale: the capability is relevant to large seller/bank/accounting exports and aligns with the Node stack and Windows x64 target. However, DuckDB's explicit embedded-engine trust model makes same-process handling of customer files unsafe without OS-level isolation.
- Pass condition: demonstrable import/profiling benefit on truth-controlled synthetic data, exact value/row preservation, no default network/extension path, reproducible Node 22 build, approved binary/SBOM/license inventory, and an independent security review of the worker boundary.
- Revisit after the parser and source-envelope contracts have stable integration tests. No code copied, no package installed, no production data used.
