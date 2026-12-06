# Agent Execution Handoff — 76-Project Open-Source Programme

**Source of truth:** `docs/oss/CANDIDATE_CATALOGUE_2026-12-06.json` (76 numbered entries), transcribed from the owner's PDF *InvoiceGuard Open-Source Codebase Discovery & Reuse Map* (research cut-off: 2026-12-06).  
**Working branch containing this handoff:** `research/oss-acquisition-governance-20261206`  
**Base:** `main` at `35bb98adcc4cb29d9e6ba105207c78e722c9d2e9` when this PR was opened. Verify current refs before branching.

## 1. Mission

Turn the 76-entry research shortlist into an evidence-backed acquisition and integration plan. The job is not to add libraries for the sake of count. Find the highest-value components that can lawfully, safely and measurably improve InvoiceGuard, then recommend reuse, adaptation, external service, clean-room implementation, defer or reject.

Work as two equal technical partners:
- Both agents get the full research catalogue, policy, integration boundaries and proof programme.
- Both agents challenge each other's technical and licensing conclusions.
- No agent acts as a passive executor or rubber-stamp reviewer.
- Share exact source commits, paths, findings, test results, license evidence and unresolved risks through repository artifacts/PRs, not chat summaries alone.

## 2. Source materials — read before work

1. `OPEN_SOURCE_ACQUISITION_POLICY.md`
2. `CANDIDATE_CATALOGUE_2026-12-06.json`
3. `CANDIDATE_CATALOGUE_2026-12-06.md`
4. `PROOF_OF_INTEGRATION_PROGRAMME.md`
5. `COMPONENT_REVIEW_TEMPLATE.md`
6. `INTEGRATION_BOUNDARIES.md`
7. `DECISION_LOG.md`

The source report says the research agent found 59 deduplicated candidates; follow-up primary-source checks and targeted searches expanded the curated catalogue to 76 distinct records. The PDF is a shortlist, not an exhaustive global repository census.

## 3. Work split (balanced, non-overlapping ownership)

### Agent A — finance/documents + workflow/identity/evidence (37 entries)

Own candidate IDs:
- **1–25:** reconciliation, ledgers, documents, invoices, PDF/OCR and e-invoicing.
- **52–62:** workflow/case, identity/authorization, lineage and telemetry.

Primary responsibilities:
- Reconciliation: test #1/#2/#3 against InvoiceGuard's current engine using ground-truth synthetic fixtures; retain #15 as a secondary baseline.
- Extraction: compare #17/#18/#19/#21; supporting PDF tools #20/#22/#24 are not semantic extractors.
- Rights check each candidate including exact files, dependencies, models/weights, fonts, fixtures, standards/schema and NOTICE requirements.
- Evaluate Temporal vs Flowable as a real invoice exception journey; workflow history is not automatically canonical evidence.
- Evaluate whether Keycloak is needed at all. Do not add user-account infrastructure without an approved product requirement.
- Compare OPA/Casbin/OpenFGA for one coherent authorization strategy; do not propose overlapping policy engines without a specific need.
- Keep OpenLineage/Marquez distinct from tamper-evident evidence storage; review telemetry redaction.

### Agent B — data/ETL + process intelligence + UI/tooling (39 entries)

Own candidate IDs:
- **26–51:** document archive/standards, data ingestion, data quality, databases and process intelligence.
- **63–76:** logging/tracing, UI/BI/search/localization/testing and datasets.

Primary responsibilities:
- Review DuckDB, Frictionless, dlt and Polars as an ingestion/data quality foundation; assess connector scope and operations.
- Test ExcelJS against the existing/proposed reader on difficult XLSX files.
- Compare PM4JS and Rust4PM to InvoiceGuard's current process engine with paired truth-controlled clean/injected datasets; investigate long-tail false negatives and group-concentration cases.
- Treat anomaly scores as review signals, not proof of fraud or causality.
- Review Loki/Tempo license paths carefully; don't treat isolated Apache directories as a blanket repository license.
- Evaluate chart/table/UI/localization/test candidates against one complete real UI journey, desktop and mobile.
- Treat BPI datasets as record-by-record rights/privacy reviews; do not bulk download or ingest blindly.

## 4. Mandatory review record for every candidate

Create one candidate review record under:
- Agent A: `docs/oss/reviews/agent-a/NN-short-name.md`
- Agent B: `docs/oss/reviews/agent-b/NN-short-name.md`

Use `COMPONENT_REVIEW_TEMPLATE.md`. Every record must include:
- canonical upstream URL, exact commit/tag, date and reviewer;
- exact candidate paths proposed for reuse and source blob hashes where available;
- root and path-level licenses, required notices, submodules, assets, generated code, models/datasets and transitive dependencies;
- package manifests/build/test commands, reproducibility, security advisories/CVEs, install scripts and network/telemetry behavior;
- runtime/platform/dependency fit, architecture and maintenance/bus-factor assessment;
- candidate's value relative to existing InvoiceGuard capability;
- benchmark plan/results, adversarial tests, resource profile and limitations;
- acquisition decision: VENDOR / ADAPT / DEPEND / SERVICE / CLEAN-ROOM / IDEAS-ONLY / REJECT / DEFER;
- gate state and precise rationale.

