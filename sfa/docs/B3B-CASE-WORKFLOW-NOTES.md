# B3b case-workflow extensions: notes

Branch `b3b-case-workflow`, from `local/sfa-round4` at 27b288b. Synthetic data only. Validation level: Synthetic Technical (code and UI behaviour on made-up rows). No Financial Logic, Commercial Readiness or Real-world claim is made.

## Built
1. `src/office/claim-clock.js`: claim-by clock. The window is caller-supplied per market (`{market, days, sourceId, source, status:'official-read', reviewedOn}`); the module knows no day count. Not verified (wrong status, bad count, no https source, no review date, other market, or not found in the sources doc when one is passed) gives "window not verified" and no date. Verified + known start day gives deadline, days to go (`daysLeft`), last day, or passed. `asOf` is supplied by the caller. `clocksFor` maps finding keys to clocks.
2. Sign-off: `checklistOf`/`makeSignoff`/`recordSignoff` take optional `clocks`. With clocks: blocker `claim_window_open` (item in claimable/needs_review whose date has passed and is not dismissed, filed outside or closed as reimbursed; accepted and deferred do not clear it) and non-blocking `claim_window_unverified`. Without clocks the checklist is exactly as before.
3. `src/office/ics.js`: `buildIcs` (all-day events, VALARM, CRLF, RFC 5545 text escaping, folding at 75 octets by UTF-8 byte length without splitting characters, deterministic UID = sha256(client, period, findingKey, deadline day)). `at` is caller-supplied. Items without a verified date are returned in `skipped`.
4. `src/office/closing.js`: `proposeClosings` (read only) and `confirmClosing`. Match: exact order id if the finding has one, else exact SKU; same currency; row approval day after the item's start day (caller anchors or `afterDay`); zero/negative amounts ignored. Confirm recomputes the proposal and records decision `close_reimbursed` with the matched rows (file, line, id, day, minor amount, unit). Disposition `closed_reimbursed`; a changed finding makes it stale (back to open).
5. Screens: `web/office/office.html` (Queue, Sign-off, Log tabs; demo host `office-page.js`), `signoff-view/screen`, `log-view/screen`; Queue detail shows the clock, the .ics button and the proposal.

## Decisions to check (architect)
- `decisions.js`: `ACTIONS` kept as before (existing test pins it). New `CLOSE_ACTION`/`ALL_ACTIONS`; decision events may carry `matchedRows` (only for close_reimbursed). `recordDecision` alone refuses close_reimbursed without rows.
- Conflict: `docs/product/forbidden-claims.json` rule V5 forbids "days left", "expired", "claim by" etc. in seller-facing text, scope global (no countdown for any store). Round 6 asks for claim-by clocks from a verified sourced window. DECIDED (integrator, 2026-12-02, after auditing src/office/claim-clock.js): V5's intent is that no deadline is ever asserted without a verified source, and the code enforces exactly that: a date or countdown appears only when the window is official-read with an https source, a review date and a sane day count (and, when the sources document is supplied, the sourceId must be an official-read claim for that market); anything else shows "window not verified" and NO date arithmetic happens. Arithmetic on a verified sourced window is not the claim V5 refuses, so the "N days to go" wording is acceptable in the verified branch only. As of this date no window in eu-market-sources.json passes verification, so no countdown can appear on real data; the demo window is a made-up test value labelled on the page. Any future window entry must keep that bar; lowering it re-opens this decision.
- A signed-off period does not auto-invalidate when a date passes later (the snapshot hash does not include clocks).
- `eu-market-sources.json` currently has no day-count window, so no verified window exists in the repo; the demo window is a made-up test value (labelled on the page).
- Golden files, thresholds and gate floors untouched. Gate floor for test/office was 59 at 27b288b; it is now higher (see report).

## Not done
- Real workspace file persistence for the new screens (demo host keeps state in memory).
- Package export stamping from sign-off state is existing `packagePlan` only; no new package files.
- Keyboard flow for the Sign-off screen beyond native controls is untested.
