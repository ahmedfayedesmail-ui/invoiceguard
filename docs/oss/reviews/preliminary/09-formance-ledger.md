# Preliminary Component Review — Formance Ledger (#9)

**Review status:** PRELIMINARY — repository and selected source-path inspection only. No source copied, package installed, binary executed, upstream test suite run, or InvoiceGuard benchmark performed.  
**Review date:** 2026-12-06  
**Reviewed upstream commit:** `100aca4c69f7250111f37fdd87d9309515ed95ea`  
**Upstream branch:** `main`

## A. Identity

- Candidate ID: 9
- Project: Formance Ledger
- Canonical upstream: https://github.com/formancehq/ledger
- Repository description: programmable open-source core ledger for fintech.
- Reviewed exact paths:
  - `LICENSE`
  - `go.mod`
  - `README.md`
  - `docs/technical/architecture/subsystems/admission/idempotency.md`
  - `docs/technical/audits/accounting-invariants.md`
  - `docs/technical/architecture/subsystems/storage/storage.md`
  - `internal/adapter/http/handlers_create_transaction.go`
  - `internal/adapter/http/handlers_idempotency_key_test.go`
  - `internal/proto/commonpb/posting.go`
  - `docs/technical/architecture/subsystems/api/atomic-ledger-creation.md`
- Intended capability: an authoritative double-entry posting ledger for applications that track asset ownership and money movement.

## B. Proposed use

- Primary path: **IDEAS-ONLY / DEFER**. No package, binary, or service integration is approved by this review.
- Commercial and hosted InvoiceGuard use is the intended product context, but the proposed fit does not justify introducing this ledger.
- Formance Ledger is not a bank-statement parser, invoice extractor, marketplace connector, or reconciliation matcher. Its main job is to record balanced transactions, account/asset ownership and ledger state.
- Useful architectural concepts to study independently:
  - exact posting amounts and asset/color dimensions;
  - independently defined accounting invariants;
  - idempotency keys with payload-hash conflict detection;
  - immutable transaction/reversal history;
  - explicit atomic write and replay boundaries.
- Existing InvoiceGuard overlap: InvoiceGuard already issues invoices, maintains seller-scoped audit history, imports operational evidence and is building a deterministic reconciliation flow. Adding a second authoritative ledger would require a separately approved chart of accounts, posting policy, correction/reversal model, account lifecycle, event retention, restore and operational ownership.
- Expected benefit today: architectural reference for testing conservation and duplicate-write behavior, not a measured product capability gain. A clean-room test oracle is safer and much smaller than importing this system.

## C. License and provenance

- Root `LICENSE` at the reviewed commit is MIT, copyright Formance Solutions (2021-present). The text permits commercial use, modification, distribution and sale subject to retaining the copyright and permission notice.
- No per-file license scan was completed. Root MIT must not be interpreted as a blanket clearance of every nested, generated, vendored or third-party asset.
- The module is `github.com/formancehq/ledger/v3`.
- The inspected `go.mod` declares Go **1.27.0** and toolchain **go1.27.3**. It has a large dependency graph spanning Raft/etcd, Pebble, PostgreSQL/pgx, ClickHouse, Kafka/Sarama, NATS, AWS/Azure SDKs, OpenTelemetry and many additional packages.
- No dependency lock/SBOM or transitive license scan was performed. No build scripts, release binaries, container image, bundled assets or submodules were exhaustively inspected.
- The root license alone is not sufficient to approve commercial distribution of a packaged deployment. Exact release artifacts and their embedded notices/dependencies would require separate review.
- Required root notice: retain the MIT LICENSE and applicable copyright/permission notices if any permitted copy is distributed.
- Patent terms: the inspected MIT text contains no separate express patent grant. Trademark rights are not granted.
- License scanner/version/date: not run.
- Rights status: **NOT CLEARED FOR INTEGRATION**. Root license appears permissive; full dependency and artifact closure has not been reviewed.

## D. Security and maintenance

- Repository is active at the review date; the latest inspected commit is from 2026-12-05.
- Architecture documentation describes a replicated Raft WAL, snapshots, a shared storage layer, durable application state, replay/recovery and idempotency persistence.
- The README presents Ledger as a standalone service or part of a larger platform. Its operational shape is a separate distributed financial system, not an embeddable Node library.
- Idempotency documentation describes system-level keys, BLAKE3 request-content hashes, conflict detection for same key/different content and a configurable TTL (documented default 24 hours).
- Security review not performed: no current advisory/CVE sweep, container review, install-script review, auth configuration test, threat-model verification or runtime test.
- Main risks for InvoiceGuard: introducing a second source of financial truth; misconfigured account/asset mapping; duplicate or replayed posting; event/data retention and restore complexity; operator burden; additional cloud/messaging/database services; and accidental customer-data replication into a service that is not currently required.
- If later reconsidered, require isolated deployment, tenant-scoped authorization, data minimization, strict network policy, backup/restore drills, metrics/alerts, documented service ownership and an independent accounting-oracle comparison.

## E. Engineering validation

- Language/runtime: Go 1.27.0 / toolchain 1.27.3 at the reviewed ref; InvoiceGuard's core is Node.js 22 ESM.
- Compatibility: requires a separate Go service/process boundary; not a direct dependency of the existing Node application.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- Exact API behavior was inspected only at selected HTTP transaction creation and posting decode paths. The selected code uses an idempotency key and exact unsigned decimal posting amounts; this is not a full validation of the complete product contract.
- The inspected accounting audit defines an independent arbitrary-precision oracle for conservation by ledger/account/asset/color. This is valuable as a design reference, but does not demonstrate InvoiceGuard compatibility.
- No customer data used; no network service activated; no financial state changed.

## F. Decision

- Gate state: **DEFERRED / IDEAS-ONLY**.
- Decision: do not adopt Formance Ledger as an InvoiceGuard dependency or service for the current product scope.
- Rationale: strong financial-ledger architecture, but the product is not currently operating a custody/balance ledger. Its large Go 1.27 service and dependency/infrastructure footprint would add a new financial authority and operational failure domain without proving a matching, extraction or customer-workflow improvement.
- Revisit only if InvoiceGuard product scope explicitly expands to authoritative double-entry accounts/balances or payment custody, and only after an owner-approved architecture decision and full legal/security/operational review.
- No copy/adaptation manifest: no code copied.
- No owner approval or production integration is implied by this preliminary assessment.
