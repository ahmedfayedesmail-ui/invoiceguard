# Celonis Public-Architecture Reverse Engineering — Wave 1
**Research date:** 2026-12-07  
**Target product:** InvoiceGuard — Financial Process Intelligence  
**Status:** Research dossier / architecture proposal. Documentation only; no product source code changed.

## 1. Executive finding

Celonis should not be understood as only a case-centric Process Mining product or even only as an Object-Centric Process Mining (OCPM) platform.

Its public product direction now has at least three distinguishable architectural generations:

1. **Classical process analytics:** source data is extracted and transformed into process data models, often organized around an activity/event fact table and a configured case identifier. PQL queries this model using relationships defined in the model.
2. **Object-Centric Process Mining (OCPM):** events can relate to multiple business objects, while objects can be related to other objects. Analysts can change the process perspective without flattening every event into one chosen case notion.
3. **Celonis Context Model (CCM) and agentic platform:** announced on 2026-12-02, CCM is described by Celonis as a living operational representation that combines connected operational data and knowledge with business strategy, while Celonis Apollo provides an agentic access/orchestration/governance layer. Celonis stated that CCM and Apollo were generally available at announcement; the Delphi specialized prediction-model family was in private preview.

The third generation changes the competitive target. InvoiceGuard should not aim to reproduce Celonis' entire platform. It should build a **financial operations context and process-intelligence system** that links evidence, financial objects, events, policy, risk, and controlled actions across invoices, orders, settlements, claims, and bank movements.

### Evidence labels used in this dossier

- **DOCUMENTED:** directly described in official technical documentation, developer documentation, or a public standard.
- **VENDOR-DESCRIBED:** official Celonis product or marketing description. It establishes what Celonis publicly claims, not an independent verification of implementation or outcomes.
- **INFERRED:** a reasonable architectural interpretation of public interfaces and behavior; not a claim about Celonis' private implementation.
- **PROPOSAL:** a recommended InvoiceGuard design, not a description of Celonis internals.

This is public-surface reverse engineering. It does not inspect private source code, private binaries, customer tenants, credentials, hidden endpoints, or protected systems.

---

## 2. Scope and boundaries

### Included
- Public Celonis product descriptions, developer/API documentation, PyCelonis technical tutorials, the PQL function library, Celonis Academy materials, and the OCEL standard.
- Reconstruction of documented system boundaries, data lifecycles, object/event semantics, query/knowledge interfaces, and agent/action interfaces.
- A gap analysis against InvoiceGuard capabilities already visible in its current draft branches.
- A clean-room InvoiceGuard architecture proposal based on open concepts and its financial-domain needs.

### Excluded
- Reverse engineering private application code, binaries, internal protocols, undocumented endpoints, or security controls.
- Credential extraction, access-control circumvention, scraping private/customer data, or copying Celonis code, assets, models, or proprietary material.
- Claims about Celonis' private storage engines, internal distributed query plan, indexing, caching, or model-serving implementation where official public evidence does not establish those details.
- Any merge, deployment, production migration, or change to `main`.

### Why these boundaries matter
A product's externally documented behavior and APIs can be studied and independently reimplemented. That does not grant rights to copy source code, proprietary model weights, interface assets, or confidential information. This dossier describes capabilities and general engineering patterns; it does not propose copying protected implementation.

---

## 3. Celonis architecture reconstruction from public evidence

The following is a **logical architecture** reconstructed from public documentation. It is not a diagram of Celonis' private physical infrastructure.

### 3.1 Source integration and ingestion

**DOCUMENTED components and behaviors**
- **Data Pools** group data connections, data jobs, and related integration assets.
- **Data Connections** provide source-specific extraction or push boundaries.
- **Data Jobs** orchestrate extraction and transformation tasks. PyCelonis documentation describes transformation tasks operating on data-pool tables and data-model reloads bringing prepared data into the analytical model.
- The **Data Push API** supports chunked/micro-batch transfers and asynchronous push-job execution/monitoring.
- The **Standard Data Ingestion API** is described as S3-compatible, event/notification-driven ingestion using uncompressed Parquet, with delta semantics based on configured primary keys. It supports flat and nested data structures.
- The **Process Data Model API** supports full and partial data-model reloads and last-load status retrieval.

