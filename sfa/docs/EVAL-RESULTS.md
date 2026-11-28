# Evaluation on SYNTHETIC seeded data

HEADLINE: scored against EVERY injected fault the generator made (no eligibility filter), the engine found 83.3% (1049/1259). SYNTHETIC data only, never run on a real Amazon file.
The per-rule table below counts only faults at or above the detector's own thresholds (rows and size of the step). The 150 faults below those thresholds are controls: they are listed in the second table and are NOT dropped from the story. A 100% in the first table does not mean the engine finds everything.

Runs: 300 seeded configurations. Ground truth: the generator's own fault ledger (no engine code in it).
This measures whether the engine finds what the generator injected. It does NOT measure how well the engine does on real Amazon files, which has not been tested.

| Rule | True positives | False positives | Missed | Precision | Recall |
|---|---|---|---|---|---|
| D1 | 223 | 0 | 0 | 100.0% (223/223) | 100.0% (223/223) |
| D2 | 15 | 0 | 0 | 100.0% (15/15) | 100.0% (15/15) |
| D3 | 53 | 0 | 0 | 100.0% (53/53) | 100.0% (53/53) |
| D4 | 176 | 0 | 0 | 100.0% (176/176) | 100.0% (176/176) |
| D5 | 93 | 0 | 0 | 100.0% (93/93) | 100.0% (93/93) |
| D6 | 354 | 0 | 0 | 100.0% (354/354) | 100.0% (354/354) |
| D7 | 75 | 0 | 0 | 100.0% (75/75) | 100.0% (75/75) |
| D8 | 60 | 0 | 0 | 100.0% (60/60) | 100.0% (60/60) |

## Same runs, scored against ALL injected faults (including those below the detector thresholds)

| Rule | TP | FP | FN | Precision | Recall |
|---|---|---|---|---|---|
| D1 | 223 | 0 | 74 | 100.0% (223/223) | 75.1% (223/297) |
| D2 | 15 | 0 | 0 | 100.0% (15/15) | 100.0% (15/15) |
| D3 | 53 | 0 | 48 | 100.0% (53/53) | 52.5% (53/101) |
| D4 | 176 | 0 | 60 | 100.0% (176/176) | 74.6% (176/236) |
| D5 | 93 | 0 | 28 | 100.0% (93/93) | 76.9% (93/121) |
| D6 | 354 | 0 | 0 | 100.0% (354/354) | 100.0% (354/354) |
| D7 | 75 | 0 | 0 | 100.0% (75/75) | 100.0% (75/75) |
| D8 | 60 | 0 | 0 | 100.0% (60/60) | 100.0% (60/60) |

False-confident: 0 wrong findings labelled "consistent" out of 308 findings labelled "consistent".
Below-threshold faults injected as controls (not counted as misses): 150.
Runs with any mismatch: 0 of 300.

## Healthy files (no fault injected)

300 synthetic healthy files. Files with any finding: 0 of 300. Files with a claimable money finding: 0 of 300. Files with a "consistent" finding: 0 of 300. Findings by rule: {}.
