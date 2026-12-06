# Preliminary Component Review — TigerBeetle (#10)

**Review status:** PRELIMINARY — repository, license and selected documentation/client-path inspection only. No source copied, package installed, cluster created, upstream test suite run, or InvoiceGuard benchmark performed.  
**Review date:** 2026-12-06  
**Reviewed upstream commit:** `b5958419b082656de469499cc16f5cd2e3157033`  
**Upstream branch:** `main`

## A. Identity

- Candidate ID: 10
- Project: TigerBeetle
- Canonical upstream: https://github.com/tigerbeetle/tigerbeetle
- Intended capability: a purpose-built, strongly consistent database for high-volume financial debit/credit transactions.
- Reviewed exact paths:
  - root `LICENSE`
  - root `README.md`
  - `docs/concepts/safety.md`
  - `docs/concepts/debit-credit.md`
  - `docs/concepts/oltp.md`
  - `src/clients/go/LICENSE`
  - `src/clients/go/README.md`
- Only the Go client license/path was inspected as a possible integration surface. No exhaustive scan of other client SDKs, generated code, models, fixtures or embedded assets was performed.

## B. Proposed use

- Primary path: **IDEAS-ONLY / DEFER**. No database, SDK, binary or service integration is approved by this review.
- TigerBeetle's target is authoritative OLTP: recording transfers between accounts. It is not an invoice OCR/parser, bank import pipeline, reconciliation matcher, ERP connector or document evidence system.
- Useful concepts to study independently:
  - strict serializability for value-moving transactions;
  - stable client-generated transfer IDs and end-to-end idempotency;
  - two-phase pending/posted transfer semantics;
  - exact debit/credit accounting and immutable transfer identity;
  - fault-injection and durability as first-class test requirements.
- Existing InvoiceGuard overlap: InvoiceGuard's current value is invoice/document validation, seller reconciliation, evidence lineage and exception handling. It does not currently custody customer funds or need a separate real-time account-balance system.
- Expected benefit today: architectural inspiration and test scenarios only. A clean-room invariant suite avoids creating another authoritative store.
- A future use would require an explicit product decision to build a financial account/balance ledger, not merely a reconciliation feature.

## C. License and provenance

- Root `LICENSE` is Apache License 2.0.
- The inspected Go client subtree contains its own `src/clients/go/LICENSE`, also Apache License 2.0. This confirms the inspected Go client path has a separate license file; it does not clear uninspected SDKs or other subtrees.
- Apache-2.0 conditions include retaining the license and required notices, documenting modified files, and its contributor patent grant/termination provisions. It does not grant trademark rights.
- No complete per-file license inventory, third-party notice closure, SBOM, dependency license scan or model/asset review was performed.
- Root repository is primarily Zig and the inspected Go client requires Go >=1.26. The README says Linux >=5.6 is the only supported production environment.
- No packaged release binary, npm wrapper, client code or other artifact has been approved for redistribution.
- License scanner/version/date: not run.
- Rights status: **NOT CLEARED FOR INTEGRATION** pending file-level and dependency closure. The two inspected license files are Apache-2.0.

## D. Security and maintenance

- Repository is active at the review date; the latest inspected commit is from 2026-12-04.
- The safety documentation describes strict serializability, one-at-a-time transfer execution, client-generated unique 128-bit transfer IDs, at-most-once processing under retries, and a replication/consensus design.
- The same documentation recommends a multi-replica high-availability deployment across cloud providers for maximum resilience. This is a substantial infrastructure and operational commitment.
- The system is designed to be a system of record for real-world value transfers. That is a stronger and different authority boundary from InvoiceGuard's current invoice/evidence domain.
- Security review not performed: no current advisory/CVE sweep, dependency scan, binary verification, runtime attack test, deployment threat model or cluster recovery drill.
- Main risks for InvoiceGuard: duplicated financial source of truth, incorrect debit/credit account mapping, non-idempotent adapter behavior, cluster and data durability ownership, operational complexity, cross-system consistency and irreversible real-value effects if used beyond a sandbox.
- If reconsidered, require a sandbox-only proof, strict tenant/account mapping, reconciliation against an independent oracle, deterministic retries, cluster quorum/failure tests, backup/restore drills and an explicitly approved authority model.

## E. Engineering validation

- Core implementation: Zig. Inspected Go client requires Go >=1.26. Production server support documented as Linux >=5.6.
- InvoiceGuard runtime: Node.js 22 ESM; a direct dependency is not available. Any integration would need a separately maintained service or carefully supported client process.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- No cluster was started and no financial transaction was submitted.
- The reviewed documentation establishes design intent and declared guarantees, not independent validation of those guarantees for InvoiceGuard's workload.
- No customer data used; no external processing enabled.

## F. Decision

- Gate state: **DEFERRED / IDEAS-ONLY**.
- Decision: do not integrate TigerBeetle into the current InvoiceGuard roadmap.
- Rationale: it is a strong specialist OLTP ledger, but its core responsibility is not one of InvoiceGuard's immediate gaps. Introducing it would create a new authoritative financial store and high-availability infrastructure burden without improving invoice parsing, payment reconciliation or exception resolution in a measured way.
- Revisit only if InvoiceGuard deliberately becomes an account/balance/payment-ledger product and the owner approves that authority boundary and operating model.
- No copy/adaptation manifest: no code copied.
- No owner approval or production integration is implied by this preliminary assessment.
