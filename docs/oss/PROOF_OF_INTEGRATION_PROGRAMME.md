# InvoiceGuard — Open-Source Proof-of-Integration Programme

**Source:** *InvoiceGuard Open-Source Codebase Discovery & Reuse Map* (research cut-off 2026-12-06).  
**Purpose:** Turn the 76-entry catalogue into evidence-backed adoption decisions.  
**Status:** Plan only. No candidate is approved for copying by virtue of appearing in the source report.

## 1. Execution rules

1. Follow `OPEN_SOURCE_ACQUISITION_POLICY.md` and complete a `COMPONENT_REVIEW_TEMPLATE.md` record for every candidate.
2. Candidate-level work starts with repository identity, exact immutable commit/tag, exact file paths, licenses/notices, dependencies, assets, model/data terms and build/test reproducibility.
3. A repository-level license badge or report label is a discovery hint, not file-level permission.
4. No customer data. Start with deterministic synthetic fixtures and datasets whose terms permit the exact intended use.
5. No external model/API transmission unless explicitly authorized. Disable optional LLM/network features by default.
6. Third-party output is advisory unless InvoiceGuard's own evidence contract and deterministic oracle authorizes a financial state.
7. Do not add a framework/service because it is fashionable. Each pilot must have a baseline, acceptance criteria, cost/operations assessment and removal path.
8. All work remains on isolated branches/PRs. No direct main writes, merge, production deploy, marketplace action or production data access.

## 2. Prioritized proof sequence

### P0 — Reconciliation engine bake-off

