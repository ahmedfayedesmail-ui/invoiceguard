# W3 working notes

Base 5dd28dd7. Synthetic inputs only. Existing C8 regression tests pass at this base.

Plan: reproduce low-price constant-rate and exact-drift cases with 300+ seeded runs per cell, reproduce period-edge and heldout2 misses, then tighten only evidence guarantees. No parameter, golden, gate floor, or fee-table edits.

Supplied heldout generators applied for local measurement only, not part of this patch.

Decision relayed by main: keep D5 detection and thresholds unchanged for this slice. A trial strict minimum-gap interval check removed sub-floor flags but held nominal 0.5pt fixtures. Trial was discarded, not shipped. Coverage wording will state this limit. Existing trailing D1 notes are made conditional and dated, no new finding or money.

Closed slice: product detector unchanged. 1a07753 pins limit wording + dated existing note. e084ca0 is an experiment branch only, not in deliverable history. 9015439 fixes live coverage rule/id mismatch and adds red-first regression. Final report and raw pinned data are in ROUND6-LIMITS.md and bench/w3/results. Golden remains untouched; 26 expected report/markdown diffs need architect review. puppeteer-core missing, full browser suites not run. Direct Chrome component preview inspected.
