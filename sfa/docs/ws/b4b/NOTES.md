# B4b cross-period fixes (round 6)

Base: local/sfa-round4 @ 9e375ce + C4 challenger patch (5c44d49). All data SYNTHETIC.
Task: fix the defects test/a-engine/office-c4-challenger.test.js proves, red to green, without weakening the
C4 tests; then build cross-period duplicate re-post detection as a new office-layer feature.

Running log (one entry per slice, commit id added after commit):

## Slice plan
1. finding-key: D2/D6/D7/D10 discriminators, D10 key base without fee-row sku/currency, KEY_VALIDATION wording.
2. compare: estimate (extraMoney) deltas in `changed`; removal-without-evidence labelled unknown for rules the digest cannot evidence.
3. fee-history: non-finite ratio on zero earlier level; adjacency only from integer order (no array-position guess).
4. portfolio: estimate money visible in repeatProblems totals (labelled, separate), totalIsEstimate from claim states;
   clientTrend non-finite guard; marketWideSteps null model prices shared period-edge geometry.
5. NEW: cross-period duplicate re-post detection (possible duplicate, exact rows both periods, no confirmed money).

## Slice 1 (this commit): finding-key
- D2 discriminator = event day + sorted SKU set. D6 = rate source text (limit documented: a rate change under an
  unchanged source string needs rate/startDate as finding fields, an engine + golden change, left for the architect).
  D7 = description label + raw description + amount type + hold reason. D10 = order line only, and the key base
  drops the fee-row SKU and file currency.
- KEY_VALIDATION: D1/D4/D5/D8 notes now name the integer-minor validation limit and the possibleSame safety net
  (pinned by C4-10); D2/D6/D7/D10 notes name the new discriminators and their limits. Statuses unchanged.
- C4 tests 1-7, 16 green; C4 controls green; a-engine 227/8 (8 = remaining C4 reds); test/office 58 + 1 not run
  (queue.ui needs puppeteer-core, missing in this sandbox: browser test not run).

## Slice 2 (this commit): compare
- changed[] now diffs the estimate lane (extraMoney in minor units) beside money/claimState/refsTotal; the delta
  is estimateDeltaMinor, never summed with money (C4-8). pub() rows carry estimateMinor.
- A finding absent from the later period whose rule the fee-level digest cannot evidence (anything but D1/D4) is
  still listed under removed but flagged noEvidence: true with an explicit "unknown, not an established removal"
  text (C4-4). D1/D4 keep the stillAtLevel/continuing path.
- moneyMinor/estimateMinor guard: non-finite minor values become null (canonical JSON cannot carry Infinity).

## Slice 3 (this commit): fee-history
- ratio is null when the earlier edge level is 0 minor units (sub-minor per-unit fee); the change-ratio floor is
  skipped in that case and the absolute minor floor decides (C4-5). No non-finite values leave feeTimeline.
- adjacentPeriods is true only when both periods carry an integer order differing by exactly 1; the array-position
  fallback is removed. Unknown order gets its own gapNote wording; estimate stays null across any gap (C4-6).

## Slice 4 (this commit): portfolio
- repeatProblems: estimate money (extraMoney after the gate) is summed into its own labelled estimateMinor total,
  never into totalMinor; totalIsEstimate is computed from the items (no confirmed figure anywhere in the group),
  not hardcoded to D4 (C4-7/7b). a-engine 235/235 green.
- clientTrend: non-finite minor values are dropped before the MAD/z computation (C4-9).
- marketWideSteps: the luck test no longer spreads period-boundary events over uniform days; a pinned event is
  placed on one of the settlement edges observed in the data, so a shared edge is priced as a coincidence (C4-12).
  Exact-day engine events still get random days. basis text updated to say so.
