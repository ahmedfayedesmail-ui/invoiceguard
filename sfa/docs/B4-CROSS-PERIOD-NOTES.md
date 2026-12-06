# B4 cross-period intelligence: notes

Base: local/sfa-round4 @ 36e7c5b. All data SYNTHETIC. Pure modules in `src/office/`; no engine, gate or golden change; no detection threshold touched.

## Modules
- `finding-key.js`: findingKey = sha256(rule | marketplace | currency | sku | date-free discriminator). `KEY_VALIDATION` records which rules were measured.
- `fee-history.js`: `feeLevelDigest(rows)` per period (per SKU x fee line: levels with first/last rows, start/end edge levels with row refs) and `feeTimeline(periods)` (timelines and period-boundary changes with rows on both sides; estimate flagged estimate_only).
- `compare.js`: `compare(A, B)` per spec 4.5, plus `continuing[]`.
- `portfolio.js`: `clientTrend`, `persistence`, `repeatProblems`, `stepEvents`, `marketWideSteps` (random-day luck check), `portfolioView`.
- Sims: `sim/b4-key-stability.mjs`, `sim/b4-portfolio.mjs`. Tests: `test/a-engine/office-b4-cross-period.test.js` (24).

## Key stability result (spec 4.3 "unverified")
Measured on 12 seeds x 5 audit windows (60 runs), truth = generator ledger. Date-free key: D1 102/102, D4 170/170, D5 66/66, D8 54/54 same-fault pairs kept the same key; 0 collisions inside a run; 0 keys shared across SKUs. Engine id for the same pairs: D4 108/170 stable (moves with the window), others equal because their ids hold a day that did not move in these windows. Rules D2, D3, D6, D7, D9, D10 are NOT validated (no corpus case): they stay 'unvalidated' and compare reports a first-day or discriminator difference as possibleSame.
Not tested: a SKU that steps, reverts and steps to the same level; two different steps on one SKU (generator allows one fee_step per SKU).

## Findings the simulations forced
1. A persistent step present in an earlier window vanishes from a later window that lacks the baseline (38 of 120 D1 window cases). Plain join would show "removed". Added `continuing` (evidence from fee digest that the SKU is still at the level), "not a resolution".
2. A step exactly on a period start is invisible to per-period audits (0/30 found) and found by the timeline (30/30; first attempt 28/30 under noise, fixed by a 1-minor-unit edge tolerance). 0 reported in 40 no-fault noisy series.
3. First shared-step clustering gave false clusters (6 in 3 null trials; 8 unrelated clients in positive trials). Added a random-day luck check (chanceP <= 0.05) and 1% ratio tolerance: null trials 0 clusters in 5; positive 30/30 shared clients found, 1 unrelated client joined a cluster by coincidence.
