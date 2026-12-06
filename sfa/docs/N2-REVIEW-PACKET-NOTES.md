# N2 review packet: build notes

Validation level for everything here: Synthetic Technical (structure, determinism, refusals) and Financial Logic (per-currency, per-state BigInt sums). Not Commercial Readiness. Not Real-world. No real file was used.

Base: 01f3721c (local/sfa-round4). Branch: n2-packet.

## What it is
`src/office/review-packet.js`: `buildReviewPacket(ctx)`, `buildReviewPacketFromWorkspace(ws, ...)`, `verifyReviewPacket(bytes)`.
A private local ZIP for one client and one period and the findings selected by exact engine id. A review packet, not a claim file.

## Files in the ZIP (fixed names; no name comes from data)
00-COVER-SHEET.md, 01-findings.csv, 02-figures-by-currency.csv, 03-decisions.csv, 04-signoff.txt, 05-not-checked.csv (run ledger), 05-not-checked-packet.csv (what this packet does not check), 06-source-manifest.csv, evidence/F-NNN.txt, claim-checklist/F-NNN.txt (only where a verified route exists), PACKET-MANIFEST.txt.

## Refusals (PacketRefusal.code)
NO_GENERATED_AT, BAD_CLIENT, BAD_PERIOD, NO_CLIENT, NO_PERIOD, PERIOD_PRUNED, WRONG_CLIENT_OR_PERIOD, REPORT_NOT_OK, NO_SELECTION, BAD_SELECTION, TOO_MANY, NOT_IN_RUN, NO_RUN, NO_INPUT_HASHES, ALL_HELD, OFFICE_STORE_UNREADABLE.

## Choices the architect may want to change
- The packet reads findings by engine id. Two findings with one id in a run share an office key: both are listed as held, no figure, no decision applied.
- Estimates are included only if selected; they get their own lane and are marked not counted. Held findings are listed with no amount.
- `by` / `preparedBy` / `reviewedBy` labels typed by the office are printed (as "label typed by the office"). If "no personal prose" means these must not appear, drop them in 03/04.
- Run id = String(snapshot.runSeq), rule version = snapshot.toolVersion (same convention as src/workspace/portfolio-adapter.js).
- No audit log extract (it spans clients). The log is not read.
- No claim-by date is printed anywhere. The existing verified-window rule is not invoked (no window or anchor is supplied by the workspace).

## Slice 3: architect rulings and RN2 fixes (commits c1b13a7, D2 pin, D1 minimum)
- Red-first limitation: slice-1 tests were written AFTER the packet code. Mutation checks M1-M6 are not red-first evidence. The RN2 strict run at 08a5bd6 (10 of 29 failing) is the red evidence for D1, D3-D5, D7-D10 (+ test 23, a hashValue crash on an undefined field, fixed). D6 passed vacuously at 08a5bd6 (cover text happened to contain "rule version"); the test was tightened and is now a real check.
- D2: the packet, queue.js, portfolio-queue.js and signoff.js packagePlan no longer read extraMoney as needs-review money. Pinned in test/n2-packet/d2-pin.test.js (3 tests, red 3/3 with src reverted, green after).
- D1: MINIMUM only. workspace byCurrencyOf flags a Number bucket that is not a safe integer with unsafe:true (additive). No exact-string migration was done; that needs an architect decision. RN2 test 5 now asserts exact-or-flagged.
- Office-typed reason and labels sit only in columns named *_typed_by_office(_unverified). The cover says decisions are saved per client and matching by identity does not confirm the period.
- Limits (LIMITS in review-packet.js): id 1000 chars, 500 cited rows per finding, 1000 shown chars per line (longer is marked CUT OFF with full length), 25 MB, 450 entries. Boundary tests N2 B1-B3.
- Verifier: cross-checks amount text vs minor, 02 vs 01, cover figures and finding lines vs 01/02, manifest header (client, period, run, findings, id hash, identity) vs 01 and cover. It does not stop a forger who edits every file and the manifest together.
- Not covered: closing.js still uses extraMoney as a comparison value (not a total); not changed.

## D1 fail-closed (architect ruling, relayed by main at 12:05)
- Unsafe workspace bucket representation: { minor: null, count, unsafe: true }. Safe buckets unchanged { minor, count }. normaliseBuckets() in workspace.js applies it when a period is added and on read (index records and client period summaries), so a rounded Number saved earlier is withheld.
- app.js: unsafe/null cells print "Total unavailable: exceeds exact numeric range", sort last, never format as 0.
- Test-first record: test/n2-packet/d1-unsafe-totals.ui.test.js was written AFTER the fix (same slice); its red run is only an import failure with src reverted. Not red-first evidence. Slice-2 UI before test and slice-1 tests-after also stand.
- Pre-existing gate behaviour seen, not changed: one finding whose single amount is >= 2^53 minor units is dropped from the gate totals, so the workspace shows 0 for that bucket with the item held elsewhere. Needs the NS builder.

## RN2b A-E (architect rulings 12:16)
- A: ids that clean() would change, or that start with = + - @ (or tab/CR), are refused up front with ID_UNSUPPORTED (named, shown in the UI). No id is stripped or normalised then called exact.
- B/C: one effective state per finding (row.held): held file state, ambiguous id, unreliable run, negative amount, amount not exactly representable, no currency, repeated lines, or a claimable/needs-review item with no amount. It feeds ALL_HELD, the cover count, the cover finding lines (each no-figure item states its reason there), the checklist gate and the new 01 column packet_state. needs_review with only extraMoney stays "estimate, no arithmetic" (not held).
- Cover: "a matching run number does not show the period".
- E: Open moved beside the client name (clients table); .tbl boxes are keyboard-focusable regions with scroll shadows; cells wrap on spaces only; queue State cell min-width 130px. Sticky column dropped (it covered content at 390).
- Test-first record unchanged and unrelabelled: slice-1 tests after code; slice-2 UI before its test; D1 test after the fix (red run was an import failure). RN2 test 5 was changed from "exact" to "exact or flagged" and then the product moved to fail-closed (minor:null). That is a contract change, NOT evidence that exact workspace totals were fixed. Original failure at 08a5bd6 stays in history; independent unsafe-display tests are in d1-unsafe-totals.ui.test.js.
- D (Number sums in portfolio-queue, queue.js, signoff packagePlan) is NS-owned and still red: RN2b D1-CONSUMER-3, 4, 5.