**INFERRED logical lifecycle**

```text
Source system / file / API / event
          |
          v
Data connection or push/ingestion boundary
          |
          v
Data pool (landing / source-oriented tables)
          |
          v
Extraction + transformation jobs
          |
          v
Curated process data model
          |
          v
Analytics / Knowledge Models / applications
```

This suggests a separation between source collection, transformation, and analytical model publication. That separation is valuable because a source connector should not also own every downstream analytic assumption.

**InvoiceGuard implication — PROPOSAL**
Separate raw artifact capture, parsing, normalization, domain projection, and process-intelligence projection. A parser must not be treated as a financial decision engine. Every stage should preserve its own version and evidence lineage.

### 3.2 Classical data models and PQL join semantics

**DOCUMENTED**
- The classical Celonis model described in PyCelonis materials uses an activity table as a central fact table, with case and master-data tables attached through configured foreign-key relationships.
- Process configuration specifies the activity table and fields representing the case ID, activity name, timestamp, and sorting column.
- PQL queries can reference columns across related tables without writing explicit SQL joins; joins are inferred from the Data Model Editor relationships.
- The PQL join documentation describes left outer equi-joins and a supported 1:N relationship model. It states that N:M relationships are not directly supported by that implicit-join mechanism. It also describes an extended snowflake structure with multiple fact tables but no cyclic join graph.

**Important interpretation**
This describes the documented **classical PQL data-model join layer**. It must not be mistaken for the entirety of Celonis' OCPM or the newer Context Model. A limitation in this classic implicit-join model does not establish a limitation in every other Celonis subsystem.

**InvoiceGuard implication — PROPOSAL**
Do not make arbitrary table joins the semantic source of truth for multi-object financial analysis. Use explicit object identities and relationship records, then build projections/perspectives for a particular question. Preserve relationship direction, cardinality, and provenance.

### 3.3 Object-Centric Process Mining (OCPM)

**VENDOR-DESCRIBED / STANDARD-ALIGNED**
- Traditional case-centric process mining assigns each event to one selected case notion. In complex businesses, choosing one case notion can cause:
  - **Convergence:** a higher-level event is duplicated across several lower-level cases.
  - **Divergence:** events belonging to distinct objects appear mixed into one case timeline.
- OCPM instead models typed events and typed objects, with event-to-object (E2O) associations. An event may affect multiple objects.
- OCEL 2.0 additionally represents object-to-object (O2O) relationships, relationship qualifiers, and changing object attributes over time.
- Celonis' public Object-Centric Data Model (OCDM) descriptions emphasize reusable business objects and events, cross-process relationships, perspectives/projections, and the ability to explore processes from different object-centric viewpoints.
- Celonis Academy material describes building object-centric models using Objects and Events, then creating perspectives and projections for use-case-specific views.

**Logical model**

```text
Object Type              Event Type
-----------              ----------
Invoice                  Invoice Approved
Purchase Order           Goods Received
Supplier                 Payment Initiated
Settlement               Claim Opened
Bank Transaction         Bank Credit Posted
       \                    /
        \                  /
         +-- Event-to-Object links --+
                 |
        Object-to-Object links
                 |
           Object Network
```

The key distinction: an event should be represented once and linked to every object it affected, rather than duplicated into multiple case logs just to make each process view possible.

**InvoiceGuard gap**
The current PR #9 process adapter can import OCEL 2.0 JSON and preserve an object-centric summary. However, its current analytics path only proceeds to the classic event-log engine when a caller explicitly selects a `caseObjectType`. Without that choice it returns an object-centric result as non-comparable, with no native object-centric process model. This is an important gap: **an OCEL importer is not yet a native OCPM engine**.

### 3.4 Semantic and knowledge layer

