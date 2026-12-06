# Same-stream twins

Every earlier twin in this repository changed the fault at generation time. The clean log and the faulted log were then
different draws from the generator, so a difference between them could be the draw rather than the fault. This harness
removes that: the base waits are drawn once from the seed, and the fault layer is applied to a copy afterwards. The clean
log and the faulted log carry the same cases with the same waits except at the multiplied step.

`tools/sweep/same-stream.mjs`. A row reports, on the same 30 seeds: FOUND (a group on the planted step holding at least
half the planted cases and at most a fifth unplanted), EXACT (of those, the ones with no unplanted case at all) and
INVENTED (any group on the clean log, which is invented by construction). Recall is never printed without the invented
count beside it.

## The fault model, and why it matters

A fault multiplies the wait the case would otherwise have had: `copy[i].commonMs = Math.round(copy[i].commonMs * multiple)`.
The group therefore inherits the body's spread. `tools/sweep/curve.mjs` line 45 drew the planted waits at a quarter of the
body's spread:

    ms: Math.round(i < nPlanted ? 4 * H * multiple * Math.exp(0.25 * sigma * normal(r)) : base)

That is a tight group by construction, and it is why the earlier tables found groups at wide spread. A real slow stage
multiplies whatever the case was going to take; it does not also shrink its variance.

## 240 cases, 12% share, 30 seeds per cell

| sigma | paths | multiple | fault on | FOUND/30 | EXACT | INVENTED/30 |
| --- | --- | --- | --- | --- | --- | --- |
| 0.5 | 1 | 8 | common | 0 | 0 | 0 |
| 0.5 | 1 | 40 | common | 19 | 19 | 0 |
| 0.5 | 1 | 400 | common | 30 | 30 | 0 |
| 0.5 | 24 | 40 | common | 18 | 18 | 0 |
| 0.5 | 24 | 400 | common | 30 | 30 | 0 |
| 0.5 | 24 | 40 | path | 0 | 0 | 0 |
| 0.5 | 24 | 400 | path | 0 | 0 | 0 |
| 1.0 | 1 | 8 | common | 0 | 0 | 0 |
| 1.0 | 1 | 40 | common | 0 | 0 | 0 |
| 1.0 | 1 | 400 | common | 18 | 18 | 0 |
| 1.0 | 24 | 8 | common | 0 | 0 | 12 |
| 1.0 | 24 | 400 | common | 16 | 15 | 12 |
| 1.0 | 24 | 400 | path | 0 | 0 | 12 |
| 1.25 | 1 | 40 | common | 0 | 0 | 0 |
| 1.25 | 1 | 400 | common | 2 | 2 | 0 |
| 1.25 | 24 | 8 | common | 0 | 0 | 25 |
| 1.25 | 24 | 400 | common | 3 | 3 | 25 |
| 1.25 | 24 | 400 | path | 0 | 0 | 25 |

Positive control: the harness finds the group when the rule can, so the zeros are the rule and not the harness. At sigma
0.5 with one path, 400x is found on 30 of 30 and 40x on 19 of 30.

## Three findings

1. Complete separation fails as the body's spread widens. The rule needs the lowest wait above the boundary to be at least
   3x the highest at or below. A fault that multiplies the base keeps the group's spread equal to the body's, so the
   fastest faulted case sits inside the body's tail: at sigma 1.0, 40x, 240 cases, 12% share, the smallest planted wait was
   36.5h and the largest body wait 36h, a separation of 1.01. Detection falls from 30/30 at sigma 0.5 to 18/30 at 1.0 and
   2/30 at 1.25, all at 400x.

2. The count floor hides a minority fault on a thin step. At 24 paths and 240 cases a path step carries about ten waits, so
   12% of that step is one case, and a group of one is below MIN_ABOVE = 3 at any multiple: 0/30 found at 400x. With the
   share raised to 50% of the path (about five cases in the group) the same cell finds 11 of 20. The limit is the count
   floor, not the ratio.

3. Thin steps invent groups on clean logs at a high rate once the log has many paths: 12 of 30 clean logs at sigma 1.0 and
   25 of 30 at sigma 1.25 report a group with nothing planted anywhere. This is the thin-step defect from
   `thin-steps.md`, seen at log level.

## Not done

1,000 and 10,000 cases. The 1,000-case grid did not finish inside the run's time limit, so no number is reported for it
here. The size axis is the one the owner's requirements make first-order, so it is the next run, not an omission to be
carried silently.