**Candidates:** Reconify (#1), tiedout (#2), OpenRecon (#3), InvoiceGuard current engine. Keep opensyndicate/reconcile (#15) as a secondary baseline and ReconForge ERP (#11) as domain-fixture research.

**Objective:** Decide whether any candidate materially improves matching quality, throughput or exception evidence without weakening financial invariants.

**Dataset design:** Generate paired, ground-truth-controlled synthetic datasets. Include:
- exact amount and date matches;
- tolerance and settlement timing;
- mixed transaction and settlement currencies;
- explicit FX rate, source and effective date;
- fees and net/gross settlement;
- partial payments and grouped payouts;
- duplicate and near-duplicate records;
- reversals, refunds and chargebacks;
- missing, blank, malformed and reordered identifiers;
- ambiguous/fuzzy names;
- one-to-many and many-to-one allocations;
- unmatched and out-of-scope records.

**Metrics:** Precision, recall, false-positive rate, false-negative rate, abstention/review rate, allocation conservation, determinism, explainability, memory, runtime and failure recovery. Run repeated randomized seeds. Retain exact input/output fixtures and tool versions.

**Non-negotiable:** Every currency/amount remains exact; sums conserve value; ambiguous matches abstain; no engine can promote a candidate to ACCEPTED or release a HOLD.

**Decision:** Select the smallest useful matching component or keep the InvoiceGuard engine. A benchmark win does not itself approve code reuse.

### P0 — Document extraction bake-off

**Candidates:** Docling (#17), PaddleOCR (#18), invoice2data (#19), Apache Tika (#21); pypdf (#24) and PDF.js (#20) are supporting PDF tools, not equivalent semantic extractors.

**Objective:** Prove field-level invoice extraction quality, abstention and source traceability across digital and scanned documents.

**Corpus:** Rights-cleared, multilingual documents or synthetic invoices. Separate digital PDF, scanned PDF, mixed page, image, Office and malformed/untrusted inputs. Keep language, country, issuer and document type stratified.

**Metrics:** Field-level precision/recall/exact match for issuer, tax IDs, dates, currency, totals, tax breakdowns, line items and references; table structure; page and bounding-box provenance; confidence calibration; abstention; human correction rate; latency, memory and CPU/GPU requirements.

**Required safety:** Review model cards, model weights, fonts, OCR engines and dependencies separately from repository code. Run parsers in a resource-limited worker with file-size/page-count/time limits. Test malformed archives, decompression bombs, embedded scripts and parser crashes. Preserve original bytes and never replace source evidence with extracted output.

**Decision:** Choose per-document-type routes only if measured accuracy beats the current parser. Never let extraction confidence alone establish financial truth.

### P0 — Data intake, profiling and quality foundation

**Candidates:** DuckDB (#31), Frictionless Python (#33), dlt (#34), Polars (#32), with Meltano (#35) as a connector-orchestration study.

**Objective:** Improve large-file ingestion, schema discovery, profiling, repeatability and explainable rejection without silently changing values.

**Acceptance:** Define a canonical input schema; exact money representation; currency and date/timezone rules; raw-source retention; row-level rejection reasons; parser and mapping version; replayability; deterministic outputs. Test schema drift, missing headers, duplicate columns, encoding, invalid dates, numeric identifiers, empty strings and large files.

**Benchmark:** DuckDB vs Polars vs current pipeline on identical files and hardware. Include load, normalization, joins, grouping, peak memory, cancellation and partial failure.

**Boundary:** DuckDB is analytical SQL, not a concurrent OLTP ledger. Frictionless validates structure and quality, not accounting correctness. dlt connectors need per-connector review and explicit credential/data-flow controls.

### P0 — XLSX support

**Candidate:** ExcelJS (#40), compared with the current/proposed in-house reader.

**Tests:** Formulas and cached values; styles and numeric IDs; date serials; currency formats; hidden sheets/rows/columns; merged cells; external links; macros; malformed ZIP/XML; zip bombs; duplicate sheet names; sparse worksheets; 100k+ rows; memory ceilings; cancellation.

**Rule:** Do not calculate authoritative financial values from formulas without a defined calculation engine, version and provenance. Preserve raw cell values and types.

### P1 — Process intelligence engine comparison

**Candidates:** PM4JS (#43), Rust4PM (#44), InvoiceGuard's existing custom engine; FlowMiner (#47), FlowLens (#48), Minera (#49), PyOD (#50) and Dedupe (#51) are research/secondary candidates. PM4Py (#45) and Apromore (#46) remain on hold under the stated policy.

**Objective:** Validate process discovery, conformance, duration, variant and anomaly behavior on identical truth-controlled event logs.

**Freeze before comparison:** Event ordering, case/object identity, lifecycle semantics, timezone interpretation, start/end semantics, wait-time definition, rework handling, missing events and baseline population.

**Test design:** Paired clean and injected datasets. Inject anomalies only after generating the base data. Vary event-log size, anomaly prevalence, magnitude, long-tail shape, group size, rework, missingness and noise. Repeat across fixed random seeds. Include negative controls with no injected anomaly.

**Metrics:** Precision/recall, false positives/negatives, calibration, stability, runtime and memory. Record every seed and ground-truth label. An engine that misses realistic long-tail groups is not ready for user-facing claims even if it matches another engine's process structure.

**Authority:** Anomaly scores are review signals, not fraud evidence or proof of causality. Keep separate labels for observed, inferred and confirmed.

### P1 — Workflow and case management

**Candidates:** Temporal (#52) vs Flowable (#53); Camunda 8 (#54) remains a mixed-license hold/study item.

**Use case:** One end-to-end invoice exception from ingestion → evidence collection → human review/approval → retry/escalation → resolution/closure → follow-up and outcome measurement.

**Compare:** Runtime and deployment footprint, durable retries, timeouts, idempotency, compensation, operator experience, audit/event semantics, multi-tenant boundaries, observability and recovery after worker/database/provider interruption.

**Important:** Workflow history is not automatically InvoiceGuard's canonical audit evidence. The InvoiceGuard evidence model remains authoritative.

### P1 — Identity and authorization

**Candidates:** Keycloak (#58), OPA (#55), Casbin (#56), OpenFGA (#57).

**Design first:** Model tenants, users, teams, accountant/client relationships, seller accounts, documents, cases, roles, delegated access, segregation of duties and cross-tenant isolation. Authentication, authorization and policy evaluation are distinct responsibilities.

**Compare:** Keycloak only if user accounts, SSO or external identity are actually required; OPA vs Casbin vs OpenFGA for policy/authorization. Avoid running multiple overlapping authorization engines.

**Tests:** Fail-closed defaults, tenant-isolation adversarial tests, object-level access checks, role changes, revoked grants, stale relationship tuples and audit of policy decisions.

### P1 — Evidence, lineage and operational observability

**Candidates:** OpenLineage (#59) + Marquez (#60); OpenTelemetry Collector (#61) and Fluent Bit (#62); immudb (#65) and Rekor (#66) are study candidates.

**Objective:** Join source import → parser/OCR → normalization → rule execution → finding → reviewer action → generated report with immutable identifiers and reproducible versions.

**Keep distinct:**
- lineage metadata describes processing relationships;
- telemetry helps operate services;
- an immutable evidence chain protects evidence integrity;
- source authentication requires separate trust anchors.

OpenLineage is not an evidence vault. A telemetry collector is not an immutable audit archive. immudb/Rekor are not turnkey financial-evidence systems. Redact logs and telemetry.

### P2 — UI, BI, spreadsheets, search and localization

**Candidates:** ECharts (#67), TanStack Table (#68), AG Grid Community (#69), FortuneSheet (#70), Superset (#71), Meilisearch (#72), i18next (#73).

**Tests:** One complete user workflow at desktop and mobile. Include large invoice registers, case queues, sorting/filtering/pagination, totals, chart exports, keyboard accessibility, localization, RTL, number/date formats, permission filtering and error/empty/loading states.

**Boundaries:** Chart components do not supply a BI model. Data grids do not own financial totals or access control. Meilisearch's repository has mixed-license boundaries; Superset has a large separate deployment/security surface. Keep InvoiceGuard-owned UI and canonical data model.

### P2 — Engineering quality and test infrastructure

**Candidates:** Vitest (#74) and Playwright (#75).

**Objective:** Add deterministic contract/unit tests and browser-level workflows for permissions, responsive behavior, accessibility and visual regression where useful.

**Guardrail:** Avoid replacing a stable test runner without demonstrated value. Pin browser binaries and account for their build/CI footprint. Never weaken assertions to make a comparison pass.

### P2 — Public process-mining datasets

**Candidate:** BPI Process Mining datasets (#76).

Review every dataset record separately for license, permitted commercial use, personal data, sensitive fields and redistribution restrictions. Use only a record with explicit rights for the intended use. Synthetic controlled fixtures remain the default until dataset-level terms are proven.

## 3. Global architecture to preserve

Keep one InvoiceGuard-owned canonical domain and evidence model. External components attach through narrow adapters/workers:

| Boundary | Contract |
|---|---|
| Source connectors | Provider adapter → immutable raw file/API payload → tenant-scoped import job |
| Document processing | PDF/XLSX/OCR/extraction worker → normalized invoice/document with source coordinates and extraction confidence |
| Data quality | Schema/type checks, control totals, currency/date validation and rejected-row report; unknown never becomes zero |
| Financial layer | Exact minor units/Decimal; separate transaction and settlement currencies; FX rate source/date; fees, allocations and journal invariants |
| Process intelligence | Canonical case/event model with explicit timestamp, lifecycle and wait semantics; engine adapter |
| Evidence/lineage | Source hash + row/page coordinates + parser/model/rule versions + computation record + reviewer/action events |
| Workflow/cases | Durable workflow engine behind InvoiceGuard-owned case API; actions, owners, approvals and outcomes linked to finding IDs |
| Security | One coherent identity/authorization design enforced server-side at every API/data boundary |
| User experience | InvoiceGuard-owned UI; reuse appropriate table/chart/PDF/i18n components; Simple and Advanced modes over the same capabilities |

Keep source files immutable; normalize once; ensure every result traces back to source rows and rule/model versions.

## 4. Cross-cutting no-go conditions

- No single discovered project supplies InvoiceGuard end-to-end. Product differentiation remains in integration, financial interpretation, evidence and customer workflows.
- Do not choose a reconciliation engine until allocation conservation, currencies, fees, reversals, timing, duplicates, partial payments and adversarial cases are proven.
- Do not choose a document extractor based on generic benchmark scores; measure field-by-field on the intended invoice corpus.
- Process-mining library parity does not establish detector correctness; long-tail and concentration failure modes require independent ground truth.
- Full accounting applications can be useful workflow references but are often too broad or license-restricted to embed.
- Do not assume Airbyte, Camunda 8, Meilisearch, AG Grid Enterprise or Loki/Tempo are blanket permissive dependencies.
- Public event logs and benchmark invoices need dataset-level legal/privacy checks.
- No savings, recovery or fraud claim may be inferred from affected value or anomaly scores without a valid financial oracle.

## 5. Deliverables required from each pilot

Each completed pilot produces:
1. completed component review record;
2. exact upstream commit and file-level provenance;
3. license/NOTICE and transitive dependency findings;
4. SBOM and vulnerability scan evidence;
5. build/test reproduction notes;
6. InvoiceGuard adapter and contract tests, if adoption proceeds;
7. baseline-versus-candidate benchmark with seeds, environment and raw results;
8. adversarial, malformed-input and failure-mode evidence;
9. data-flow/privacy and operational-cost assessment;
10. decision: APPROVED, INTEGRATED, VERIFIED, REJECTED or DEFERRED, with rationale.

## 6. Final programme acceptance

The 76-candidate research map is transcribed into `CANDIDATE_CATALOGUE_2026-12-06.json`. That transcription is not a current independent re-verification. Each entry therefore starts with `currentGate=UNASSESSED` and `approval=NOT_APPROVED_FOR_COPYING_OR_PRODUCT_INTEGRATION`.

The programme is complete only when all 76 have candidate-level rights, security, dependency and technical decisions, and every adopted candidate has reproducible tests/benchmarks, provenance, SBOM, notices and an integration review. Do not report percentages as complete unless backed by the records.
