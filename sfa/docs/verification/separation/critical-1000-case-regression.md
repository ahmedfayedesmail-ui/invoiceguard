# Critical: detection falls as the case count rises

A 1,000-case account is a small customer, and on the same fault the engine tells them less than it tells a 240-case
account. This is a product defect, not evidence for a tuning change.

## The measurement

Same-stream twins (`tools/sweep/same-stream.mjs`): the base waits are drawn once, the fault is applied to a copy, 12% of
the cases, one step. FOUND is a group on the planted step holding at least half the planted cases and at most a fifth
unplanted; EXACT is the subset with no unplanted case at all; INVENTED is any group on the clean twin.

| cases | sigma | multiple | seeds | FOUND | EXACT | INVENTED |
| --- | --- | --- | --- | --- | --- | --- |
| 240 | 0.5 | 40x | 30 | 19 | 19 | 0 |
| 240 | 0.5 | 400x | 30 | 30 | 30 | 0 |
| 240 | 1.0 | 400x | 30 | 18 | 18 | 0 |
| 240 | 1.25 | 400x | 30 | 2 | 2 | 0 |
| 1,000 | 0.5 | 40x | 10 | 0 | 0 | 0 |
| 1,000 | 0.5 | 400x | 10 | 10 | 10 | 0 |
| 1,000 | 1.0 | 400x | 10 | 0 | 0 | 0 |
| 1,000 | 1.25 | 400x | 10 | 0 | 0 | 0 |

At the same 40x separation, 240 cases finds the group on 19 of 30 seeds and 1,000 cases on 0 of 10. At 400x and sigma
1.0, 240 finds 18 of 30 and 1,000 finds 0 of 10.

## Why

The rule needs complete separation: the lowest wait above the boundary must be at least G = 3 times the highest at or
below. The body's maximum rises with the number of cases in it, so as the account grows the boundary must clear a higher
and higher bar, while a fault that multiplies the base draw keeps the group's spread equal to the body's. Bigger body,
same overlap, harder separation.

## What is not measured

The 10,000-case same-stream grid has no number. The run did not finish inside the time limit. It is not zero and it is not
"as above"; it is unmeasured.

## What this rules out

A threshold scaled up with step size cannot fix this, because the problem is that the statistic is an ordering gap and the
body's order statistics grow with n. The mixture statistic is the only candidate on the table.