**DOCUMENTED**
Celonis' public Knowledge Model API describes Knowledge Models as process-context structures that expose:
- **Records:** raw, curated, calculated, augmented, or flagged data structures.
- **KPIs:** named and formatted process/business metrics.
- **Filters:** reusable business conditions.
- **Triggers:** signals tied to the occurrence of a business condition.

The API allows clients to discover the model's knowledge structure and query records, fields, KPIs, filters, and paginated results. The documentation says clients query the last published version of the Knowledge Model.

**INFERRED**
The Knowledge Model is a governed semantic/query boundary above data tables. It packages reusable business-facing meaning and stable query surfaces so each consumer does not need to rediscover table relationships and metric definitions.

**InvoiceGuard implication — PROPOSAL**
Introduce governed **Financial Knowledge Models**. A model should define a named business context, record types, metrics, approved filters, rules, triggers, owner, version, freshness, coverage, and evidence references. Metric definitions must be versioned; changing a definition must not silently rewrite historical results.

### 3.5 PQL and process-aware analytics

**DOCUMENTED**
Public PQL references include operators and functions for process-aware analysis, including:
- Activity predecessor/successor access such as `ACTIVITY_LAG` and `ACTIVITY_LEAD`.
- Throughput calculations such as `CALC_THROUGHPUT`.
- Process ordering and sequence tests such as `PROCESS_ORDER` and `PROCESS_EQUALS`.
- Source/target activity logic.
- Variant clustering and conformance-related functions.
- Pull-up aggregation families (commonly documented as `PU_*`) for aggregation across data-model relationships.

**INFERRED**
The product value is not merely SQL over tables. Query semantics are process-aware: sequence, variant, position, throughput, and conformance concepts are available as first-class analytical operations.

**InvoiceGuard implication — PROPOSAL**
Do not begin by building a broad, general-purpose SQL replacement. Build a small, typed **Financial Process Query API** that answers high-value questions with explicit semantics: object lifecycle, relationship path, activity sequence, wait time, cycle/rework, policy adherence, amount exposure, and evidence completeness.

### 3.6 Celonis Context Model (CCM): latest strategic shift

**VENDOR-DESCRIBED — announced 2026-12-02**
Celonis announced the Enterprise AI Platform at Celosphere on December 2, 2026. The announcement described:
- **Celonis Context Model (CCM)** and **Celonis Apollo** as generally available at announcement.
- A living representation of business operations assembled from structured, unstructured, and tacit business information across systems, processes, code, platforms, and other sources.
- Business strategy and operating context encoded alongside observed operational reality: objectives, KPIs, ways of working, constraints, and guardrails.
- A unified context intended to ground people, applications, and AI agents in the same operational reality.
- Delphi specialized foundation models for tabular outcomes, time series, and next-event prediction as private preview at announcement.

A December 2 Celonis technical/product article further describes native Task Mining, Agent Mining, entities for roles/metrics/taxonomies/constraints/risks/process models, and Knowledge Vaults that extract and structure knowledge from SOPs, policies, contracts, process models, and system code.

**Important caution**
These are official vendor descriptions, not independent proof of every claimed capability, performance level, or implementation detail. The public materials do not reveal the CCM's internal storage engine, inference architecture, or complete graph schema.

**InvoiceGuard implication — PROPOSAL**
Our differentiator should be a narrowly scoped financial context model:
- observed financial reality: verified source facts and timestamps;
- linked context: how invoices, orders, settlements, bank movements, claims, and evidence relate;
- declared intent: contract terms, seller policies, marketplace fee rules, reconciliation policy;
- guardrails: what can be inferred, what requires review, and what an actor is permitted to change;
- decision history: why a prior decision or exception was made;
- outcome feedback: whether an approved action resolved the issue.

The system should store observations separately from inferences and approved business rules. This is the foundation for trustworthy financial AI.

### 3.7 Agent and action surface: Apollo, APIs, and MCP

**VENDOR-DESCRIBED / DOCUMENTED**
- Celonis describes Apollo as its agentic layer for access, orchestration, governance, and management across the platform.
- The public Agent Tools (MCP) Asset documentation describes a workflow in which an asset is configured in Studio, published to generate an MCP server URL, authenticated with OAuth 2.0, and exposed through discoverable tool names, descriptions, and input/output schemas.
- Documented tool categories include searching process data/knowledge, retrieving process context and KPIs, triggering external-system actions, and writing decisions back to Celonis.

