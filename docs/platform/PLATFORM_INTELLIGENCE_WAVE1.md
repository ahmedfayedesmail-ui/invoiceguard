# InvoiceGuard Platform Intelligence — Wave 1

Status: draft implementation for review. No production deployment or database migration has run against a live customer database.

## Scope delivered in this branch

### Process Intelligence (WITNESS-derived)
- Vendored WITNESS process-analysis modules pinned to `fc3d28099213277d05dfc1994dd00a564dbcc5c2`.
- Supports CSV event logs with explicit column mapping, XES XML, OCEL 2.0 JSON, and an adapter from InvoiceGuard's issue projection.
- Adds event-log quality gates, variants, directly-follows model discovery, cycle/wait-time summaries, optional conformance checking against a supplied reference model, optional run-to-run variant drift, and English/Spanish/Arabic insights.
- OCEL 2.0 is retained as object-centric. A case projection is produced only when the caller explicitly provides `caseObjectType`.
- Incomplete/ambiguous logs are non-comparable. Analysis is read-only and does not change financial or invoice state.

### Bank statement preview and payment linking
- Adds a confirmed-mapping parser for delimited bank statements (CSV/semicolon/tab/pipe).
- Supports signed amounts, explicit debit/credit mappings, or separate credit/debit columns; ISO, DMY, MDY dates; and currency-specific 0/2/3 minor-unit precision.
- Produces exact-reference suggestions against invoices belonging to the authenticated seller.
- Results are advisory. Amount/currency/reference conflicts are surfaced; no invoice is marked paid, reconciled, accepted, or changed. Nothing is persisted.

### Invoice text candidates
- Adds multilingual label-based extraction preview for text already extracted from a document.
- It is not a PDF parser and does not perform OCR. It returns line-level candidates only, never creates an invoice.

### Evidence
- Adds a portable WITNESS-format evidence bundle for InvoiceGuard's existing hash-chained issued-document audit rows.
- Verifies the InvoiceGuard chain before export and can add Ed25519 publisher signing when both signing and public-key configuration are supplied.
- A valid local hash chain is not equivalent to external immutability or proof that the underlying business event occurred. Unsigned output is explicitly unauthenticated.

### Access policy
- Adds tenant-scoped platform memberships and deny-by-default platform API permissions.
- Existing seller-linked accounts are backfilled as their seller's owner; new members receive explicit roles.
- The new platform endpoints enforce these roles. Existing InvoiceGuard issuance/marketplace routes are not yet migrated to the new role policy in this wave.

## Routes
- `POST /api/platform/process/analyze` — requires `process:analyze`; preview only.
- `POST /api/platform/bank/preview` — requires `bank:preview`; parse and exact-reference suggestions only.
- `POST /api/platform/documents/extract-text` — requires `documents:extract`; text candidate preview only.
- `POST /api/platform/evidence/export` — requires `evidence:export`; portable audit evidence JSON.
- `GET /api/platform/access/members` — requires `access:read`.
- `POST /api/platform/access/members` — owner-only `access:manage`; grants an existing registered user a seller-scoped role.

All platform routes require an authenticated session and an explicit seller membership. Cross-tenant invoice lookups are seller-scoped.

## Deliberately not claimed as integrated
- No PDF-byte parsing or OCR engine has been installed.
- No ACH/NACHA, ISO 8583, FedWire or SEPA payment-file parser has been embedded. Moov libraries remain candidates pending pinned-code and dependency/SBOM review.
- No automatic payment matching, partial settlement allocation, FX conversion, ledger posting, invoice-paid transition or marketplace write has been implemented.
- No ERP/bank live connector has been activated. This branch adds controlled import/preview interfaces, not external credentials or network connections.
- No user-facing UI pages for these APIs have been added yet.
- The membership schema migration runs only when this branch's application starts; no live customer database was touched during implementation.

## Verification boundaries
Tests in `test/platform-intelligence.test.js` use synthetic fixtures. They do not constitute a security audit, tax/legal review, bank certification, real statement validation, OCR accuracy benchmark, or production-readiness approval.