A README summary, repository license badge or passing upstream unit test is not a complete review.

## 5. Exact licensing rules

The owner's research report states the present InvoiceGuard policy excludes GPL, AGPL, LGPL, MPL, EUPL, BUSL and ELv2 unless the product owner explicitly reopens the decision after legal review.

Therefore:
- Keep these candidates on HOLD. Do not copy, link, vendor or enable them as product dependencies under the current policy.
- Do not evade license restrictions by cosmetically renaming code, translating it, splitting it into a service, or hiding its origin.
- No license means no copying permission.
- MIT/BSD/Apache are only in the preferred lane, not automatically approved. Review every selected path, dependency, notice, model, weight, data sample, font and asset.
- Do not infer rights from a single LICENSE at repo root when subdirectories or dependencies have different terms.
- Record commercial/SaaS use implications and seek qualified legal review where uncertain.

### WITNESS-derived material

WITNESS has a separate proprietary source-available license. The owner-permission record visible in previous project history is explicitly marked DRAFT / NOT ISSUED. No WITNESS source may be copied into InvoiceGuard until a valid, effective written permission covers the exact modules and third-party contributor rights are checked. Do not commit private permission drafts or confidential legal documents to this repository.

## 6. Integration architecture and safety

- Keep one InvoiceGuard-owned canonical domain and evidence model.
- External code runs behind narrow adapters/workers with versioned contracts.
- Cross-language components are acceptable where a measured benefit justifies runtime/deployment burden; do not translate source merely to hide origin.
- Preserve immutable raw source; every normalized value and finding must trace to source rows/pages and parser/model/rule versions.
- Exact money, currency, FX source/date, fees, allocation conservation, reversals and partial payments remain under InvoiceGuard-owned financial invariants.
- Third-party engines may produce advisory candidates. They must not set ACCEPTED/ISSUED, change marketplace-confirmed states, release HOLDs, issue/amend invoices or trigger marketplace writes.
- No customer financial data goes to external APIs, hosted models, telemetry or test infrastructure without explicit authorization. Use synthetic/rights-cleared fixtures.
- Never put secrets or customer data in commits, logs, fixtures, screenshots or PR comments.

## 7. Required proof for pilots

Follow `PROOF_OF_INTEGRATION_PROGRAMME.md` exactly. Minimum P0/P1 proof tracks:
1. Reconciliation engine bake-off.
2. Document extraction bake-off.
3. Data intake/quality foundation.
4. XLSX reader comparison.
5. Process-engine comparison with clean/injected paired corpora.
6. One complete workflow/case journey.
7. Identity and authorization design with fail-closed tenant isolation.
8. Evidence/lineage chain.
9. One complete localized, responsive UI journey.

For each benchmark, pin inputs, generator, random seed, candidate version, hardware/runtime, repetitions, raw outputs and metric calculation. No results based on different commits or incomparable datasets.

## 8. Cross-review / convergence

- Each agent performs an independent adversarial review of the other's proposed ADOPT/PILOT/REUSE conclusions before any candidate can move to APPROVED.
- Both agents jointly review all candidates marked HOLD because of a complex/mixed license.
- Both jointly review the top P0 pilots and reconcile mismatches in candidate identity, version, license scope, test results and expected product value.
- Keep disagreements visible; do not average away contradictory test results. Record the exact commit and environment that produced each result.
- Keep one authoritative decision record per candidate. Do not create competing spreadsheets or overlapping summary files.
- One integration owner consolidates final status only after the two review records agree. Until then the candidate remains at the more restrictive gate.

## 9. Git / collaboration rules

- Do not write directly to `main`.
- Use separate branches for Agent A and Agent B and open reviewable PRs.
- Do not merge this governance PR or any implementation PR without the owner's approval.
- No production deployments, live marketplace operations, paid infrastructure, customer outreach or real customer data.
- No remote CI run unless the owner has separately authorized it.
- Do not alter or remove tests to obtain a passing result.
- Routine technical choices are delegated to the agents; return to the owner only for a true rights, commercial, financial, privacy, external-spend or product-boundary decision.

## 10. Reporting standard

Do not send frequent progress narration. Report only meaningful, reviewable deliverables:
- completed candidate batch with all record paths;
- exact commits and files assessed;
- license/SBOM/security evidence;
- benchmark data and reproducible commands;
- recommendation and known limitations;
- unresolved owner decisions only.

Never use percentages like "X% complete" without a complete 76-row ledger that proves the status. Do not call research "integration", a unit test "end-to-end proof", or a synthetic benchmark "customer validation".

## 11. Initial exit condition

The first handoff is complete when:
- all 76 entries have candidate review records or an explicitly reasoned REJECT/DEFER record;
- the unnumbered OCA Connector and RapidFuzz mentions in the report summary are either separately researched as supplemental candidates or explicitly left unassessed;
- all preferred-lane pilots have exact pinned commits, file-level license/dependency review and test/benchmark plans;
- all license exceptions and owner decisions remain clearly separated from engineering recommendations;
- Agent A and Agent B have reviewed each other's high-value conclusions;
- no source code has entered the product without rights clearance and an owner-approved integration decision.

**Remember:** The goal is to reuse the best defensible components, not to copy the most code or add the most dependencies.
