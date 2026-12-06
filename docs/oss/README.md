# Open-source acquisition and reuse

This folder holds InvoiceGuard's controlled intake process for external source code and engineering components.

## Start here

1. **[Open-source acquisition policy](OPEN_SOURCE_ACQUISITION_POLICY.md)** — legal/provenance, dependency, SBOM, security and integration gates.
2. **[76-candidate catalogue](CANDIDATE_CATALOGUE_2026-12-06.md)** — quick index from the research report.
3. **[Machine-readable catalogue](CANDIDATE_CATALOGUE_2026-12-06.json)** — complete candidate descriptions, source links, opportunities, watch-outs and gate fields.
4. **[Proof-of-integration programme](PROOF_OF_INTEGRATION_PROGRAMME.md)** — ordered bake-offs and acceptance criteria.
5. **[Component review template](COMPONENT_REVIEW_TEMPLATE.md)** — one review record per candidate.
6. **[Integration boundaries](INTEGRATION_BOUNDARIES.md)** — adapters, cross-language services, financial authority and data locality.
7. **[Preliminary candidate reviews](reviews/preliminary/)** — source-level reviews for Reconify, tiedout, OpenRecon, Docling, PaddleOCR, invoice2data, Formance Ledger, TigerBeetle, DuckDB, ExcelJS, PM4JS and Rust4PM.
8. **[Decision log](DECISION_LOG.md)** — separates source-report dispositions from owner decisions.
9. **[Agent execution handoff](AGENT_EXECUTION_HANDOFF.md) — balanced two-agent ownership, review protocol and completion criteria.

## Current programme state

- 76 report entries transcribed: **yes**.
- Independent current review of all 76 repositories: **not yet complete**.
- Exact commit/path-level license clearance: **not yet complete**.
- Third-party code copied into InvoiceGuard by this PR: **none**.
- New package/service introduced by this PR: **none**.
- Production, main branch, customer data and external AI transmission: **untouched**.

All entries begin with `currentGate=UNASSESSED` and `approval=NOT_APPROVED_FOR_COPYING_OR_PRODUCT_INTEGRATION`. Do not infer approval from a report-level PILOT or REUSE label.

## Completion standard

The programme is complete only when each candidate has an evidence-backed technical, security, dependency and rights decision, and every adopted component has pinned provenance, notices, SBOM, tests, benchmarks, and independent review.
