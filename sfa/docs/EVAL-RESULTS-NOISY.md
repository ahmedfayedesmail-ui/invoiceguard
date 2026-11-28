# Evaluation on SYNTHETIC seeded data (NOISY profile: 8% of orders at a +30% fee for no reason, 30% with +-1 cent jitter; money must be at least 80% of the injected amount and at most 4x plus 1, and the first date within 3 days, because the random +30% rows add real extra charges and blur the first date)

HEADLINE: scored against EVERY injected fault the generator made (no eligibility filter), the engine found 81.4% (1026/1260). SYNTHETIC data only, never run on a real Amazon file.
The per-rule table below counts only faults at or above the detector's own thresholds (rows and size of the step). The 150 faults below those thresholds are controls: they are listed in the second table and are NOT dropped from the story. A 100% in the first table does not mean the engine finds everything.

Runs: 300 seeded configurations. Ground truth: the generator's own fault ledger (no engine code in it).
This measures whether the engine finds what the generator injected. It does NOT measure how well the engine does on real Amazon files, which has not been tested.

| Rule | True positives | False positives | Missed | Precision | Recall |
|---|---|---|---|---|---|
| D1 | 211 | 5 | 12 | 97.7% (211/216) | 94.6% (211/223) |
| D2 | 12 | 3 | 3 | 80.0% (12/15) | 80.0% (12/15) |
| D3 | 53 | 0 | 0 | 100.0% (53/53) | 100.0% (53/53) |
| D4 | 167 | 3 | 9 | 98.2% (167/170) | 94.9% (167/176) |
| D5 | 93 | 0 | 0 | 100.0% (93/93) | 100.0% (93/93) |
| D6 | 354 | 0 | 0 | 100.0% (354/354) | 100.0% (354/354) |
| D7 | 75 | 0 | 0 | 100.0% (75/75) | 100.0% (75/75) |
| D8 | 61 | 0 | 0 | 100.0% (61/61) | 100.0% (61/61) |

## Same runs, scored against ALL injected faults (including those below the detector thresholds)

| Rule | TP | FP | FN | Precision | Recall |
|---|---|---|---|---|---|
| D1 | 211 | 5 | 86 | 97.7% (211/216) | 71.0% (211/297) |
| D2 | 12 | 3 | 3 | 80.0% (12/15) | 80.0% (12/15) |
| D3 | 53 | 0 | 48 | 100.0% (53/53) | 52.5% (53/101) |
| D4 | 167 | 3 | 69 | 98.2% (167/170) | 70.8% (167/236) |
| D5 | 93 | 0 | 28 | 100.0% (93/93) | 76.9% (93/121) |
| D6 | 354 | 0 | 0 | 100.0% (354/354) | 100.0% (354/354) |
| D7 | 75 | 0 | 0 | 100.0% (75/75) | 100.0% (75/75) |
| D8 | 61 | 0 | 0 | 100.0% (61/61) | 100.0% (61/61) |

False-confident: 1 wrong findings labelled "consistent" out of 300 findings labelled "consistent".
Below-threshold faults injected as controls (not counted as misses): 150.
Runs with any mismatch: 18 of 300.

Mismatches (first 15):
- seed 42: false positives [], missed ["D1 fee_step:SYN-SKU-005:2026-09-13","D4 fee_step:SYN-SKU-005:2026-09-13"]
- seed 60: false positives ["D1:SYN-SKU-003:2026-10-26"], missed []
- seed 76: false positives [], missed ["D1 fee_step:SYN-SKU-003:2026-10-18","D4 fee_step:SYN-SKU-003:2026-10-18"]
- seed 88: false positives ["D1:SYN-SKU-004:2026-10-11","D4:SYN-SKU-004:2026-10-11"], missed []
- seed 107: false positives ["D1:SYN-SKU-004:2026-10-06","D4:SYN-SKU-004:2026-10-06"], missed ["D1 fee_step:SYN-SKU-004:2026-10-02","D4 fee_step:SYN-SKU-004:2026-10-02"]
- seed 123: false positives [], missed ["D1 fee_step:SYN-SKU-003:2026-10-13","D4 fee_step:SYN-SKU-003:2026-10-13"]
- seed 149: false positives [], missed ["D1 fee_step:SYN-SKU-004:2026-09-17"]
- seed 151: false positives ["D2:*:2026-09-29"], missed ["D2 global:SYN-SKU-001:2026-09-29"]
- seed 154: false positives ["D1:SYN-SKU-005:2026-11-12"], missed ["D1 fee_step:SYN-SKU-005:2026-11-12"]
- seed 165: false positives ["D2:*:2026-09-29"], missed ["D2 global:SYN-SKU-004:2026-09-29"]
- seed 166: false positives ["D4:SYN-SKU-002:2026-09-01"], missed []
- seed 198: false positives [], missed ["D1 fee_step:SYN-SKU-002:2026-09-17","D4 fee_step:SYN-SKU-002:2026-09-17","D1 fee_step:SYN-SKU-004:2026-09-17","D4 fee_step:SYN-SKU-004:2026-09-17"]
- seed 211: false positives [], missed ["D1 fee_step:SYN-SKU-003:2026-10-01"]
- seed 218: false positives ["D1:SYN-SKU-006:2026-10-24"], missed []
- seed 230: false positives [], missed ["D1 fee_step:SYN-SKU-004:2026-10-01","D4 fee_step:SYN-SKU-004:2026-10-01"]

## Healthy files (no fault injected)

300 synthetic healthy files. Files with any finding: 5 of 300. Files with a claimable money finding: 5 of 300. Files with a "consistent" finding: 0 of 300. Findings by rule: {"D1":2,"D4":4}.
Examples:
- seed 60: D1:SYN-SKU-003:2026-10-26 limited
- seed 88: D1:SYN-SKU-004:2026-10-11 limited
- seed 88: D4:SYN-SKU-004:2026-10-11 estimate-based
- seed 123: D4:SYN-SKU-003:2026-09-02 estimate-based
- seed 166: D4:SYN-SKU-002:2026-09-01 estimate-based
- seed 291: D4:SYN-SKU-003:2026-09-03 estimate-based
