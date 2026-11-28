# Evaluation on SYNTHETIC seeded data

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

False-confident: 0 wrong findings labelled "consistent" out of 308 findings labelled "consistent".
Below-threshold faults injected as controls (not counted as misses): 150.
Runs with any mismatch: 0 of 300.
