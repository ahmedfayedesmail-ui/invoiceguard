# Preliminary Component Review — PM4JS Core (#43)

**Review status:** PRELIMINARY — read-only source, package and declared-third-party-dependency inspection. No package installed, source copied, upstream tests run, event log processed or InvoiceGuard benchmark executed.  
**Review date:** 2026-12-06  
**Reviewed upstream ref:** `main` at `3eb7378dd5db8db72d7474454d69a455855b9e25` (2026-08-18).

## A. Identity

- Candidate ID: 43
- Project: PM4JS Core
- Canonical upstream: https://github.com/pm4js/pm4js-core
- Root license: BSD-3-Clause.
- Package version at reviewed ref: `pm4js@0.0.39`.
- Exact inspected paths:
  - `LICENSE`
  - `package.json`
  - `package-lock.json`
  - `README.md`
  - `README.THIRD_PARTY.md`
  - `init.js`
  - `pm4js/objects/log/importer/csv/importer.js`
  - `pm4js/objects/log/importer/xes/importer.js`
  - `pm4js/objects/ocel/importer/jsonocel/importer.js`
  - `pm4js/objects/ocel/importer/sqlite/importer.js`
  - `pm4js/algo/discovery/inductive/algorithm.js`
  - `pm4js/algo/conformance/alignments/dfg/algorithm.js`
- Intended capability: JavaScript process mining over event logs and object-centric event logs (OCEL), including process discovery, DFGs, Petri nets, process trees, conformance, alignments, temporal profiles, filtering and simulation.

## B. Proposed use

- Potential acquisition path: **STUDY / benchmark-only**, using synthetic and rights-cleared event logs in a separate test workspace. No product dependency or source vendoring is recommended.
- Candidate capabilities worth comparing:
  - Inductive Miner and DFG discovery;
  - Petri-net and DFG conformance/alignments;
  - token-based replay, log-skeleton and temporal-profile checks;
  - OCEL 1.0/2.0 import and transformation;
  - process-log statistics and filtering.
- Existing overlap: InvoiceGuard already has the WITNESS-derived Wave 1 process engine and InvoiceGuard-owned issue-projection adapter. The useful role for PM4JS is as an independent algorithmic comparator, not a second live process engine.
- Proposed benchmark boundary: create a pinned synthetic corpus with identical event ordering, case/object identities, lifecycle semantics, timezone semantics, missing events and injected anomalies. Compare discovery, conformance, fitness, runtime, memory, determinism and failure/abstention. No customer data.
- PM4JS outputs must remain advisory. Do not allow discovery/conformance output to assert financial truth, fraud, payment, invoice validity or seller wrongdoing.
- Do not load the complete `init.js` runtime into InvoiceGuard. It eagerly requires many algorithms and importers, exposes global objects and increases the dependency/attack surface. Benchmark only the minimal needed modules behind a disposable test adapter.

## C. License and provenance

- Root `LICENSE` is BSD-3-Clause, copyright Alessandro Berti (2021). BSD-3 requires retaining copyright/license/disclaimer and prohibits using copyright holder/contributor names to endorse derived products without prior written permission.
- Critical mixed-license finding: upstream `README.THIRD_PARTY.md` identifies `pm4js/algo/conformance/alignments/heapq.js` as adapted from a Stack Overflow answer and licensed **CC BY-SA 2.5**. This is a separate share-alike license and is not overridden by the root BSD-3 license. Do not copy or distribute that file or dependent alignment module as though it were BSD-3. A commercial product inclusion needs a separate legal compatibility decision; for this review, it is excluded.
- The same third-party inventory lists:
  - HumanizeDuration.js under The Unlicense;
  - intervaltree.js under Zlib;
  - numeric.js under MIT;
  - jsdom, xmldom, xmlserializer and Jest with separate declared MIT terms.
