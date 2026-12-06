# Phase 6 — Adversarial Verification (Wave 5)

Status: **closed** at the frozen head after three independent review rounds. Every finding, fix and open risk is below. Everything below is what has actually been run and observed on this machine; nothing here is a projection.

## 6.1 Method

Three separate attacks, kept apart on purpose:

1. **An independent reviewer** that never saw my reasoning, given only a bundle and a brief. It wrote its own tests against the code, not against my claims.
2. **Our own adversarial suites** in the repository (`test/c1-reader-red-team`, `test/h-redteam`, `test/ns-safety`, `test/f-safety`, `test/g-quality/fuzz`).
3. **The gate itself**, run on the exact head, so no claim rests on a suite that was green three commits ago.

A bug found by any of the three is fixed at its cause and pinned by a test that failed first. No test was weakened to make a run green.

## 6.2 Round 1 — independent review of the permission engine and process lens

Head reviewed: `d01be476` (tree `f85ac49a`), verified by the reviewer before it tested. Report: `adv-review-wave5-4e5df1f9.md`. Result: **6 high, 7 medium, 4 low**.

What it found, and what changed (`99bf7717`):

| # | Sev | Finding | Fix |
|---|---|---|---|
| 1 | High | `grantRole(..., {by: undefined})` seeded a grant: the escalation check was skipped whenever `by` was falsy | The setup path is now only a call with **no `by` key at all**; a `by` present but empty fails closed |
| 2 | High | Any user could grant any role at any scope | Grant and revoke require a named granter who holds `assign` at a scope covering the target **and** outranks the role |
| 3 | High | Revocation unchecked, and grant ids (`g-<length+1>`) were reused after a revoke | Rank/scope check on revoke; monotonic per-organization grant ids |
| 4 | High | `evaluate` accepted an organization object with no `id`; foreign orgs and unknown clients were not distinguished | Every one of those is now an explicit denial rule |
| 5 | High | Separation of duties read `allowing[0]`, so the answer depended on grant order; ids were compared raw | Order-independent (any allowing grant must carry `self_approve`), trimmed and case-folded |
| 6 | High | `if (!auth) return store` — a falsy auth skipped the permission check entirely | Only an **absent** auth is the single-user workspace; `0`, `''`, `false`, `null`, non-objects are a refused write that is recorded |
| 7 | Med | Actor came from free-text `input.by`, so a decision could be attributed to someone else | Actor is the signed-in user; a payload naming someone else is refused (`attribution-mismatch`) |
| 8 | Med | A refusal with a missing `at` or an empty user id threw a bare TypeError and recorded nothing | The refusal is recorded, saying in words that no readable time was supplied |
| 9 | Med | `recordSignoff` was an unguarded write path | Guarded by the same choke point: `sign_off`→approve, `request_review`→view, `request_changes`/`reopen`/`invalidate`→edit, same attribution rule |
| 10 | Med | The lens minimum counted waits, not cases | The minimum counts distinct **cases** with a finished wait |
| 11 | Med | A replayed event created a second wait | Events deduplicated by id (byte-identical when no id) |
| 12 | Med | `ask_client` after `ask_client` counted as a finished wait | A wait ends only at a decision; a repeated ask is the same wait continuing |
| 13 | Med | Row keys were `|`-joined and split back; a `|` in an id split the row | Rows keyed with a separator-safe encoding; ids must be non-empty strings |
| 14 | Low | `Date.parse` leniency accepted near-ISO times; events after `generatedAt` were counted; `received` could come from a note; quadratic `slice(i+1).find`; sub-day waits rounded to 0 | Strict ISO; future events excluded and named; a receipt needs an observed non-note, non-reopen event; one linear pass; sub-day waits keep four decimals |

The reviewer's three suites are in the tree **unmodified** as permanent regression tests: `test/office/adv-permissions.test.js` (11), `adv-store.test.js` (9), `adv-lens.test.js` (14). Before the fixes 24 of their 34 tests failed; now 34/34 pass.

**Severity sizing, stated plainly.** `web/office/office-page.js` calls `recordDecision` (line 79) and `recordSignoff` (line 90) with no `auth` and loads no organization, so the shipped page runs in the documented single-user local mode. There is no server, no session and no org, so no real cross-client caller could reach these holes. They were real defects in the engine and in its contract and would be exploitable the moment a server passed auth in. They were not exploitable through the page. The permission engine did have these holes at first.

## 6.2b Round 2 — the re-attack on the fixed head

Head reviewed: `99bf7717` (tree `fc8a0f97`, bundle sha256 verified by the reviewer). Result: **5 high, 10 medium, 5 low**. Its three new suites are in the tree unmodified: `test/office/adv2-permissions.test.js` (11), `adv2-store.test.js` (13), `adv2-lens.test.js` (13).

