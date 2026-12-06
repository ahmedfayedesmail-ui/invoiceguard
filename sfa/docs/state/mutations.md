# Mutation ledger

One row per mutation judged, kept in the repository so a run boundary cannot erase a judgement. Each row says which test
directories the mutated run actually used: a survivor only means the guard was not in that set, so the set is part of the evidence.

Runner: `node tools/mutate.mjs lo hi` slices by position into the id-sorted list (index i is `lo=i hi=i+1`). The baseline is
re-checked inside every run; a mutation counts as caught only when the mutated copy exits non-zero with at least one failing test.

| # | what it breaks | directories in the run | result |
| --- | --- | --- | --- |
| 5 | P2-4 unverified files still claimable | a-engine, final-review | caught |
| 17 | derive/load | a-engine | caught |
| 22 | d-report | d-report | caught |
| 23 | d-report | d-report | caught |
| 40 | d-report | d-report | caught |
| 108 | engine | a-engine + final-review (survived a-engine alone) | caught |
| 109 | integration | integration | caught |
| 114 | a-engine | a-engine | caught |
| 117 | a-engine | a-engine + final-review (survived a-engine alone) | caught |
| 118 | a-engine | a-engine | caught |
| 121 | a-engine | a-engine | caught |
| 123 | a-engine | a-engine | caught |
| 124 | a-engine | a-engine | caught |
| 176 | a-engine | a-engine | caught |
| 177 | a-engine | a-engine | caught |
| 184 | a-engine | a-engine | caught |
| 187 | a-engine | a-engine | caught |
| 191 | a-engine | a-engine | caught |
| 983 | d-report | d-report + final-review (survived d-report alone) | caught |
| 984 | d-report | d-report + final-review (survived d-report alone) | caught |
| 2002 | server | server | caught |
| 2014 | server | server | caught |
| 7 | P2-5 surcharge rate 0 accepted | a-engine, final-review | directory-set artifact, not a gap: its guard is test/round4.test.js, a top-level test file that only the runner's `v1` alias selects. Re-run with `SFA_TEST_DIRS=v1` to record it as caught. |
| 976 | web/ui/claim.js | ns-safety | unjudged, not a gap: the owning directory test/e-web cannot run inside the mutation copy at all (baseline 77 tests, exit 1), so no run of it can tell a mutation from a broken tree. |

Judged: 22 caught, 1 directory-set artifact, 1 unjudged. Remaining: 339 of 363.
