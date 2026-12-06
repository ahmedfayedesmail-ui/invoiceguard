# InvoiceGuard Third-Party Integration Boundaries

## 1. Purpose

This document defines how external open-source components can contribute capabilities without taking ownership of InvoiceGuard's financial domain, customer evidence or product lifecycle.

The core remains authoritative. External code is replaceable infrastructure or advisory capability, never an implicit source of financial truth.

## 2. Logical architecture

```text
User / Import / Approved Connector
              |
              v
     Ingestion & Validation
              |
              v
   Canonical InvoiceGuard Domain
              |
       +------+------+
       |             |
       v             v
 Financial Rules   Evidence Ledger
       |             |
       +------+------+
              |
              v
       Deterministic Gates
              |
       +------+------+
       |             |
       v             v
 Advisory Intel   Workflow / Cases
       |             |
       +------+------+
              |
              v
     User-visible Explanation
```

Third-party libraries and services attach through adapters around these boundaries. They do not bypass deterministic gates or write directly to protected financial state.

## 3. Core contract principles

Every adapter must:
- expose a small, versioned contract owned by InvoiceGuard;
- accept normalized, validated input rather than raw database handles;
- return typed results with provenance, limitations and explicit errors;
- preserve source identifiers and timestamps without inventing missing values;
- be deterministic where its function is deterministic;
- define timeout, cancellation, size and concurrency limits;
- be safe to retry or explicitly declare non-idempotent behavior;
- avoid hidden network access and telemetry;
- never mutate financial truth or release a HOLD.

## 4. Cross-language choices

Node.js 22 ESM is the current observed application runtime. It is the default orchestration and domain boundary, not a mandate that every component use JavaScript.

A non-JavaScript worker is acceptable only if:
1. its capability cannot be delivered safely and economically in the existing runtime;
2. the worker is isolated behind a stable contract;
3. the runtime, container, patching and operational burden are documented;
4. serialization and failure behavior are tested;
5. the worker can be replaced without changing domain semantics.

Do not translate source code simply to obscure its origin. Language migration is an engineering decision and does not remove license or attribution obligations.

## 5. Service boundary requirements

For a separately deployed component, record:
- exact image/package digest and upstream commit;
- license and hosted-service rights;
- API schema and version compatibility;
- authentication and authorization;
- network ingress/egress allowlist;
- customer data classes sent and received;
- encryption in transit and at rest;
- retention, deletion and backup behavior;
- secrets handling and rotation;
- logs/telemetry content;
- timeout, retry, circuit-breaker and queue behavior;
- resource limits and cost owner;
- availability and recovery objective;
- upgrade, rollback and exit plan.

A service boundary is not a license loophole. The component's license still requires review.

## 6. Financial authority separation

External components may return:
- mapping suggestions;
- anomaly candidates;
- duplicate candidates;
- process/variant summaries;
- extracted document fields;
- evidence-quality warnings;
- workflow recommendations.

They may not directly:
- set ACCEPTED or ISSUED;
- change marketplace-confirmed status;
- release or resolve a HOLD;
- issue or amend financial documents;
- initiate marketplace writes or uploads;
- silently discard rejected/unmatched rows;
- upgrade a candidate into a confirmed finding without the designated InvoiceGuard oracle.

All recommendations must be reviewable, traceable and reversible.

## 7. Data locality and AI

Default: financial data remains inside the authorized InvoiceGuard environment.

Before any external model, hosted API, telemetry endpoint or remote worker receives customer data, require:
- explicit authorization;
- data minimization and redaction;
- documented purpose and fields;
- retention/deletion terms;
- access control and encryption;
- customer-facing disclosure where required;
- an opt-out or local alternative where feasible.

No external AI transmission is enabled by implication.

## 8. Integration acceptance checklist

- [ ] Candidate has APPROVED gate state.
- [ ] Exact source version and digest pinned.
- [ ] License and transitive dependencies cleared.
- [ ] Required notices committed.
- [ ] SBOM updated.
- [ ] Adapter contract versioned.
- [ ] No unauthorized network/data path.
- [ ] No direct financial-authority writes.
- [ ] Limits, cancellation and failure behavior tested.
- [ ] Adversarial and malformed inputs tested.
- [ ] Performance benchmark compared with baseline.
- [ ] Existing test suite and financial invariants preserved.
- [ ] Independent review completed.
- [ ] Upgrade and removal plan documented.
