# Independent Review — Platform Intelligence Wave 1 (PR #9)

**Review date:** 2026-12-06  
**Reviewed branch:** `feat/platform-intelligence-wave1-20261206`  
**Reviewed HEAD:** `a00ccee0c383b476dbf220b514cb109d72bfd139`  
**Review scope:** read-only review of tenant authorization, bank preview, process/text previews, evidence export and WITNESS provenance. No code was changed by this review.

## Executive decision

**KEEP DRAFT — NOT APPROVED FOR MERGE OR PRODUCTION.**

The process-analysis and evidence-export direction is useful and remains advisory. Two implementation blockers were found in the current source: (1) the bank preview parser assumes two minor units for every three-letter currency except a small zero/three-decimal list, and (2) the membership upsert can overwrite an existing owner's role in a multi-owner legacy state. WITNESS-derived code also needs a narrowly scoped permission record and contributor-rights closure before commercial distribution. The separate PR #10 bank parser has a stronger pinned ISO 4217 precision source and should be the sole parser candidate rather than retaining two competing implementations.

## Findings

### P1 — Bank currency precision is incomplete and defaults unknown codes to two decimals

**Path:** `src/platform/bank-statement.js`  
**Relevant functions:** `currencyMinorUnits()`, `parseBankStatement()`, `parseMoneyMinor()`.

The implementation recognizes a small hard-coded set of zero-decimal currencies and three-decimal currencies, then returns 2 for every other string. The parser only checks that a currency field is three uppercase letters; it does not establish that the code is an assigned ISO 4217 currency. Four-decimal ISO codes are not represented. This means an unknown/fictitious three-letter value can be accepted as a two-decimal currency, and a legitimate currency outside the two exception lists can be interpreted with the wrong precision or rejected for the wrong reason.

This is unsafe for financial comparison. Do not use the Wave 1 parser for matching or amounts. Prefer the isolated parser in PR #10, which uses an explicitly pinned SIX Group ISO 4217 List One snapshot and retains unknown/N.A. codes as unresolved. Before this route is merged, replace/de-duplicate the old parser with the approved shared parser or remove this bank route from PR #9. Do not maintain two divergent currency-precision tables.

### P1 — Membership grant can change an existing owner's role

**Paths:** `src/platform/access.js`, `src/app.js` (platform member grant route).

`grantPlatformMembership()` performs an UPSERT that replaces `role` on conflict. The route blocks the requesting user from changing their own membership, and blocks the target only when they are attached to a different seller. It does not reject an existing target membership whose current role is `owner` when the target is another account in the same seller workspace. In a legacy workspace with more than one `users.seller_id` account, one owner could accidentally demote another owner through the member-grant endpoint. The same issue exists for direct callers of the exported function.

Required correction before merge: existing `owner` memberships must be immutable through ordinary member grants; define a separate, explicit owner-transfer operation if owner transfer is ever supported. Add a regression test for another existing owner, not only self-demotion.

### P2 — Migration assumptions need a production-data preflight

**Path:** `src/platform/access.js`, `migratePlatformAccess()`.

The migration backfills every existing `users` row with a non-empty `seller_id` as `owner`. That matches the current legacy account/profile model if every attached user represents the seller owner, but no production data was inspected and no evidence proves there are no shared seller IDs, delegated accounts or historical edge cases. Before applying the migration to a live database, run a read-only inventory for duplicate `seller_id` values, orphan seller references and existing access relationships; produce a deterministic migration report and fail closed on ambiguous cases. No live database was accessed in this review.

### P2 — The new role matrix does not yet govern existing invoice/marketplace APIs

**Paths:** `src/platform/access.js`, `src/app.js`.

The new role check is used for the new `/api/platform/*` endpoints. The source explicitly states that existing invoice issuance and marketplace routes retain their previous authorization path in this wave. That is acceptable only as a clearly bounded internal API-preview phase; it must not be described as complete RBAC or tenant-wide authorization. Before a multi-user rollout, inventory every seller-scoped API and migrate each route to an explicit permission, with cross-tenant negative tests.

### P2 — WITNESS permission is limited to internal review until its exact commercial scope is documented

**Paths:** `src/platform/vendor/witness/LICENSE`, `src/platform/vendor/witness/NOTICE.md`.

The proprietary WITNESS license permits internal testing/evaluation, but Section 3 requires prior written permission for paid hosted/SaaS use and commercial distribution. The NOTICE records the copyright holder's 2026-12-06 project-conversation instruction to reuse selected files in InvoiceGuard. For this private repository review, treat that record as a narrow internal integration/evaluation permission only; it is not a general license for third-party redistribution or paid SaaS. Before WITNESS-derived code is exposed through a commercial product, prepare a separate explicit written grant identifying the exact modules, commercial/hosted scope, duration and distribution rights. The notice itself records a co-author in the source history; their contribution rights and any third-party portions must be separately checked before external redistribution. Keep this PR private and draft until rights are closed.

### Positive controls observed

- `resolvePlatformContext()` looks up membership by both seller ID and authenticated user ID when a workspace is requested; a user cannot select an arbitrary seller just by changing the request parameter.
- Membership permissions fail closed for unknown roles and permissions. `access:manage` is currently limited to `owner`.
- New platform endpoints do not change invoice state, write bank preview suggestions, or claim that extraction candidates are verified invoice facts.
- The process adapter marks source logs incomplete when import defects/scope notes exist and does not invent payment or tax transitions.
- Evidence export verifies the seller's existing audit chain first, uses a temporary directory and removes it in a `finally` block. Unsigned output is explicitly reported as unauthenticated; a hash chain alone does not authenticate its publisher.
- There is no PDF parser/OCR in this wave, no bank/ERP live connection and no external AI transmission in the reviewed paths.

## Required close-out gates

1. Fix the owner-role overwrite path and add a regression test.
2. Remove the duplicate/incomplete bank currency implementation or route it through the pinned parser in PR #10 after controlled branch integration.
3. Complete a read-only migration preflight against a copy of representative legacy schema/data; do not touch production.
4. Keep the permission grant restricted to this private internal review; close co-author and commercial rights before external/SaaS distribution.
5. Run the full CI on the final PR HEAD, then perform independent authorization and data-flow review.
6. Build the UI and end-to-end user journey separately; the current API-only surface is not a customer-validated feature.

## Scope boundary

This review is not a security certification, legal opinion, accounting certification, customer validation or production-readiness statement. Synthetic tests do not prove real-world bank statement correctness. No customer data, production database, production deployment or main-branch write was used.
