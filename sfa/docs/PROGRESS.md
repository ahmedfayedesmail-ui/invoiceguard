# Progress and disclosures (SYNTHETIC prototype)

## Order of work
Schema check, then engine draft, then tests. Tests were written AFTER the first engine draft. Mutation checks (9 mutations) were run afterwards; each makes at least one test fail.

## Errors found by the eval and fixed (disclosed)
Engine:
- D6 base was counting duplicate rows; the base is now de-duplicated.
- Sparse SKUs were left out of the global-step (D2) check; now included.
- D4 compared against all rows; now uses only the last D1 segment.
- Mixed decimal marks in dimension cells were mis-parsed; fixed with parseLoose.
Generator and ledger:
- The preview expected fee now reflects a global step.
- Ledger tags use the pre-noise fee.
- The ledger gained rowCount, pct and ratePts so eligibility is defined from generator facts.
- Faults below the eligibility threshold are controls, not misses (150 in the 300-run eval).
The corpus (corpus/regression-v1.json) is frozen on purpose; re-freeze only with tools/freeze-corpus.mjs after a deliberate engine change.

## Not done
Real-file validation, tier table, storage fees, M05, scale test beyond about 112k rows (1.2 s locally).

## Round 2: fixes after independent verification (S1-S11)
S1 reconcile each settlement against its stated total; mismatch means not reliable, not claimable, out of totals. S2 skipped rows and dates shown on page, report.md and findings.csv. S3 baseline guard (under 10% of new level). S4 refund netting for D1, D2, D4 (generator ledger now nets refunded orders too, so the eval compares like with like; corpus re-frozen on purpose, only seeds 1002 and 1011 changed, both by refund netting). S5 duplicate rows removed only when the total confirms it. S6 rename disclosure. S7 eval relabelled (headline is all-fault recall). S8 totals and caveat in exports. S9 cut-off-last-line test added. S10 lockfile and engines added. UI test now fails without Chrome unless SFA_SKIP_UI=1 (chosen so CI cannot go green without the zero-network check).
The 9 earlier mutations were never written down in the repo. tools/mutate.mjs now holds a listed set of 16.
