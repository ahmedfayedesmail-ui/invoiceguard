# Product completion map

The parts view of InvoiceGuard: what exists, where, what is missing, what has to be built, what can be reused, who owns it,
how it is finished and how that is checked. `docs/platform/PLATFORM-MAP.md` is the same product seen as a working day, step by
step; this file is the same product seen as parts. When the two disagree, this file is the newer reading.

**States used here**

- **Built** - the code exists at the named path and a test directory covers it.
- **Built, unverified today** - the code exists and has tests, but those tests were not run for this map. Not the same as green.
- **Partial** - some of it exists; the missing part is named.
- **Does not exist** - it is not there. Nothing is claimed.

Only two test directories were run for this version of the map: `test/d-report` (421 passed, 4 failed) and `test/integration`
(52 passed, 36 failed). Every other verification claim below is a statement about which test directory exists, not a result.

---

## 1. Core engine

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Finding engine, 10 rules (D1-D10) | Built | `src/engine/rules/` 10 files, `src/engine.js` | The rules are Amazon fee and settlement rules. See section 9. |
| Finding identity | Built, one definition | `src/engine/identity.js` | Client reference rendering is not in this module yet; the md sentence still prints an engine id (see 3.2). |
| Rule pack (fee tiers, dates, sources) | Built | `src/rulepack.js`, `src/data/` 3 files, 222 KB | Rule-pack selection per seller is the known headline limit; it is not automated. |
| Money arithmetic | Built | `src/contracts/currency.js`, `src/engine/derive/` | - |
| Report contracts and validation | Built | `src/contracts/` 5 files, 8 KB | - |

Tests: `test/a-engine`, `test/contracts`.

## 2. Ingestion

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Settlement file reader (streaming, chunked, limits) | Built | `src/ingest/` 26 files, 244 KB | It reads one format family. See section 9. |
| Fee Preview reader | Built | `src/ingest/feepreview.js` | - |
| Chunked and unreadable-file handling | Built | `src/ingest/stream-*.js`, `src/oversize/` 2 files | - |
| Generic tabular ingestion (CSV/TSV/XLSX into a neutral record) | **Does not exist** | - | A connector-neutral reader: declared columns in, records out, no Amazon vocabulary. This is the piece that makes the Core sector-agnostic. |
| Declared-vs-consumed byte accounting | Built | `src/ingest/declared.js` | - |

Tests: `test/b-ingest`, `test/b1-chunked`, `test/c1-reader-red-team`.

## 3. Reporting, export and evidence

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Report JSON | Built | `src/report/` 46 files, 509 KB | - |
| Client markdown report | Built, **with a defect** | `src/report/report-md.js` | 3.2 below: a client sentence prints the raw engine id. |
| Findings CSV | Built | `src/export.js` | `row_type` is missing, so a reader cannot tell a finding from a total from a note. |
| Evidence pack per finding | Built | `src/package/` 4 files, `src/report/citation.js` | - |
| Package manifest (MANIFEST.txt) | Built, **with a defect** | `src/office/review-packet.js` | The manifest leaks rule codes, an ALL_CAPS token, a field name and a raw engine id. |
| Client-facing guard (no engine id anywhere the client reads) | **Does not exist** | - | A test that scans every client-facing artefact for the engine-id grammar, prints how many artefacts and lines it examined, and fails on a match. |

Tests: `test/d-report`, `test/i-package`, `test/cr-report`.

### 3.2 The open client-facing leak

`src/report/report-md.js` renders, for a finding kept out of every total:

    - Kept out of every total: 60.54 EUR from D7:FuelAndLogisticsSurcharge:ItemFees:EUR::2026-09-17: no claimable figure by design

The engine id is in the client's document. The sentence must name the thing in human terms instead: rule name, the day, the
amount and currency, and the reason. The same class of leak is in MANIFEST.txt. Both are defects, not wording.

## 4. Office workflow (accounting office, several clients)

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Client record, period, run | Built | `src/office/store.js`, `src/office/persist.js` | - |
| Review packet per client-period | Built | `src/office/review-packet.js` | The manifest defect in 3. |
| Decisions, confirmations, sign-off | Built | `src/office/decisions.js`, `confirmations.js`, `signoff.js`, `seal.js` | - |
| Claim clock and deadlines | Built | `src/office/claim-clock.js`, `src/office/ics.js` | - |
| Cross-period identity and comparison | Built | `src/office/finding-key.js`, `compare.js` | The measured-vs-unmeasured column is not derived from a test yet. |
| Portfolio queue and month close | Built | `src/office/portfolio-queue.js`, `month-close.js` | - |
| Attention inbox | Built | `src/office/attention-inbox.js`, `attention-items.js` | - |

Tests: `test/b7-office`, `test/b8-portfolio`, `test/attention`, `test/h-deadlines`.

## 5. Process intelligence

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Event log and process discovery | Built | `src/process/event-log.js`, `analysis.js` | It runs on events derived from the settlement workflow. Generic event ingestion from a customer's own system does not exist. |
| Process map, variants, journey | Built | `src/process/variants.js`, `journey.js`, `describe.js` | No usable surface: the output is data, not a page a person can read. |
| Rework and bottleneck detection, deviation causes | Partial | `src/process/analysis.js`, `src/office/process-lens.js` | Cause attribution is not built. |
| Evidence review for a process finding | **Does not exist** | - | - |

Tests: `test/journey`, `test/w1-real`, `test/w2-unread`, `test/w3-source`.

