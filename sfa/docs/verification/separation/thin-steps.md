# The group rule on a thin step

A step with eight to twelve waits is where the separation rule fires on clean logs. Measured, not argued.

## The rule as it ships

`web/app/model/finding.js`:

- line 33 `export const SEPARATION_G = 3;`
- line 34 `export const SEPARATION_K = 2;`
- line 35 `export const MIN_BODY = 5;`
- line 36 `export const MIN_ABOVE = 3;`
- line 43 `medianOf` rounds an even-length median with `Math.round`, so the reference is an integer millisecond value.
- line 107 `for (let i = MIN_BODY - 1; i < w.length - MIN_ABOVE; i += 1)` - the candidate boundaries.
- line 115 ties are broken by `y.separation - x.separation || y.aboveCount - x.aboveCount || x.boundary - y.boundary`.

Ties at the group edge: the scan splits the sorted waits by index, so a run of equal waits that straddles a candidate boundary is split by position, not by value. Cases with the same wait can land on both sides of the boundary, and `aboveCount` counts every wait at or above `w[i + 1]`, including equals. There is no tie-aware partition and no rule that keeps equal waits together.

## Why a thin step is different

At `n` waits, the scan considers `n - MIN_BODY - MIN_ABOVE + 1` boundaries. At `n = 8` there is exactly one, at `i = 4`: five waits at or below, three above. The group is then whatever the top three of eight happen to be, and it is 37.5% of the step. At `n = 9` there are two boundaries. From `n = 8` to `n = 15` the count floor, not the data, decides where the boundary sits.

## Measured false-group rate on clean lognormal waits

`node /tmp/thin.mjs` (20,000 draws per cell, waits `round(4h * exp(sigma * normal))`, `separationAt` as shipped):

| waits at the step | sigma 1.0 | sigma 1.25 |
| --- | --- | --- |
| 8 | 2.42% | 5.78% |
| 9 | 2.54% | 7.31% |
| 10 | 2.77% | 7.71% |
| 12 | 1.87% | 6.83% |
| 15 | 0.95% | 4.39% |
| 20 | 0.43% | 2.31% |
| 30 | 0.13% | 0.80% |
| 60 | 0.03% | 0.34% |
| 240 | 0.01% | 0.06% |

A group reported on a clean log is invented by construction. At sigma 1.25 a ten-wait step reports one on 7.71% of clean logs; a 240-wait step on 0.06%.

## What it explains

Every invented group in the peer's per-log dump for the pooled clean cell, on both engines, is exactly three cases, the floor: X3 to B on seeds 1087 and 1199, A to B on 1148, X1 to X2 on 1190, X2 to B on 1242 with five, and ours `separation X1>B` with three rows on 1111. A group of exactly three is the signature of a thin step, where the only candidate boundary the floor allows produces a group of exactly `MIN_ABOVE`.

## Our own draws at the same parameters

`node tools/sweep/engine-clean.mjs --size 240 --sigma 1.25 --seeds 300` runs the engine's own `discoverProcess` / `stepWaits` / `separationAt` over 300 clean logs drawn with the curve generator's parameters: 0 of 300 logs report a group, and none of seeds 1087, 1111, 1148, 1190, 1199 or 1242 reports one (highest separation considered on any of the six: 1.27 against a threshold of 3). The engine cannot produce the group the peer's dump attributes to us on its seed 1111 from our draws, which is the argument for shared log files rather than shared parameters.

## Not changed

No parameter was changed. The floor is the defect candidate, not the ratio: a body floor of five leaves one candidate at eight waits, so the rule is testing whether the top three of eight are three times the fifth, and on a lognormal body at sigma 1.25 they sometimes are.