- The `README.THIRD_PARTY.md` calls itself a best-effort inventory and is subject to change; it is not a complete file-level SBOM.
- The inspected `package.json` declares `retus`, `xmldom`, `xmlserializer`, `sql.js` and Jest. It does not enumerate every third-party source file or every bundled browser library. The package lock root declares version **0.0.35**, while the reviewed `package.json` declares **0.0.39**; this mismatch undermines reproducible dependency provenance until reconciled.
- No recursive dependency license scan, bundled-file attribution audit, source-file provenance audit or SBOM was completed.
- Required notices: preserve BSD-3 root license and the separate notice/terms for each included third-party component if any component is ever redistributed.
- Rights status: **NOT CLEARED FOR PRODUCT INTEGRATION**. Root BSD-3 alone does not clear the CC BY-SA 2.5 alignment dependency or complete package closure.

## D. Security and maintenance

- Repository is active at review date; pinned main commit is dated 2026-08-18.
- Package metadata is old-style CommonJS with global registration; no Node engine range is declared in the inspected package manifest. Compatibility with Node.js 22 ESM has not been reproduced.
- The dependency inventory includes `xmldom@0.6.0`, `xmlserializer@0.6.1`, `sql.js@^1.8.0`, `retus@^1.1.2` and Jest 27.1.1. The lockfile is stale/mismatched with the current package version. No current CVE/advisory or transitive dependency scan was run.
- The CSV importer reads the entire string into an in-memory array and builds all traces in memory. It does not expose an input byte, row, event, case or memory limit in the inspected importer.
- The XES importer passes the complete XML string to a DOM parser and traverses the parsed document; no explicit input size, entity/DTD policy, node count or depth limit is visible in the inspected importer.
- OCEL JSON import uses `JSON.parse` on the entire payload. The SQLite OCEL importer constructs an in-memory SQL.js database and executes multiple full-table SELECTs. No explicit byte/row/query/memory cap is visible in the inspected importer.
- The eager `init.js` entry point loads many modules, including browser UI/visualization, CSV/XES/OCEL importers, Celonis wrappers and algorithms. Avoid enabling connectors or external integrations just because they are bundled.
- Required containment: synthetic-only sandbox for proof; maximum input bytes/events/cases/objects/attributes; process memory and time budgets; deny-by-default egress; no customer data; only minimal imports; safe XML parser configuration; no untrusted SQLite database loading outside an isolated process; monitor dependency updates and remove the package if not maintained.
- No static security scan, CVE scan, malicious-input testing, fuzzing or sandboxing test was completed.

## E. Engineering validation

- Runtime: JavaScript/CommonJS; browser and Node are declared in README. Node.js 22 compatibility not established.
- Package lock mismatch: package manifest 0.0.39 vs lock root 0.0.35.
- Upstream tests are declared as Jest, but were not run.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard benchmarks run: NO.
- The source exposes a broad algorithm set relevant to process discovery/conformance, but no correctness comparison was executed against WITNESS or InvoiceGuard.
- Required benchmark: pair every dataset with a ground-truth model and controlled anomalies; compare exact metrics and independently recompute fitness/precision/recall where possible. Include long-tail cases, incomplete logs, missing timestamps, duplicate events, object/case ambiguity and high fan-out.
- No financial state mutation, customer data or production operation.

## F. Decision

- Gate state: **DEFERRED / STUDY-ONLY**.
- Decision: do not add PM4JS as an InvoiceGuard runtime dependency and do not copy its source at this stage.
- It may be useful as an independently run algorithmic benchmark on synthetic data after the mixed-license and dependency closure is reviewed. Do not use the alignment module that depends on the CC BY-SA 2.5 `heapq.js` component unless legal clearance explicitly permits it.
- The best current approach is to compare a narrow subset of PM4JS discovery/conformance outputs with the existing WITNESS engine through fixtures, without importing the PM4JS package into product runtime.
- Revisit product use only after a current, reproducible package/lockfile, Node 22 proof, complete third-party license inventory, security scan and independent benchmark.
- No code copied, no package installed, no real customer data processed.
