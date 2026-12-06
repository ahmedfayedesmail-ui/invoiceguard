# Separation: what the sweep says

All numbers here are produced by `tools/sweep/separation.mjs` (one step, planted band) and `tools/sweep/curve.mjs`
(uneven parallel paths, lognormal body, planted share at one step). Both are ours; the peer's numbers are quoted only
where they are named as the peer's.

## The cliff, reproduced on our own generator (curve-first.txt, 3 seeds a cell, 24 uneven paths, 12% planted)

| candidate | body | sigma | multiple | recall | invented groups |
|---|---|---|---|---|---|
| current | pooled | 0.5 | 2 | 0.000 | 0.000 |
| current | pooled | 0.5 | 8 | 0.000 | 0.000 |
| current | pooled | 0.5 | 20 | 1.000 | 0.000 |
| current | pooled | 1.0 | 8 | 0.000 | 0.000 |
| current | pooled | 1.0 | 20 | 0.000 | 0.000 |
| current | pooled | 1.0 | 40 | 0.000 | 0.000 |
| quantile | pooled | 1.0 | 8 | 0.000 | 0.000 |
| quantile | pooled | 1.0 | 20 | 0.667 | 0.000 |
| quantile | pooled | 1.0 | 40 | 1.000 | 0.000 |
| centre (naive median shift) | pooled | any | any | 0.000 | 1.000 |

The current gate is silent at a 20x multiple once the body is heavy-tailed, and finds the same multiple at sigma 0.5. That
is complete separation being tested, not a shift. The quantile body moves the heavy-tail cells without inventing a group in
this grid. The naive median-shift test invents a group on every clean log and is rejected with its numbers, not its idea.

## Per-path bodies fragment (curve-first.txt)

`current` with a per-path body: recall 0.333 at sigma 0.5 and 20x, with a wrong group in a third of planted logs and one
invented group in a third of clean logs at sigma 1.0. With 24 paths and 240 cases a path holds about ten cases, so the scan
finds boundaries inside paths that are not the planted group. A per-path body is not free: it needs the stratum floor, and
the floor is what leaves planted cases uncounted.

## Counting rule

A group counts as found only when at least half the planted cases are in it and at most a fifth of it is unplanted. Counting
"a group appeared" credited the per-path body with recall it did not have; the first run of this harness did exactly that and
its inflated numbers are not repeated here.

## Four body definitions, current statistic (curve-bodies.txt, 3 seeds a cell)

| body | sigma 0.5, 20x, 240 | sigma 1.0, 20x, 240 | sigma 1.0, 40x, 1,000 | invented (worst cell) |
|---|---|---|---|---|
| pooled | 1.000 | 0.000 | 0.000 | 0.000 |
| perPath (every path its own body) | 0.000 | 0.333 | 0.333 | 0.333 |
| bucketed (small paths pooled, floor 30) | 1.000 | 0.000 | 0.667 | 0.333 |
| neighbour (own path plus the next larger) | 1.000 | 1.000 | 1.000 | 0.667 |

Bucketing small paths is the only body that finds a heavy-tailed group without inventing one in this grid, and it does so
only at 1,000 cases. The borrowed neighbour buys recall by inventing groups: 0.667 of clean logs at sigma 1.0 and 240 cases,
which is the trade the peer's numbers also show. Pooled invents nothing and finds nothing at heavy tails.

The per-path row is the fragmentation case: 24 paths of about ten cases at 240, so the scan finds boundaries inside paths.
It is kept in the table because it is the worst form, not because it is the option.

## Clean twins of the five samples (clean-twins.txt)

Each sample process plants a slow step, a minority group and a loop, so a finding on it cannot be read as real or invented
without a control. The twin is the same process, case count and seed with those three plantings removed: a finding on a twin
is invented by construction.

| body | findings on the five samples | findings on their clean twins |
|---|---|---|
| max (today) | 2 | 0 |
| q95 | 6 | 0 |
| q90 | 6 | 0 |

The four findings the quantile bodies add are not invented by this test, and two of them sit on steps where the library
plants a minority group: procure-to-pay Three-way match (minority 14% at 10x) and expense-management Coding verified
(minority 16% at 9x). The body maximum misses both planted groups. The third addition, order-fulfilment Return requested to
Refund approved at 3.12, sits on the process whose spec plants a loop through the return path, so it is the rework effect on
the body rather than a new group.

Limit of this test: five twins, one seed each, and removing the loop changes the random stream, so the twin is a different
draw of the same process. Zero invented in five is an absence, not a rate.
