# Preliminary source review — tiedout

**Catalogue ID:** 02  
**Upstream:** https://github.com/GillMacedo/tiedout  
**Branch/ref reviewed:** `main`  
**Pinned upstream HEAD:** `2883375df176e79e95e50e02c2de6f0414184962` (author date 2026-11-02)  
**Review type:** Read-only source and repository metadata inspection  
**Review date:** 2026-12-06  
**Status:** PRELIMINARY — no code copied; no tests executed.

## Decision snapshot

- **Source report disposition:** PILOT.
- **Preliminary InvoiceGuard recommendation:** SMALL P0/P1 COMPARISON CANDIDATE; likely useful as a conservative CSV reconciliation reference.
- **Acquisition path under consideration:** ADAPT only for narrowly scoped matching/parsing logic after review; otherwise use as a benchmark/reference.
- **Current gate:** TECHNICAL-REVIEW.
- **Copy/integration approval:** NOT APPROVED.

tiedout is attractive because its implementation is TypeScript/ESM and targets Node.js 22.19+, close to InvoiceGuard's observed Node.js 22 ESM runtime. It has a deliberately cautious classification model: matched, likely, review, unmatched. However, it is a small CSV-oriented bookkeeping tool, not a general multi-currency financial reconciliation platform.

## Exact source evidence inspected

| Upstream path | Blob SHA | What was inspected |
|---|---|---|
| `LICENSE` | `0c7e2ac225aca46865eeedeecf54215de23083a3` | MIT text; copyright Giulliano Macedo 2026. |
| `package.json` | `00464270e8779eec8cbe175ea6ffc226969197d5` | Version 0.1.1, MIT, Node >=22.19, build/test scripts and dev dependencies. |
| `src/match.ts` | `facff4f6c0a9d0803a2445f4d9fbfcc6473c228b` | Matching, tie handling, grouped invoice subsets, duplicate review. |
| `src/values.ts` | `5f40b3d807454dc180e3061e37d9044141cb50e1` | Integer-cent parser/formatter and conservative date detection. |
| `src/load.ts` | `26d0451124e4d4260b1f35954f6a909545224651` | CSV header detection, row-level skip reasons, currency and date mapping. |
| `src/server.ts` | `e93197e7a770d09ae7af3871bc46a0d8b2b68168` | Read-only MCP tools and result transmission semantics. |
| `tests/load.test.ts` | `4999710f7ec4074c4e8ea678681a8dd2875ae5f7` | CSV parsing, locale/date ambiguity and skipped-row tests. |
| `SECURITY.md` | `969823c2d27e36498f507f3cda6b016573c31f6b` | Vulnerability reporting guidance. |
| `README.md` | `55a09f375ee85603d84723b133ef21e4c9d9aec1` | Declared scope and product limitations. |

The MIT notice must be preserved in any permitted copy. The dependency/license review is incomplete. In particular, MCP SDK, Zod, esbuild and any bundled output need a dependency and distribution review even though they appear as development dependencies in the manifest.

## Technical observations

### Strengths

1. **Runtime alignment:** TypeScript/ESM with Node >=22.19 and `node --test` scripts aligns better with InvoiceGuard's observed runtime than a Go or Python service.
2. **Money representation:** amounts are integer minor units (cents) and the parser checks JavaScript safe-integer bounds. The current design assumes two decimal places.
3. **Date ambiguity:** the loader inspects the whole date column and errors when it cannot distinguish day-first from month-first instead of guessing silently.
4. **Row accounting:** the loader returns explicit skipped-row reasons for missing dates, invoice numbers or invalid amounts.
5. **Conservative matching:** it snapshots candidate matches before assignment so ties do not become first-row-wins decisions. Amount-only matches go to review. A unique subset of invoices can be classified as likely rather than confirmed matched.
6. **Adversarial/property-style coverage:** the inspected matching tests include tie behavior, possible duplicate payments, subset ambiguity, currency mismatch and 300 seeded randomized rounds asserting that each row lands in one place only.

### Material constraints and privacy issue

- The README explicitly says the tool is CSV-only, assumes two decimal places, does not convert currencies and does not track partial payments across runs. It has not been tested against every bank's real exports.
- Its matching model is bank statement lines against open invoices/bills; it does not establish the larger InvoiceGuard document/marketplace/settlement lifecycle.
- Different currencies do not match. This is safer than cross-currency guessing, but not an FX/revaluation solution.
- **MCP privacy:** `src/server.ts` returns names and amounts from source files to the MCP client. The README warns that these results reach whichever AI model the MCP client uses. The CLI is described as local/no-network; the MCP path is not equivalent to keeping data exclusively inside InvoiceGuard. Do not enable MCP transmission by default. Any such route requires explicit user/customer authorization and data-flow review.
- A TypeScript dependency overlap does not eliminate the need to inspect code provenance, exact license scope and bundled artifacts.

## Required next proof

1. Re-run the upstream test suite on a pinned commit; capture exact command, Node version and full TAP output.
2. Compare its parser against InvoiceGuard files with decimal comma, thousands separators, parentheses negatives, currency symbols, zero-decimal and three-decimal currencies, very large values and malformed rows.
3. Test date ambiguity, timezone behavior, missing dates, header/title/footer variations and encoding against the InvoiceGuard ingest contract.
4. Extend matching tests to partial payments across imports, reversals, chargebacks, refunds, settlement batches, duplicate statements, many-to-many allocations and deterministic replay.
5. Confirm that candidate ambiguity stays review-only and never influences InvoiceGuard's ACCEPTED/HOLD/RELEASE authority.
6. Verify no network access in CLI mode and keep MCP disabled unless the data-transfer consent boundary is explicit.
7. Complete dependency license/SBOM/security review before copying or bundling any source.

## Final preliminary decision

**PILOT as a focused TypeScript benchmark/reference; do not integrate as the financial core.** It may be useful for its cautious CSV matching and review semantics, but its stated limitations leave important InvoiceGuard requirements unresolved.

**Evidence limitation:** Read-only GitHub source inspection only. No install, build, tests, security scan, license scan, SBOM, benchmark or integration was executed.