**InvoiceGuard implication — PROPOSAL**
Build read-only tools first, then approval-based action tools. An action should require explicit actor identity, permission checks, idempotency, a reason, before/after evidence, and an outcome event. Do not allow an AI agent to directly mark invoices paid, erase discrepancies, or alter source facts.

### 3.8 Prediction and simulation

**VENDOR-DESCRIBED**
At the December 2 announcement, Delphi was described as a family of specialist prediction models:
- Tabular outcomes.
- Time-series forecasting.
- Next-event/process prediction.

The announcement stated these models were in private preview, and mentioned prediction drivers, ranges, and accuracy.

**InvoiceGuard implication — PROPOSAL**
Prediction must be later than reliable event capture, complete provenance, object linking, and clean outcome labels. Start with calibrated risk scores or deterministic early warnings only after creating held-out historical evaluation sets. A risk score must expose drivers, uncertainty, model/version, data coverage, and the consequence threshold. Do not label correlation as root cause.

---

## 4. Unified logical architecture (reconstructed)

```text
     ERP / Marketplace / Bank / CRM / Files / Human Work / Agent Work
                                  |
                                  v
                  CONNECTORS + CONTROLLED INGESTION
                                  |
                                  v
                   RAW SOURCE ARTIFACT / LANDING
                     (tenant scoped, immutable)
                                  |
                                  v
                  PARSING + NORMALIZATION + QA
                  (versioned mappings, exact money)
                                  |
                                  v
                    CANONICAL OBJECT / EVENT DATA
                    + E2O and O2O relationships
                                  |
                                  v
              OBJECT-CENTRIC PERSPECTIVES / PROJECTIONS
                                  |
                                  v
             SEMANTICS / KNOWLEDGE MODELS / BUSINESS RULES
                   KPIs / Filters / Triggers / Targets
                                  |
                                  v
              PROCESS + DECISION INTELLIGENCE
        Discovery / Variants / Adherence / Root Cause / Risk
                                  |
                                  v
                  APIs / MCP / GOVERNED AGENTS
                                  |
                                  v
             APPROVED ACTIONS IN SYSTEMS OF RECORD
                                  |
                                  v
                OUTCOME EVENTS + DECISION FEEDBACK
                                  |
                                  +----> back to context/evidence

        STRATEGY / OBJECTIVES / POLICY / CONSTRAINTS / GUARDRAILS
        govern semantic definitions, decisions, and permitted actions
        across the whole architecture.
```

**Do not over-interpret this diagram.** It describes a design pattern consistent with Celonis' public product and API surfaces; it does not claim that Celonis uses these exact internal services or physical components.

---

## 5. InvoiceGuard baseline and capability gap

### 5.1 Existing foundations visible in current draft branches

| Area | Current foundation | Actual boundary |
|---|---|---|
| Event-log formats | CSV, XES, OCEL 2.0 JSON | OCEL importer exists; current analysis falls back to selected case projection |
| Process analysis | Event quality, variants, directly-follows model, wait/cycle summaries | Classic event-log engine, not yet native multi-object analytics |
| Conformance | Optional supplied reference model | Not a governed enterprise policy registry |
| Drift | Previous-analysis comparison | Depends on explicit previous result; not a continuous monitoring service |
| Insights | EN / ES / AR generated summaries | Advisory interpretation, not causal proof |
| Invoice issue history | Adapter to imported issue projection and seller-authored events | Does not prove payment, tax acceptance, or unobserved transitions |
| Bank statement parsing | Isolated parser draft in PR #10 | Parser foundation only; no complete import/persistence/reconciliation service |
| Source envelope | Draft v1 source/provenance manifest in PR #11 | No raw artifact storage, publisher authentication, or complete ingestion service |
| Platform API / roles | Draft platform endpoints and access layer in PR #9 | Review identified authorization, migration, and commercial-rights blockers |