## 6. Server, identity and access

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| HTTP server and route table | Built | `src/server/http.js`, `api.js`, `authz.js` (28 files, 390 KB) | - |
| Sign-in, invitations, roles, scopes | Built | `src/server/login.js`, `invites.js`, `permissions` in `src/office/permissions.js` | - |
| Audit log and journal | Built | `src/server/journal.js`, `audit.js`, `audit-archive.js` | - |
| Admin surface | Built | `src/server/admin-ui.js`, `admin.js` | - |
| Hosting, deployment, multi-tenant operations | **Does not exist** | - | Out of scope by standing instruction. |

Tests: `test/server`, `test/f-safety`.

## 7. The product surface (web)

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Page shell | Built, one large file | `web/index.html` 21,608 bytes | Styles are inline in that file. |
| Application logic | Built, one large file | `web/app.js` 46,596 bytes | No routing layer, no per-capability modules. |
| Component helpers | Partial | `web/ui/` 11 files (`dom.js`, `model.js`, `token.js`, ...) | No component modules, no design tokens in CSS. |
| Separate stylesheet | **Does not exist** | `web/styles/` is an empty directory | - |
| Page per capability | **Does not exist** | `web/pages/` is an empty directory | - |
| Workspace and verification pages | Built | `web/workspace.html`, `web/verify/`, `web/workspace/` | - |
| Demo surface | Built | `web/demo/` | Synthetic data only. |
| The product surface | **Built, one capability finished** | `web/app/` - shell, tokens, router, `pages/check.js`; served at `/app` | Four more capabilities, one page each. |
| Legacy prototype | Legacy, not shipped | `web/index.html` | Kept only because 32 existing test files load it. Nothing links to it; `/auditor` is the only address that reaches it. |

Tests: `test/e-web`.

## 8. Packaging and proof of work

| Part | State | Where | Missing |
| --- | --- | --- | --- |
| Package descriptor and manifest format | Built | `src/package/` 4 files | The manifest content rule (what it may and may not contain). |
| Byte-exact packaging | Built | `src/package/` | - |
| Golden corpus | Built, 26 cases | `test/integration/golden-cases.js`, `golden.json` | No case exercises D10. |
| Regeneration proof tool | Built | `tools/golden-diff.mjs` | - |

## 9. The connector boundary

**It does not exist.** There is no `src/connectors/` directory and no interface that a marketplace, a bank or an ERP would
implement. Amazon is not behind a boundary; it is in the Core. 95 files under `src/` mention Amazon, marketplace or Seller Central
(133 if "settlement" is counted too), distributed as:

| Directory | Files | What is Amazon-shaped there |
| --- | --- | --- |
| `src/report/` | 27 | Settlement and Fee Preview wording, marketplace naming, fee vocabulary in client text |
| `src/engine/` | 21 | All ten rules: fee steps, referral rates, surcharges, size tiers, refund fees, unclassified line types |
| `src/office/` | 17 | Review packet, portfolio, claim clock, month close, Amazon invoicer (`src/office/amazon-invoicer.js`) |
| `src/ingest/` | 17 | Settlement and Fee Preview readers, archive layout, report types |
| `src/data/` | 3 | The fee dictionary and observed value sets |
| `src/workspace/`, `src/server/`, `src/package/`, `src/oversize/` | 8 | File naming, archive handling, wording |
| `src/rulepack.js`, `src/gate/` | 2 | Fee tiers and gate wording |

To move it behind a boundary, in this order:

1. Define the connector interface: a source declares its columns, its date and amount fields, its currency, and an event
   vocabulary; the Core consumes only that. Nothing in `src/engine/`, `src/report/` or `src/office/` may name a marketplace.
2. Move the readers in `src/ingest/` behind `src/connectors/amazon/` and keep a neutral reader in the Core.
3. Move the ten rules to `src/connectors/amazon/rules/`, leaving a rule interface in the Core.
4. Move the fee dictionary and observed value sets in `src/data/` to the connector.
5. Take the marketplace naming out of `src/report/` and `src/office/` client text: it becomes connector-supplied labels.
6. Only then can a second connector (a bank statement, an ERP export, a VAT ledger) be added without touching the Core.

## 10. What a person can actually do today, end to end

Honest reading of the tree, not a plan:

- **A person can run a settlement check and read the result.** Files in, report out (JSON, markdown, CSV, evidence pack), with
  the office pages and the CLI. This works and is the most proven part of the product.
- **A person cannot sign up, get an account, and use the product as a customer.** There is an office server with invitations and
  roles, but the customer-facing journey - my data, my findings, my evidence, my actions - is not a product surface. It is
  pages wired to an engine.
- **Process intelligence exists as data, not as a surface.** No page shows a process map, a variant comparison or a bottleneck.
- **Nothing is generic.** Every path above assumes Amazon settlement files.

So the completion gap, in one line: the engine is finished to a high standard for one sector, and the product around it is not
built.

## 11. Build order from here

1. Web layer rebuilt as a product surface: separate stylesheet with design tokens, component modules, routing, one page per
   capability, no page logic in a 21 KB HTML file. This is what a second lane builds against.
2. The connector boundary: interface first, then move the Amazon pieces behind it (section 9).
3. Generic ingestion: declared columns in, neutral records out.
4. Process intelligence surface: event data in, map, variants, bottlenecks and evidence review on one page.
5. The two client-facing leaks and the guard over every client-facing artefact.
6. One golden regeneration, once, when the identity and column changes are all in.

## 12. What was verified for this map

- Ran: `test/d-report` 421 passed, 4 failed. `test/integration` 52 passed, 36 failed (goldens held red on purpose).
- Not run for this map: every other test directory named above.
- File counts, byte sizes and paths in this document were read from the tree at commit `eac6d3d`.
- No real Amazon file has ever been used in this repository; all data is synthetic.
