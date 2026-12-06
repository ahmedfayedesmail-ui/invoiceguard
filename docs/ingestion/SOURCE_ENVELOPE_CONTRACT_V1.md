# Source Envelope Contract v1

**Status:** Draft engineering contract. It is not a production import service and does not persist files or records.

## Purpose

Every future ingestion path (seller upload, accounting export, marketplace report, bank feed, ERP connector, API import or controlled manual entry) must produce one common, versioned provenance envelope before data can enter a financial domain.

The envelope is the boundary between a source-specific adapter and InvoiceGuard-owned domain processing. Source adapters may differ; identity, lineage, coverage and integrity semantics must not.

## Required provenance

An envelope binds:

- An opaque, stable tenant-scope reference. It must not be a seller email, bank account number or other direct personal identifier. Record IDs are scoped with this reference so identical files from different workspaces do not produce correlatable record IDs.
- The exact source artifact SHA-256 and byte length.
- Source channel, source system, capture timestamp and optional account/import/period references.
- Parser ID, parser version, output-schema ID and mapping-profile version.
- Every source record, including rejected, review-only and intentionally ignored records.
- Each record's source locator, raw-record digest, normalized payload digest, disposition and structured issues.
- Coverage totals and a SHA-256 envelope digest.

The expectedRecordCount field is mandatory and must come from the adapter's structural scan of the source, not be copied from the normalized records array. The adapter must emit one disposition for every source record. A row is never silently dropped. Duplicate source locators are refused.

Record identity is derived from the tenant-scope reference, artifact digest, source locator and raw-record digest. It is deliberately separate from normalized-record identity: a new mapping/parser version can produce a different normalized result while still referring to the same source occurrence.

## Financial data rules

The shared contract is format-neutral, but finance adapters must not pass binary floating-point values as monetary facts. Use an exact representation such as:

    { "amountMinor": "12345", "currency": "EUR", "currencyExponent": 2 }

The exponent and its source/version must be explicit. Currency conversions are separate, versioned events with source, timestamp and rate provenance. Unknown or not-applicable currency precision must remain unresolved; never silently default it to two decimals.

## Integrity and trust boundary

The builder enforces a hard 25 MiB artifact ceiling and a hard 20,000-source-record ceiling. A caller may configure a lower per-import byte ceiling, but cannot raise the hard byte or record limits. The record ceiling bounds the amount of per-row hash/provenance work in one envelope. Higher-volume ingestion must be split into bounded artifacts or handled by a separately reviewed streaming contract.

The envelope builder hashes artifact bytes in memory; it does not persist or expose those bytes in the returned envelope. The storage adapter responsible for retention must choose tenant-scoped encrypted object storage, lifecycle/retention controls, backup/restore, access logging and deletion behavior before real financial files are retained.

The SHA-256 envelope digest detects accidental or unauthorized changes only when compared with a trusted previously stored digest. It is **not a digital signature**, does not prove who uploaded the file, does not prove that the source system authored it, and does not create external immutability. Do not describe this contract as a sealed audit record or legal proof.

The rawRecordHash is supplied by the source adapter. The adapter must compute it from the exact source record bytes or a documented deterministic source-record representation. The generic contract can validate its format and bind it into identity; it cannot reconstruct a row from the artifact because raw bytes are deliberately not stored here.

## What this slice does not do

- No HTTP route, upload UI, database migration, persistence, queue, lease, retry, idempotency registry or commit workflow.
- No automatic domain writes, invoice state changes, bank reconciliation or payment allocation.
- No raw artifact retention, encryption-at-rest implementation, malware scanning, OCR or archive extraction.
- No source authenticity, signer identity, trusted timestamp or cryptographic signature.

These concerns belong to the next ingestion slices and must be designed against the real hosting/storage/security model, not guessed into this pure contract.

## Verification

The contract tests cover canonical JSON, artifact hashing, parser/source provenance, all-record coverage, duplicate source locators, normalized and raw digests, deterministic identity separation, tamper detection, and unsupported JavaScript values. CI remains the execution gate.