### 5.2 Priority gaps to close

1. **Native object-centric engine:** preserve events once, link many objects, run analysis without selecting a universal case ID.
2. **Financial context graph:** durable, tenant-safe object identity and typed relationships across financial sources.
3. **Evidence-grade ingestion:** artifact retention, row-to-artifact verification, completeness controls, parser provenance, signer/authority model, and replay/idempotency.
4. **Governed semantics:** versioned definitions of financial KPIs, rules, exception classes, trigger conditions, and policy targets.
5. **Financial process adherence:** evaluate both event sequence and object relationships against approved business rules.
6. **Explainable root-cause analysis:** distinguish observed contributing factors from causal claims and expose evidence.
7. **Predictive risk:** calibrated, time-aware models with leakage controls and held-out validation.
8. **Action loop:** secure, approval-based actions with audit receipts and observed outcome events.
9. **Commercial/security readiness:** authorization coverage across every seller-scoped endpoint, data retention controls, tenant isolation, user-facing workflows, external security review, and rights closure.

### 5.3 Existing PR governance constraints

- PRs #8–#11 remain drafts and must be reviewed against their current heads before any integration.
- PR #9 includes WITNESS-derived modules. The existing independent review treats the available permission record as internal/private evaluation only, not a general paid SaaS/commercial grant. It also identifies an owner-role overwrite issue, currency-precision weakness in the Wave 1 bank preview, migration preflight requirements, and incomplete coverage of existing-route authorization.
- PR #10 is a parser-only slice and PR #11 is a manifest-only contract. They do not by themselves provide a deployed ingestion service.
- No WITNESS-derived source should become the commercial foundation for the new architecture unless exact rights, contributors' rights, and intended distribution scope are independently closed. A clean-room InvoiceGuard-native implementation against public standards is the safer baseline.

---

## 6. InvoiceGuard target architecture: Financial Operations Context Graph (FOCG)

**PROPOSAL — clean-room product architecture**

The core of InvoiceGuard should be a **Financial Operations Context Graph (FOCG)**: a tenant-scoped, temporal, evidence-linked graph of financial objects, events, and governed business knowledge.

### 6.1 Object types (first-class entities)

Start with a deliberately bounded financial ontology:

| Object type | Example identity | Why it matters |
|---|---|---|
| Workspace / Seller | seller or tenant-scoped ID | Security and financial ownership boundary |
| Supplier / Buyer | external party reference | Counterparty and relationship context |
| Purchase Order | ERP or platform order ID | Contracted purchase intent |
| Purchase Order Line | line identity | Quantity/price matching |
| Invoice | issuer + invoice identity | Financial obligation / receivable |
| Invoice Line | line identity | Item-level amounts, tax, and order matching |
| Marketplace Order | marketplace + order ID | Sales transaction |
| Settlement / Payout | marketplace settlement ID | Platform-to-seller cash calculation |
| Settlement Line / Fee | statement row or platform line ID | Gross-to-net explanation |
| Claim / Dispute | claim ID | Recovery and exception lifecycle |
| Bank Transaction | bank account scope + transaction identity | Independently observed cash movement |
| Refund / Credit Note | source reference | Reversals and adjustments |
| Evidence Artifact | immutable artifact ID / digest | Source of observations |
| Source Import | import ID | Adapter/mapping provenance |

Object IDs must be stable within a tenant and source scope. External IDs may collide across systems; identity must include the source system/account context and must not be guessed from a display number alone.

### 6.2 Event types

Examples: `ORDER_CREATED`, `PO_APPROVED`, `GOODS_RECEIVED`, `INVOICE_ISSUED`, `INVOICE_SUBMITTED`, `INVOICE_ACCEPTED`, `INVOICE_REJECTED`, `SETTLEMENT_CALCULATED`, `PAYOUT_INITIATED`, `BANK_CREDIT_POSTED`, `CLAIM_OPENED`, `CLAIM_EVIDENCE_SUBMITTED`, `CLAIM_RESOLVED`, `REFUND_POSTED`.

