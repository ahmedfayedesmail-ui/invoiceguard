# Self-audit: where our own code is the thing to replace

First pass of the audit the owner asked for, limited to what can be verified from the tree in front of me. Nothing here is
a verdict on a candidate project: no candidate's code, tests, dependencies or per-file licences have been examined yet, so
every replacement is listed as a candidate with its licence status recorded as unverified. The integration proofs come
after the research streams report.

## What we have, counted

| area | files | lines |
| --- | --- | --- |
| `src/` (the e-invoicing app) | 217 | 35,216 |
| `web/app/` (the analysis product) | 25 | 3,225 |
| `tools/` | 97 | 3,791 |
| `test/` | 598 | 46,806 |

External dependencies in the analysis app: one, `@tanstack/table-core`, used by the table model. Everything else in
`web/app/model` is ours: `finding.js` 470 lines, `synthetic.js` 329, `process-graph.js` 239, `process-library.js` 106,
`rules.js` 78, `capabilities.js` 36, `duration.js` 32, `sentences.js` 26, `imports.js` 18.

## Duplication we already know about, no candidate needed

- `src/report/sha256.js` and `src/ingest/sha256.js` are two implementations of the same primitive in one tree. Node has
  `node:crypto` and the browser has WebCrypto; a hand-rolled hash is a correctness surface with no product value. This is
  a replacement by the platform, not by a dependency, and it needs no licence review.
- `src/report/csv.js` is a hand-written CSV writer. CSV quoting is exactly the kind of thing a maintained library does
  better, and the reader side matters more than the writer.

## Candidates from the owner's list, by area we actually own

Each row is a hypothesis to test, not a finding. Licence column is deliberately blank of verdicts: per-file licence,
dependency, model and weight checks are what the research streams and the review step are for.

| our area | where it lives | candidate | what the proof must show |
| --- | --- | --- | --- |
| table rendering | `@tanstack/table-core` already | TanStack Table (already in) | whether the headless core covers grouping and expansion we hand-wire |
| charts and visualisation | ours, hand-drawn | ECharts | licence, bundle size, whether it replaces our drawing code without a second design language |
| CSV/TSV ingest and validation | `src/report/csv.js`, ingest paths | Frictionless | whether a schema-validated read replaces our per-format parsers |
| query over imported logs | in-memory JS filters | DuckDB | whether an embedded engine answers the questions we filter by hand at 100k cases |
| duplicate and entity resolution | none | Dedupe, RapidFuzz | whether either gives a defensible match we do not have at all today |
| audit trail and lineage | partial, in findings | OpenLineage | whether the event shape fits findings and evidence without a second vocabulary |
| jobs and scheduling | none | Temporal, Flowable | whether the workflow model fits a batch analysis or drags a server in |
| authorisation | `src/server/sessions.js`, `invites.js` | OPA | whether policy-as-data beats our hand-written checks |
| PDF parsing and export | `src/pdf.js` | PDF.js, Docling, WeasyPrint | which side is ours: reading supplier PDFs, writing our own |

## What this audit is not

It is not a licence opinion, it is not a recommendation to remove anything, and it is not a claim that any candidate is
better than what we wrote. The owner's instruction is explicit that a ready project that does the job better wins over our
own code, so the test for each row is a proof of integration on an isolated branch against our synthetic data, reviewed by
both lanes, with the licence verified per file before the branch is proposed for merge.
