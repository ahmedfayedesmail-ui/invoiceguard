# Preliminary Component Review — ExcelJS (#40)

**Review status:** PRELIMINARY — read-only source/package/CI inspection. No package installed, workbook parsed, source copied, upstream tests run or InvoiceGuard benchmark executed.  
**Review date:** 2026-12-06  
**Reviewed upstream ref:** `master` at `5bed18b45e824f409b08456b59b87430ded023ab`.

## A. Identity

- Candidate ID: 40
- Project: ExcelJS
- Canonical upstream: https://github.com/exceljs/exceljs
- Root license: MIT.
- Inspected paths: `LICENSE`, `package.json`, `.github/workflows/tests.yml`, `lib/xlsx/xlsx.js`, `lib/stream/xlsx/workbook-reader.js`, `lib/xlsx/xform/sheet/worksheet-xform.js`, `lib/xlsx/xform/sheet/cell-xform.js`, `lib/doc/cell.js`.
- Latest GitHub release returned by the repository endpoint: `v4.4.0`, published 2023-10-19.
- Inspected master commit: 2024-01-12. Repository metadata reports a later push timestamp (2025-01-21), but no newer master source commit was returned by the pinned-branch query. Treat maintenance recency as uncertain and require a fresh upstream review before adoption.
- Package version at the inspected ref: `exceljs@4.4.0`.
- Intended capability: read/write XLSX workbooks and CSV data in Node.js, preserving workbook structures and cell data types.

## B. Proposed use

- Potential acquisition path: **DEPEND / ADAPT behind an isolated import adapter**, but currently DEFERRED pending maintenance and security gates.
- Intended InvoiceGuard use:
  - read seller/bank/accounting XLSX exports;
  - preserve worksheet names, cell addresses, raw values, styles/number formats and formula metadata;
  - normalize rows into InvoiceGuard-owned typed records with row/cell provenance;
  - support an XLSX-vs-CSV ingestion bake-off.
- Existing overlap: InvoiceGuard has CSV ingestion and an emerging source-envelope contract, but does not yet have a fully validated XLSX ingestion route.
- Important boundary: ExcelJS is a workbook parser/serializer, not an accounting parser. It does not decide whether a cell represents money, a date, a VAT rate or an invoice reference.
- Numeric cells may already have lost leading zeros or exact decimal representation at spreadsheet-authoring time. Keep the original workbook bytes and raw cell metadata; do not use JavaScript floating-point values as authoritative financial amounts.
- The inspected formula model stores formula text and a cached `result`. No calculation engine was found in the inspected paths. Treat cached formula results as untrusted/stale inputs, not as recalculated or authoritative amounts.
- Expected benefit: avoid creating a complex XLSX parser from scratch if the library can be safely maintained and isolated. Benefit is not yet measured.

## C. License and provenance

- Root `LICENSE` is MIT, copyright Guyon Roche (2014-2019).
- `package.json` declares MIT and package version 4.4.0. MIT permits commercial use, modification and distribution subject to retaining the copyright/permission notice and disclaimer.
- No separate express patent grant is included in the inspected MIT text; trademark rights are not granted.
- Runtime package dependencies include `archiver`, `dayjs`, `fast-csv`, `jszip`, `readable-stream`, `saxes`, `tmp`, `unzipper` and `uuid`. No transitive dependency closure, SBOM, license scan, file-level notice audit or subdependency vulnerability scan was performed.
- No package lock/dependency resolution was reviewed as the actual production install. Exact resolved versions must be pinned and scanned before any pilot.
- The npm package files list includes `LICENSE`; preserve the MIT license and all applicable transitive dependency notices in any redistribution.
- Rights status: **ROOT LICENSE PERMISSIVE; DEPENDENCY/NOTICE CLOSURE NOT CLEARED**.

## D. Security and maintenance

- The latest release inspected is from 2023; the pinned master commit is from 2024-01-12. Current security maintenance and response cadence are not established by this review.
- The CI matrix at the inspected ref tests Node 10.x through 20.x (plus Windows/macOS/Linux); it does not test Node 22. The package's broad `engines.node >=8.3.0` declaration is not proof of Node 22 compatibility.
- The non-streaming `xlsx.readFile()` path reads the archive through JSZip. The streaming reader uses `unzipper`, but streaming by itself is not a resource-safety boundary.
- The inspected worksheet transformer accepts optional `maxRows` and `maxCols` options; the defaults are not safe limits. No comprehensive decompressed-byte, ZIP-entry-count, compression-ratio, worksheet-count, shared-string-size or total-memory budget was established in this review.
- XLSX is a ZIP/XML container. Treat workbooks from customers and third parties as untrusted. Malformed archives, high compression ratios, huge shared-string tables, excessive worksheet dimensions, XML complexity, images and embedded media can cause high memory/CPU/temp-disk use.
- Required containment before any pilot:
  - low-privilege worker process/container, not the main API process;
  - strict compressed file size and decompressed byte limits;
  - ZIP entry count and compression-ratio bounds;
  - worksheet/row/column/cell/shared-string/embedded-media ceilings;
  - hard memory/CPU/wall-time limits and cancellation;
  - no macros/VBA execution (do not assume parser behavior equals safe macro policy);
  - no remote links, external workbook references or untrusted external resource loading;
  - read-only source file, temporary workspace and deterministic cleanup;
  - pinned package/dependency versions with a patch owner.
- No CVE/advisory sweep, malicious workbook test, ZIP-bomb test, parser fuzzing or runtime sandbox test was executed.

## E. Engineering validation

- Runtime: JavaScript/CommonJS package with TypeScript declaration files. Declares Node >=8.3.0; Node 22 LTS not tested in the inspected upstream CI.
- API capabilities: non-streaming workbook API and streaming reader. The stream reader uses an unzipper pipeline; standard reader path uses JSZip.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- Formula semantics: inspected `FormulaValue` preserves formula text and a cached result; there is no recalculation proof. Any cached result must be treated as unverified.
- Required benchmark: representative Spanish/EU bank statements, supplier ledgers, invoice registers and accounting workbooks; include multiple sheets, hidden rows/columns, merged cells, formulas, cached formula values, date serials, currencies, numeric IDs with leading zeros, locale number formats, blank rows, malformed styles, huge shared strings, compressed archives and external relationships.
- Measure exact value preservation, row/cell source locator fidelity, rejection behavior, memory/RSS, time, temp disk, cancellation, reproducibility and compatibility with Node 22 on Windows 11.
- No financial state mutation, customer data or external service was involved.

## F. Decision

- Gate state: **DEFERRED**.
- Decision: do not adopt ExcelJS 4.4.0 in the current InvoiceGuard branch or production path yet.
- Rationale: it is directly relevant to XLSX ingestion and MIT-licensed, but the reviewed upstream release/commit and CI are dated, the upstream CI stops at Node 20, the dependency graph has not been cleared and the parser needs strong ZIP/XML/resource isolation for untrusted financial files.
- Revisit if a maintained release/fork demonstrates current security response, Node 22/Windows 11 compatibility, complete SBOM/license closure and safe resource-bounded parsing.
- No code copied, no package installed, no customer workbook opened and no production change.