An event is immutable. A correction is a new event or an explicit supersession/retraction record with evidence; it should not silently rewrite the original observation.

### 6.3 Relationships

Use explicit typed relationship records, not only foreign-key columns. Examples:
- Invoice **REFERENCES** Purchase Order.
- Invoice Line **MATCHES** Purchase Order Line.
- Settlement Line **SETTLES** Invoice.
- Settlement **CONTAINS** Settlement Line.
- Payout **FUNDS** one or more Bank Transactions or vice versa, only where the source evidence supports it.
- Bank Transaction **RECEIVES** Payout.
- Fee **ASSESSED_IN** Settlement.
- Claim **DISPUTES** Fee or Settlement Line.
- Refund **REVERSES** prior settlement/payment facts.
- Evidence Artifact **SUPPORTS** Source Import, event, or object.

Relationships should support qualifiers/roles and valid-time intervals. Where the standard and use case allow it, retain object-to-object and event-to-object relation qualifiers.

### 6.4 Event time model

At minimum, keep these clocks distinct:
- `occurred_at`: when the source says the business event occurred.
- `effective_at`: when a fact becomes effective for business/accounting rules.
- `observed_at`: when the source or connector first observed it.
- `ingested_at`: when InvoiceGuard received and stored it.
- `recorded_at`: when a human or system recorded a correction or decision.

Always store timezone/offset and source clock semantics. Late-arriving records and backdated accounting events must not rewrite ingestion history.

### 6.5 Evidence and truth classes

Do not collapse these classes:
1. **Source fact:** directly present in a retained source artifact or trusted connector response.
2. **Normalized fact:** parsed from a source under a versioned mapping.
3. **Cross-source match:** supported by explicit identity/reference/amount evidence; may still be uncertain.
4. **Inference:** calculated or inferred by InvoiceGuard.
5. **Approved policy:** business rule or target approved by an authorized customer role.
6. **Decision/action:** who decided what, when, why, under which policy/model, and what happened afterward.

Each layer needs lineage back to the exact source artifact and record locator. A hash is a content-integrity tool; it is not source authentication by itself.

### 6.6 Financial precision

Use exact integer minor units or canonical decimal strings, with currency and an explicit currency exponent/source version. Do not use binary floating-point as a monetary authority. FX must be a separate, timestamped, sourced conversion event with a named rate convention. Unknown precision remains unresolved; never silently default to two decimals.

### 6.7 Process perspectives

The same graph should support different process views without duplicating the underlying events:
- Procure-to-Pay.
- Invoice-to-Cash.
- Marketplace Order-to-Settlement-to-Bank.
- Fee-to-Dispute-to-Recovery.
- Claim-to-Resolution-to-Reversal.
- Supplier performance and invoice exception handling.

The selected perspective defines the traversal and the question being answered. It must not mutate the canonical event/object graph or silently select one global case notion.

---

## 7. Financial intelligence capabilities to build

| Capability | Required behavior | Acceptance evidence |
|---|---|---|
| Multi-object discovery | Discover event flows while retaining links across object types | One event appears once while linked to every affected object |
| Object lifecycle | Show full timeline for each object and connected objects | Stable identity across source imports and late-arriving events |
| Cross-object process analysis | Measure paths across invoices, orders, settlement and bank records | Reproducible object traversal and event ordering |
| Variants | Group observed process paths with transparent definitions | Counts reconcile to source population and coverage |
| Process adherence | Compare observations with approved policy/process model | Each violation identifies the affected event/object and rule version |
| Rework / loops | Detect repeated state/activity patterns per object and across relationships | Explicit repeated event paths with bounded computation |
| Bottleneck analysis | Compute waiting/throughput at activity, object, relationship, and process level | Clock definitions and event coverage visible |
| Financial impact | Quantify exposure, fees, deductions, delays, and recovered amounts | Exact currency arithmetic and evidence-backed amounts |
| Root-cause exploration | Rank evidence-backed contributing conditions | No causal wording absent causal design/validation |
| Predictive early warning | Estimate future failure/delay/rejection/shortfall | Out-of-time holdout, calibration, drivers, and drift monitoring |
| Recommendations | Recommend the next safe action with rationale | Policy/reference, supporting evidence, permissions, and uncertainty |
| Closed-loop follow-up | Record approved action and later observed outcome | Immutable action receipt + outcome event + effectiveness measurement |

