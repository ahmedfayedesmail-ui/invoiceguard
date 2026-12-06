# Independent Review — Shared Source Envelope Contract (PR #11)

**Review date:** 2026-12-06  
**Reviewed branch:** `feat/source-envelope-contract-v1-20261206`  
**Reviewed HEAD:** `1899a5a94ced6f436aa82382e24ca429d4e135f8`  
**Review scope:** source envelope builder/verifier, row identity, coverage semantics and integrity limits. Read-only review; no code changes made.

## Executive decision

**KEEP DRAFT — PROMISING CONTRACT, NOT YET AN AUTHENTICATED OR COMPLETE SOURCE-EVIDENCE GUARANTEE.**

The current shape is a strong common ingestion contract: canonical JSON, a 25 MB creation limit, a 20,000-record limit, tenant-scoped source record IDs, parser/mapping provenance, stable row locators, per-row dispositions, and content digests. The envelope must be described as a *content-integrity/provenance manifest*, not a signed or independently authenticated evidence artifact. A few validation/contract boundaries need closing before it becomes the canonical adapter contract.

## Findings

### P1 — Coverage completeness depends on the adapter's independently computed count

**Path:** `src/ingestion/envelope.js`, `createSourceEnvelope()`.

The builder validates that `expectedRecordCount === records.length` and then derives `coverage.complete = true`. The envelope itself does not parse the artifact or count physical source rows; it cannot know whether the supplied parser omitted rows and then supplied a matching lower expected count. Therefore the coverage guarantee is conditional on the adapter independently deriving the expected source-record count from the original bytes under an explicitly documented row-counting policy (headers, blank lines, comments, continuation records and malformed rows included/excluded as appropriate).

Required contract wording: every adapter must compute the source-record count independently from the parsed output, preserve a source locator and disposition for each source record, and pass that independently derived count. The common contract should not imply that the envelope independently proves complete extraction.

### P2 — The verifier does not enforce the 25 MB artifact-byte ceiling

**Path:** `src/ingestion/envelope.js`, `verifySourceEnvelope()`.

Creation rejects artifacts above `SOURCE_ENVELOPE_MAX_BYTES`, but verification only checks that `artifact.byteLength` is a positive safe integer. It does not reject a manifest that claims a byteLength larger than the hard 25 MB ceiling. The verifier should apply the same bound as the builder. It cannot recompute the artifact SHA or verify the byteLength without receiving the original artifact bytes, but it can reject metadata outside the declared contract.

### P2 — A 25 MB source file / 20,000 rows does not bound normalized envelope size

**Path:** `src/ingestion/envelope.js`, `createSourceEnvelope()`.

The builder caps source artifact bytes and record count, but each `normalized` payload can contain arbitrary strings/nested data. A 20,000-record envelope could therefore be much larger than the 25 MB artifact ceiling and consume unbounded memory/storage. Add a hard cap for each normalized record and/or the canonical serialized envelope size, reject before returning the envelope, and test the maximum-boundary behavior.

### P1 — SHA-256 envelope hash is not a publisher signature or authenticity proof

**Paths:** `src/ingestion/envelope.js`, `verifySourceEnvelope()`.

The envelope uses unkeyed SHA-256 digests. This detects accidental or unauthorized mutation only when the verifier already trusts the stored digest or obtains it through an independent trusted channel. Anyone able to replace the envelope can change its data and recompute the digests. It does not prove who created the manifest, whether the source came from the named bank, whether the parser ran honestly, or whether a row hash was correctly derived from the original artifact. That is an intentional limitation of a content-addressed manifest, but it must be explicit in docs and APIs. Do not call this signed, authenticated, tamper-proof or legally conclusive evidence. Add signing/independent anchoring only as a separate, reviewed layer.

### P2 — The verifier cannot bind row hashes back to the original artifact bytes

The builder computes the artifact SHA from `artifactBytes`, but the returned envelope does not retain the artifact bytes. The verifier receives only the manifest and cannot independently recompute the artifact SHA or each `rawRecordHash`. That is acceptable if a higher-level import service stores the original artifact under immutable content-addressed storage and verifies the bytes/row locators at ingestion time. The storage binding and retention contract are not part of this PR and must be defined before describing the manifest as verifiable against an original source file.

### P2 — Opaque tenant reference needs a concrete privacy contract

The code accepts any non-empty `tenantScopeRef` up to 100 characters. It does not enforce that this is an opaque, non-PII reference. Document the generation method and prohibit seller names, email addresses, tax IDs or direct personal identifiers. The tenant reference should be stable enough for deterministic tenant-local identity while not allowing cross-tenant correlation or leaking the canonical seller ID.

## Positive controls observed

- Canonical JSON rejects undefined, non-finite numbers, unsafe integers, cycles, sparse arrays, accessors, symbols and non-plain objects.
- Row identity includes tenant scope, exact artifact SHA, source locator and raw-record hash, preventing same-source rows from sharing IDs across two different tenant scopes.
- The code hard-caps creation and verification at 20,000 records and caps artifact bytes at creation at 25 MB.
- Duplicate source locators are rejected.
- Accepted, rejected, review and ignored dispositions are counted explicitly.
- Normalized and source-period values are copied into the envelope so later adapter mutation does not change the result.
- No artifact bytes are persisted or exposed in the envelope function itself.

## Required close-out gates

1. State clearly that complete coverage is asserted by the adapter's independent source count, not proved by the envelope alone.
2. Apply the 25 MB byteLength check during verification as well as creation.
3. Bound normalized payload and complete serialized envelope size.
4. Describe SHA-256 as integrity/checksum, not publisher authentication; define the separate signing/anchor boundary.
5. Define immutable artifact storage and how artifact/row hashes are verified against original bytes.
6. Define an opaque tenant-scope reference generation policy and test it.
7. Run CI against the latest PR HEAD and an independent adapter integration test.

## Scope boundary

This is not a legal-evidence certification, signed publisher identity, proof of extraction correctness, production storage design, security certification or permission to persist customer data. No source code was copied from third parties, no external data was used, and no production data or main-branch changes were involved.
