# W1 cross-period repost wiring (round 6)

Base: local/sfa-round4 @ 5dd28dd7 + team1 held-out generators patch (e76d220). All data SYNTHETIC.
Task: wire src/office/repost.js crossPeriodReposts (no caller today) into the office workspace
(multi-period, per client-market) and the portfolio queue. Reposts show as estimate-only
"possible duplicate", with NO money in any claimable / needs-review / confirmed total.
Exact BigInt sums per currency. Red-first tests; no threshold or golden change.

Running log (one entry per slice, commit id added after commit):

## Slice plan
1. src/office/repost-scan.js: repostScan(clients) — per client-market grouping over periods that
   carry parsed rows; items label possible_duplicate, class estimate_only, exact BigInt excess.
2. portfolio-queue.js: reposts + repostTotalsByCurrency (BigInt) in the result; own completeness
   bucket; totals provably unchanged when reposts are present.
3. Held-out set-1 test: 5 named re-posts (C001 FR, C006 IT, C026 FR, C066 UK, C080 FR) surface
   through buildPortfolioQueue; exactly 5 items over the whole set; totals unchanged.
4. Portfolio screen + demo + Chrome test (puppeteer-core present here).

## Decisions
- Reposts are a SEPARATE list in the queue result (own lane beside Estimates), never merged into
  ranked/estimates/totalsByCurrency: the "no total changes when reposts are present" proof is then
  structural, and estimates stay "a table you loaded" items only.
- Excess carried as BigInt (exact past 2^53); view formats with a BigInt formatter in repost-scan.
- The .sfaws Mode A page keeps no parsed rows (snapshots + cited excerpts only), so live wiring in
  web/workspace needs an architect decision (e.g. per-period line fingerprints stored at import).
  This round wires the pure office layer + portfolio screen; the gap is reported, not patched over.

## Slice 1+2 (commit 93bcce2): repost-scan + queue wiring
- src/office/repost-scan.js: repostScan(clients) groups periods per client-market (period.market ?? client.market),
  runs crossPeriodReposts over periods carrying parsed rows, returns items (kind repost, label possible_duplicate,
  state estimate_only, occurrences with file/line/day/hash, BigInt excessMinor) + exact BigInt totalsByCurrency.
  Periods without rows counted in periodsWithoutRows; nonOrder/unusable rows counted through.
- buildPortfolioQueue: result gains reposts (filtered to the selected currency), repostTotalsByCurrency (all
  currencies, BigInt), repostScan meta and completeness.reposts. ranked/estimates/held/totalsByCurrency untouched:
  W1-7 proves deep-equality with a no-rows world.
- test/b8-portfolio/repost-queue.test.js: 8 tests, red-first (module missing -> green). BigInt past 2^53 pinned.

## Slice 3 (commit 73143b6): held-out set 1
- test/b8-portfolio/repost-heldout.test.js: regenerates set 1 (pinned seed 8675309, truth.json never read),
  builds the office world from all 100 clients' parsed settlement files, runs buildPortfolioQueue.
- Exactly 5 repost items across the whole set: C001 Amazon.fr, C006 Amazon.it, C026 Amazon.fr, C066 Amazon.co.uk
  (GBP view), C080 Amazon.fr. EUR excess 5710n over 4 groups, GBP 248n over 1 group: measured from the product's
  own output on the pinned seed (determinism pin), not from truth. Totals/ranked/estimates provably unchanged.

## Slice 4 (this commit): portfolio screen + demo + Chrome test
- portfolio-view.js / portfolio-screen.js: "Possible duplicates across periods" lane below Estimates, own note and
  own per-currency total line (formatMinorBig), values marked *, text says a person must check.
- portfolio-demo.js: one synthetic re-post in C-101 (same posted day, later file) plus a changed-fee control line
  that is NOT a re-post.
- test/b8-portfolio/portfolio-repost.ui.test.js (Chrome, puppeteer-core present): lane renders, estimate-only
  wording, claimable and estimate figures equal the sums of their own visible rows, the re-post figure appears
  only in the repost lane, zero console errors, zero off-origin requests.

## Test state (this head)
- test/b8-portfolio 31/31 (incl. 2 Chrome tests), test/office 115/115, test/a-engine 267/267, test/contracts 36/36.
- Not run this slice: full gate (mutation/golden untouched by W1: no engine, threshold or golden change).

## Not done / for the architect
- web/workspace (.sfaws Mode A page) keeps no parsed rows (snapshots + cited excerpts only), so the repost check
  cannot run there after the fact. Live wiring needs a format decision (e.g. per-period line fingerprints stored
  at import). Reported, not patched over.
- Gate floor for test/b8-portfolio can rise from 20 to 31 (floors are the architect's).
- Reposts have no decision flow (observations, not findings); if the office wants to dismiss one, that is a
  design decision (decisions bind to findingKey + runId today).