---

## 8. Implementation roadmap and governance gates

### Wave A — Foundation: object/event schema and provenance
- Define FOCG object, event, E2O, O2O, attribute-version and evidence schemas.
- Implement an InvoiceGuard-native OCEL 2.0 adapter and round-trip tests.
- Define stable tenant-scoped identities and source lineage.
- Keep raw event records immutable and separate from derived state.
- Define a read-only graph query interface.

**Gate:** no event duplication when linked to multiple objects; tenant isolation; complete provenance; exact financial representation; deterministic replay.

### Wave B — First three financial perspectives
- Marketplace settlement-to-bank.
- Purchase-order-to-invoice-to-payment.
- Claim/dispute-to-recovery.

**Gate:** the same canonical event graph powers all three perspectives; no repeated source extraction merely because the analyst changes viewpoint.

### Wave C — Adherence and financial impact
- Versioned policy and target process definitions.
- Object-level and cross-object violations.
- Exact wait-time, cycle, rework, fee, and cash-impact measures.

**Gate:** every alert/metric ties to the precise object/event population, rule version, time basis, and supporting evidence.

### Wave D — Explainable risk and root-cause intelligence
- Evidence-ranked contributing factors.
- Rule-based early warnings first.
- Predictive models only after reliable labels and held-out data exist.

**Gate:** out-of-time evaluation, calibration, false-positive/false-negative reporting, feature leakage review, and explainability.

### Wave E — Governed actions and feedback
- Read-only internal/API tools first.
- Approval-based recommendations.
- Idempotent commands and scoped permissions.
- Immutable action receipts, external response capture, and outcome events.

**Gate:** end-to-end negative authorization tests; no cross-tenant action; replay safety; human approval where financial state could change.

### Engineering and release policy
- Architecture must be reviewed before code implementation.
- Do not merge any research or implementation branch into `main` without explicit owner authorization.
- Do not deploy or touch production data during the research phase.
- Keep all research fixtures synthetic.
- Use independent review for data integrity, access control, money handling, and rights.
- Keep vendor claims, observed behavior, and InvoiceGuard design hypotheses clearly separated.

---

## 9. First technical spike: native multi-object financial process

This is the proposed first implementation experiment after architecture approval. It is intentionally small, synthetic, and independent of WITNESS-derived modules.

### Synthetic fixture requirements

1. One `PAYOUT_INITIATED` event is linked to one payout, one settlement, one seller, and one marketplace account. The event must exist exactly once.
2. One payout settles multiple invoices.
3. One invoice can be settled by multiple partial payouts.
4. One bank transaction may contain multiple evidenced settlement/fee components only where the source format supports that relationship.
5. A settlement line can be associated with a fee and a dispute/claim.
6. A late-arriving bank event retains its original `occurred_at` and a later `ingested_at`.
7. A correction/reversal is represented without deleting the original event.
8. Two tenants with identical upstream IDs do not share graph identity or reveal each other's objects.
9. Missing timestamps or broken lineage mark the affected perspective incomplete, not silently complete.
10. Changing the selected perspective does not duplicate or mutate base events.

### Minimum acceptance tests

- Object and event ID uniqueness under tenant scope.
- E2O and O2O cardinality and qualifier validation.
- Deterministic OCEL 2.0 import and export.
- Duplicate event/replay/idempotency handling.
- Late-arriving and out-of-order event behavior.
- Valid-time and event-time semantics.
- Multi-object event cardinality without event cloning.
- Exact money and currency-exponent correctness.
- Incomplete evidence propagates to analytical completeness.
- Cross-tenant read and traversal denied.
- Bounded graph traversal, pagination, and pathological-input tests.
- Perspective counts reconcile to the canonical event population.

**No technical spike code was added in this research PR.**

---

