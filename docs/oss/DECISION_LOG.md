# Open-Source Intake Decision Log

**Purpose:** Preserve owner/context decisions separately from the 76-candidate research disposition labels.  
**Source register:** `CANDIDATE_CATALOGUE_2026-12-06.json`.  
**Rule:** A research label (PILOT / REUSE / STUDY / HOLD) is not owner approval or legal clearance.

## Known decisions and questions from prior project handoffs

| Candidate / topic | Current handling | Owner decision status | Notes |
|---|---|---|---|
| Keycloak (#58) | **DEFERRED / NOT IN CURRENT RUNTIME** | **OWNER DECISION PENDING** | Prior conversation questioned adopting it because the product does not currently require user accounts. Do not introduce Keycloak now. Reassess only if account, tenant, SSO or enterprise-identity requirements are approved. The PDF's reported REUSE label is a research disposition, not an adoption decision. |
| Grafana Loki (#63) | **HOLD / NO PRODUCT INTEGRATION** | **OWNER CONFIRMATION NOT RECORDED HERE** | The report identifies AGPL-3.0 as the default with some Apache-2.0 directories. Current policy does not permit blanket repository reuse. Do not copy until exact paths and license are reviewed; a separate service boundary is not an automatic workaround. |
| Grafana Tempo (#64) | **HOLD / NO PRODUCT INTEGRATION** | **OWNER CONFIRMATION NOT RECORDED HERE** | Same posture as Loki: default AGPL-3.0 with some Apache-2.0 directories. No copying or product integration pending exact review and a separate recorded owner/legal decision. |
| OASIS UBL (#27) | **STUDY / STANDARDS REFERENCE ONLY** | **OWNER DECISION NOT RECORDED HERE** | The source report explicitly says OASIS policy terms apply and this is not a blanket permissive code license. Verify specific schema/example redistribution terms before copying artifacts. |
| KoSIT | **NOT IN THE 76-ENTRY PDF CATALOGUE** | **SEPARATE CANDIDATE / DECISION PENDING** | This name appeared in an earlier project discussion, but it is not one of the 76 entries in the attached research report. Do not silently add it to the 76 count. Create a separately numbered supplemental record only after the agents verify the exact repository, scope, version, license and use case. |
| Germany / Peppol country-network packs | **ROADMAP / MODULAR RESEARCH ONLY** | **NO PRODUCT COMMITMENT RECORDED** | Not a standalone entry in the 76 list. Treat country/network support as optional versioned packs, not as global-core assumptions. |
| Formance Ledger (#9) | **DEFERRED / IDEAS-ONLY** | **NO OWNER ADOPTION DECISION REQUIRED FOR NON-ADOPTION** | Root MIT at pinned commit `100aca4c69f7250111f37fdd87d9309515ed95ea`; Go 1.27 distributed double-entry ledger with large dependency/service footprint. Useful accounting/idempotency concepts, but it would create a second financial authority. No code copied. See `reviews/preliminary/09-formance-ledger.md`. |
| TigerBeetle (#10) | **DEFERRED / IDEAS-ONLY** | **NO OWNER ADOPTION DECISION REQUIRED FOR NON-ADOPTION** | Root and inspected Go-client licenses Apache-2.0 at pinned commit `b5958419b082656de469499cc16f5cd2e3157033`; specialist strict-serializable OLTP transfer database, not an invoice reconciliation engine. No code copied. See `reviews/preliminary/10-tigerbeetle.md`. |
| DuckDB (#31) | **PILOT CANDIDATE / TECHNICAL-REVIEW** | **OWNER APPROVAL REQUIRED BEFORE DEPENDENCY OR PRODUCT INTEGRATION** | Core and inspected official Node API package declare MIT at pinned commits `c3285b74725adf478a95b17c43a17083cf0a1586` and `850fb0fc4e242b4dd172a6d8f0073eeb6869f72a`. Useful for large-file profiling/joins, but its own security policy says the embedded engine runs with host privileges and needs OS-level isolation for untrusted inputs. Use `@duckdb/node-api`, not deprecated `duckdb`; no package installed or code copied. See `reviews/preliminary/31-duckdb.md`. |
| Rust4PM / process_mining (#44) | **HIGH-PRIORITY PROCESS-MINING BENCHMARK / TECHNICAL-REVIEW** | **OWNER APPROVAL REQUIRED BEFORE WORKER OR PRODUCT INTEGRATION** | Upstream commit `ae6c7c90db8d6d1ba606c1872b672431a6c0f061`, core dual-licensed MIT OR Apache-2.0; XES/OCEL2, Inductive Miner, DFG, Petri-net alignment and explicit memory limits. Rust worker/Node 22 bridge, cargo-deny advisory suppressions and exact feature/dependency closure remain open. No code copied. See `reviews/preliminary/44-rust4pm.md`. |
| ExcelJS (#40) | **DEFERRED** | **NO OWNER ADOPTION DECISION REQUIRED FOR NON-ADOPTION** | Root MIT, but latest inspected release is v4.4.0 (2023-10-19), pinned master commit is 2024-01-12 and CI matrix stops at Node 20. Dependency closure, Node 22, ZIP/XML resource isolation and security scan are open. No package installed or code copied. See `reviews/preliminary/40-exceljs.md`. |
| PM4JS (#43) | **DEFERRED / STUDY-ONLY** | **NO OWNER ADOPTION DECISION REQUIRED FOR NON-ADOPTION** | Root BSD-3 at pinned commit `3eb7378dd5db8db72d7474454d69a455855b9e25`, but upstream declares CC BY-SA 2.5 heapq code used by its alignment implementation; package lock version 0.0.35 mismatches package 0.0.39 and security/dependency closure is incomplete. Benchmark-only on synthetic data; no code copied. See `reviews/preliminary/43-pm4js.md`. |

## Source report disposition labels

The catalogue preserves each report label exactly as researched:
- **PILOT** means run a bounded proof-of-integration and benchmark; it does not authorize merge.
- **REUSE** means a potentially useful focused building block; pin exact version and finish dependency/SBOM review.
- **STUDY** means architecture/reference candidate needing deeper review.
- **HOLD** means current licensing policy or known constraints make direct integration unsuitable.

At initial catalogue creation, every entry started with `currentGate=UNASSESSED`. Current gates now reflect the limited evidence recorded in preliminary review files: eight entries have reached `TECHNICAL-REVIEW` (#1–3, #17–19, #31 and #44), four entries are `DEFERRED` (#9, #10, #40 and #43), and the remaining 64 are `UNASSESSED`. No candidate is approved.

Every entry remains `approval=NOT_APPROVED_FOR_COPYING_OR_PRODUCT_INTEGRATION`. A `TECHNICAL-REVIEW` label means read-only preliminary source inspection only; it does not imply a reproduced build, passing upstream tests, dependency/SBOM closure, security approval, legal clearance or integration permission. The report's PILOT/REUSE labels are not owner approval.

## Historical inventory checkpoint

A prior owner handoff reported **58/76 decisions recorded, 13 open, and 5 requiring owner decisions**. That count is retained as historical context only. It is not reconciled against the 76-entry PDF, and does not mean 58 source paths have passed file-level license/security review.

## Owner-decision protocol

Escalate only when an answer changes:
- commercial rights or license acceptance;
- customer-data processing or external transmission;
- production or infrastructure spending;
- financial authority or customer-visible behavior;
- a product boundary or roadmap commitment.

Routine technical implementation, test design and evidence-backed candidate rejection remain with engineering reviewers.

## Change record

- 2026-12-06: initial policy branch created.
- 2026-12-06: catalogue transcribed from the 76-entry research report; owner decisions explicitly separated from report dispositions; Keycloak remains deferred pending the owner decision raised in prior discussion.
- 2026-12-06: added preliminary source reviews #4 (Docling) and #5 (PaddleOCR). Root code licenses are distinguished from model-weight, data, KIE-subproject and transitive-dependency terms. Neither candidate is approved for copying or product integration; no source or model assets were copied.
- 2026-12-06: added preliminary source review #6 (invoice2data). The review separates MIT core code from optional OCR/AI/cloud backends and bundled templates; no code, templates or fixtures are approved for reuse.

- 2026-12-06: recorded preliminary read-only reviews for Formance Ledger (#9) and TigerBeetle (#10) as DEFERRED / IDEAS-ONLY; neither is needed for the current InvoiceGuard scope and no source was copied.
- 2026-12-06: recorded DuckDB (#31) as a bounded isolated benchmark candidate after reviewing core and official Node API source. Node 22 compatibility, native binaries, dependency closure and OS-level isolation remain open; no package was installed or code copied.
- 2026-12-06: aligned catalogue gates with nine preliminary review records: seven TECHNICAL-REVIEW (#1–3, #17–19, #31), two DEFERRED (#9–10), and 67 UNASSESSED. All 76 remain NOT APPROVED for copying or integration.

- 2026-12-06: reviewed ExcelJS (#40) and deferred it pending current maintenance, Node 22 proof, dependency/security closure and bounded XLSX parsing; no package installed or code copied.
- 2026-12-06: reviewed PM4JS (#43) and deferred runtime adoption because its own third-party inventory identifies a CC BY-SA 2.5 alignment dependency and package-lock/package versions differ; retained as a possible synthetic benchmark comparator only, no source copied.

- 2026-12-06: added Rust4PM (#44) as a high-priority synthetic process-mining benchmark candidate after read-only review of its XES/OCEL2, discovery/conformance, memory-limit, feature and license design. No source copied; Cargo build, dependency/security verification and InvoiceGuard benchmark remain open.
