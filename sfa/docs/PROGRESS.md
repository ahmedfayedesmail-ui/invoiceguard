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