- Measured cost (sim/b4-portfolio.mjs, this commit): shared clients found 24/30 (was 30/30 at 9e375ce), clusters 4
  (was 5), null-trial clusters 0 (unchanged), unrelated clients swept in 1 (unchanged), boundary steps 30/30,
  false boundary changes 0 in 40 null series. The missed trial is the one where 5 of 6 shared-client detections
  were boundary-pinned intervals on the shared period edge: exactly the geometry C4-12 proves is not evidence.
  Diagnosis: per-trial event dump in /tmp during the run, reproduced by hand.
- sim/b4-key-stability.mjs reproduces the baseline claims exactly: D1 102/102, D4 170/170, D5 66/66, D8 54/54
  stable, 0 within-run collisions, 0 cross-SKU joins.

## Slice 5 (this commit): NEW cross-period duplicate re-post detection
- src/office/repost.js: crossPeriodReposts(periods). Line identity = transaction type, order, item code, shipment,
  SKU, amount type, description, amount, quantity, marketplace, currency. Posting day and file are deliberately
  not compared (a re-post has a later day in a later file). Rows without an order id are never re-posts (counted,
  not dropped silently); rows missing amount/currency are counted unusable.
- Every group: label possible_duplicate, class estimate_only, the exact rows (file, line, day, file hash) in every
  period, possibleExcessMinor per currency in totalsByCurrency, never in a money total. No verdict words (test
  B4b-9 pins this).
- test/a-engine/office-b4b-repost.test.js: 9 tests (differential vs same-period D8 scope, currencies, three-period
  excess, unusable counting, wording).
- sim/b4b-repost.mjs (this commit, SYNTHETIC, 6 periods, re-post injected into period 4 with the settlement total
  updated to settle the repeated line): variant A (same posting day) per-period audits 0/5, all-six-files one audit
  0/5 findings (the engine silently merges the byte-identical repeated line as a presumed duplicate upload, F12c,
  data-quality note only), office check 5/5. Variant B (later posting day): 0/5, 0/5, office 5/5. Null: 0 groups in
  20 clean seeds. This reproduces and explains the fn-hunter oracle note (5/5 missed; same-file duplicates 9/9 are
  D8's within-run scope).
- NOT done: no engine rule, no UI wiring (integration is the architect's); the check reads parsed rows per period,
  so a caller must keep rows, not only snapshots. Accuracy on real Amazon files is unclaimed (Level 4 untouched).

## Validation (final commit)
Gate stages run on this head (clean tree): integrity ok (342 mutations), money-smoke ok (26 cases),
golden-repro ok (26 cases, unchanged: no golden change in this work). Test dirs green: a-engine 244, b-ingest 123,
b1-chunked 24, b2-workspace 25, b7-office 33, c-runtime 60, c2-workspace 16, contracts 36,
c1-reader-red-team 182, d-report 349, office 59 (queue.ui browser test ran: puppeteer-core installed via npm ci,
Chrome present), f-safety 272 of 273 run green, integration 36, oracle 14.
- f-safety G2 (gate-invariants) FAILS AT THE BUNDLE TIP 9e375ce, before any commit of mine: it names
  src/ingest/stream-audit.js: totalsByCurrency (introduced by 43e14dc, b1 stream-audit). Verified with
  git show 9e375ce:sfa/src/ingest/stream-audit.js. Not caused by and not fixed by this work; for the architect.
- Not run (time): e-web, final-review, g-quality, h-deadlines, h-oversize, h-redteam, i-package, w1-real,
  w2-unread, w3-source, v1 root tests, f-safety ui pair (2 files). The full mutation table (326) is not run
  (hours by design, per CI-ENFORCEMENT).
Sims on this head: b4-key-stability reproduces baseline claims (D1 102/102, D4 170/170, D5 66/66, D8 54/54);
b4-portfolio 24/30 shared found, 0 null clusters, 30/30 boundary, 0 false boundary in 40 null series (see slice 4);
b4b-repost 5/5 both variants, 0/5 before, 0 false groups in 20 null seeds.