## 10. Open questions for further investigation

These are not answered by public sources and must remain open until tested in an authorized Celonis environment or documented by Celonis:
- Exact physical storage and partitioning of OCDM and CCM.
- Internal graph/index structures and the actual query execution plan.
- How CCM merges conflicting or duplicated facts across different source systems.
- Exact provenance/authority semantics for inferred versus directly observed context.
- Versioning and rollback behavior for business semantics, model definitions, and agent tool assets.
- Consistency/latency guarantees for streaming event ingestion and updated analytical views.
- Internals of root-cause explanation, specialized model training, and simulation.
- Full permission enforcement and write-back transaction semantics across connected systems.

Future research should use documented sandbox access or official developer APIs, synthetic data, and observed UI behavior. No undocumented access path is needed to make progress.

---

## 11. Primary references

All links were reviewed on **2026-12-07**. Vendor pages are identified as such; APIs and standards should be preferred for precise contract behavior.

### Celonis product direction and Context Model
1. Celonis, **Enterprise AI Platform announcement**, 2026-12-02 — https://www.celonis.com/news/press/celonis-unveils-enterprise-ai-platform-for-reinventing-business-operations
2. Celonis, **The Context Model: The missing piece of the Enterprise AI tech stack**, 2026-12-02 — https://www.celonis.com/news/article/the-context-model-the-missing-piece-of-the-enterprise-ai-tech-stack
3. Celonis, **The Celonis Context Model** — https://www.celonis.com/platform/context-model

### Object-centric modeling and standards
4. Celonis, **What is object-centric process mining?** — https://www.celonis.com/blog/what-is-object-centric-process-mining-ocpm
5. Celonis, **Object-Centric Data Model: Single source of truth for process intelligence** — https://www.celonis.com/blog/celonis-object-centric-data-model-single-source-of-truth-for-process-intelligence
6. Celonis Academy, **Build Object-Centric Data Models** — https://academy.celonis.com/courses/build-object-centric-data-models
7. OCEL Standard, **Specification overview (OCEL 2.0)** — https://www.ocel-standard.org/specification/overview/

### Integration, data models and PQL
8. Celonis PyCelonis, **Advanced Data Model tutorial** — https://celonis.github.io/pycelonis/latest/tutorials/executed/02_data_integration/04_data_model_advanced/
9. Celonis PyCelonis, **Data Jobs tutorial** — https://celonis.github.io/pycelonis/latest/tutorials/executed/02_data_integration/06_data_job/
10. Celonis Developer Center, **Data Push API** — https://developer.celonis.com/celonis-apis/using-data-push-api
11. Celonis Developer Center, **Standard Data Ingestion API** — https://developer.celonis.com/data-ingestion-api/standard/pushing_data
12. Celonis Developer Center, **Process Data Model API** — https://developer.celonis.com/celonis-apis/process-data-model-api
13. Celonis PQL Help, **Join functionality** — https://help.celonis.com/pql47/en/join-functionality
14. Celonis PQL Help, **FAQ — Process Query Language** — https://help.celonis.com/pql47/en/faq---process-query-language

### Knowledge and agents
15. Celonis Developer Center, **Knowledge Model API** — https://developer.celonis.com/process-intelligence-apis/knowledge-model-api/overview
16. Celonis Developer Center, **Agent Tools (MCP) Asset** — https://developer.celonis.com/mcp-server-asset/overview

---

## 12. Conclusion

The core lesson from Celonis' public architecture is not “build more dashboards.” It is to create a shared and governed operational representation in which source evidence, business objects, events, relationships, semantics, policies, analytics, and actions are connected.

For InvoiceGuard, the defensible route is a focused financial context graph and native multi-object process engine. That foundation can later support process adherence, quantified financial impact, explainable risk, predictive models, and safe action loops.

The immediate technical truth to address is clear: **InvoiceGuard can currently ingest OCEL 2.0 and project it into case-centric analysis, but it does not yet perform native multi-object process analysis.** The first build objective should be to close that gap cleanly, with synthetic financial data and explicit evidence, tenant, and money invariants.