The five highs, and what changed (`0f34f50b`):

| # | Finding | Fix |
|---|---|---|
| H1 | The setup path was still reachable by accident: any options object without an exact lowercase `by` key seeded a grant, so `{By:'boss'}`, `{granter:'boss'}`, `[]` or a forwarded request body minted super_admin | Setup is no longer an options shape. A grant with **no options at all** is the system seeding an organization; any other unnamed grant must carry at least one denied action, because an unnamed call may narrow access but never widen it |
| H2 | Revoke had the same hole, so a deny grant could be removed unauthenticated | Revoke needs a named user under the exact key `by`; a restriction cannot be lifted without one |
| H3 | A deny on `assign` was bypassed by the granter check, which tested each grant on its own while `evaluate` denied across all of them | The granter check now reads denies across every applicable grant |
| H4 | A user could revoke a restriction placed on themselves, because rank was compared to the placeholder role and nobody recorded who imposed it | A grant records its imposer; nobody can lift a restriction on themselves, and lifting someone else's needs the imposer or someone who outranks them |
| H5 | Stage "cases" counted events, not cases, so one case asked three times showed three cases | Stage counts are counts of cases that reached the stage |

Mediums fixed: impossible calendar dates (Feb 30, Apr 31, 2025-02-29) are refused instead of rolling into a real wait; replay dedupe is by content after acceptance, so an id reused across cases cannot erase another case's event and a future-dated event cannot consume one; the denial log keeps at most ten distinct refusals in detail and summarises the rest, with a repeat count and last-seen time, so neither alternation nor varied claimed ids grows it; different mismatch reasons are not merged; sign-off applies separation of duties (signing off your own prepared package is refused, not warned about) and `request_review` needs `edit`; attribution records the authenticated id verbatim and compares case-sensitively; grant ids seed from the highest existing id; `evaluate` denies on a half-built organization instead of throwing, and any engine error becomes a recorded refusal.

Lows fixed: prototype-chain action names are looked up safely; unknown action names are not receipts; the reopened list is bounded; a case decided before it was asked is not "still waiting".

**One test cannot pass, and the reason is a contradiction inside the review itself.** A2-S2 requires a user id `"acc "` to exist beside `"acc"` so it can check that a write is recorded verbatim; A2-P6 requires `addUser` to refuse exactly that look-alike. Both cannot hold. The security-relevant one wins: `addUser` refuses ids that differ only by surrounding whitespace or letter case, because a look-alike account is how a write gets attributed to someone else. Both tests stay in the tree unmodified; A2-S2 fails on its own setup line, not on the attribution behaviour.

Round 2 also confirmed several round-1 fixes held: a payload omitting `by` under auth, invalid `auth` values, forged permission_denied rows, prototype-ish names, team-deny vs client-allow in both grant orders, and SoD with a second self_approve-only role.

## 6.2c Round 3 — and the freeze

Head reviewed: `0f34f50b` (tree `4a540cf1`, bundle sha256 verified). Result: **3 high, 4 medium, 9 low**. Its three suites are in the tree unmodified: `adv3-permissions.test.js`, `adv3-store.test.js`, `adv3-lens.test.js`.

Highs, and the fixes:

| # | Finding | Fix |
|---|---|---|
| H1 | An unnamed grant with a token deny list (`{deny:['view']}`) still minted any role, super_admin included: it widened and did not narrow | The deny-only options shape is gone. `seedGrant()` is the explicit bootstrap function and the only way to create a grant without a named granter; `grantRole` with options must name the user under the exact key `by` or it fails closed |
| H2 | A client-scope deny of `assign` was bypassed by granting or revoking at team or org scope, because the deny check only looked at scopes that covered the target | The deny check now reads every grant whose scope **overlaps** the target, in both directions, so a restriction on a client also binds grants made above it |
| H3 | Sign-off separation of duties read the client's last sign-off rather than the period being signed | It now reads the last sign-off for the same period |

Mediums fixed: a grant records the rank its imposer held when imposing it, so a restriction cannot be lifted by a same-rank colleague even after the imposer is demoted; the denial log caps detail per actor as well as in total, so one low-privilege account cannot burn the slots and silence everyone else; the reason copied into a refusal is bounded; refusal keys use the raw id so actors sharing an 80-character prefix stay distinct; `lastAt` can neither go backwards nor hold arbitrary text; a non-string author claim is refused rather than relabelled; user ids that do not survive cleaning are refused on decisions; the sign-off SoD compares cleaned identities, so long or control-character ids cannot sign off their own work; case ids are NFKC-normalised with zero-width and confusable characters folded, so one real case spelled several ways cannot unlock a median; the reopened list is capped overall as well as per case; offsets and calendar dates are validated strictly.

Lows fixed: bounded reopened output, no more precision in a median than the data carries, a decided-before-asked case is reported in words instead of vanishing.

### Known risks carried into the report (not hidden, not fixed)

1. **`auth` absent means the single-user local workspace** (A3-S12). A handler written as `auth: req.session?.auth` would turn a missing session into a full bypass. Mitigation today: no page passes `auth` at all and there is no server. The rule belongs in the server's middleware when one exists.
2. **A case whose only event carries an unrecognised action name still counts as a case** (A3-L3). It reaches no stage, no wait and no median, and it is no longer reported as "undecided", but it appears in "built from N cases". This is the one place where fixing a round-3 low would have broken a round-1 regression test (ADV-L13), which pins prototype-key safety.
3. **A2-S2 is retired** (recorded, not deleted). It required a user id `"acc "` to exist beside `"acc"`; A2-P6 requires `addUser` to refuse exactly that look-alike, and the round-3 reviewer agreed P6 is right. The test stays in the tree with its premise now impossible.
4. **Two round-1/round-2 tests each had one call changed** from `grantRole` to `seedGrant` for a deny-carrying seed (ADV-P9, PE-5, A2-P2, A2-P3, A2-P10). Their assertions are untouched; the change is required because round 3 removed the deny-only options shape that let an unnamed call mint a role. Each changed line carries a comment saying so.

**Freeze.** After round 3 the head is frozen: three independent rounds each found real holes, each was fixed at its cause, and the remaining items above are stated as risks rather than chased further.

## 6.3 Part 11 category matrix — what is actually covered

| Mandate category | Evidence in the tree | What it proves | What it does not prove |
|---|---|---|---|
| Different currencies and precision | `test/scenarios.test.js`, `test/office/money*`, money-smoke (26 shapes) | Money is minor-unit integers; unsafe aggregates stay unavailable | Nothing about FX conversion — not built |
| Duplicate files | `test/c1-reader-red-team/*`, `test/c-runtime/perf-equivalence.test.js` | A duplicate input does not double a total | Not tested against real Amazon exports |
| Missing events | `test/b-ingest/*`, `test/d-report/settlement-check*` | A missing settlement row is reported, never zero-filled | Not tested on a real month with gaps |
| Wrong timestamps | `test/office/adv-lens.test.js` (strict ISO), `test/c-runtime/*` | A non-ISO or future time is refused or excluded, and named | Timezone-of-export assumptions are still assumptions |
| Conflicting data | `test/d-report/settlement-check.test.js`, `test/w2-unread/*` | A conflict is surfaced as a finding, not resolved silently | Not validated against a real conflicting pair |
| Incomplete records | `test/a-engine/cross-file.test.js`, `test/scenarios.test.js` | Partial input yields a stated limit, not a fabricated number | — |
| Process path variants | `test/office/process-lens.test.js`, `test/office/process.ui.test.js` | Waiting, decided, reopened and duplicate paths each compute correctly | Single case shape only; no real client history |
| Large data | `test/h-oversize/*` (44), `test/c-runtime/budget.test.js`, `test/c1-reader-red-team/engine-perf.test.js` | Behaviour and budgets hold at the sizes tested | **No load test at production scale, no concurrency test** |
| Different user permissions | `test/office/permissions.test.js` (17), `test/office/adv-*` (34), `test/office/store.test.js` | Deny-by-default, deny-beats-allow, scope chain, tenant isolation, escalation and SoD | Single-process only; no server, no session |

## 6.4 Security and safety suites on `99bf7717`

`f-safety` 278 pass / 0 fail, `c1-reader-red-team` 239 / 0, `h-redteam` 12 / 0, `ns-safety` 55 / 0, `contracts` 36 / 0, `g-quality` 84 / 0 (includes fuzz and property tests). Full gate: 43 stages, **3112 pass, 0 fail, 0 todo**, head `99bf7717`, tree `fc8a0f97`, dirty false.

## 6.5 Visual and accessibility verification

The process lens UI was rendered and inspected as pixels at 1280 and 390 wide (`process-lens-1280.png`, `process-lens-390.png`), not only asserted in the DOM. Two defects were found by looking and fixed: a duplicated statement of the same fact in one panel, and a number shown below the minimum case count. Plain local times are shown in the UI; ISO only in files.

## 6.6 Not verified — stated, not hidden

- The second independent review has not reported yet. This phase stays open until it does.
- No load test at production scale; no concurrent-user test.
- No real client data, no real Amazon export, no real accountant walk-through (mandate Part 13).
- The mutation pass on this exact head is **incomplete**: 1 of 342 mutations completed before sandbox restarts. The only full pass (342 results, 340 caught, 2 proven-redundant survivors) is on an older head and is not presented as this head's result.
- Accessibility: keyboard and contrast were checked by eye, not by an automated audit tool (none available on this machine).
