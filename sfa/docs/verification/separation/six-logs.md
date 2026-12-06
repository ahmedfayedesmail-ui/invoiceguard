# The six clean logs from the peer, through our engine

Six files, `clean-n240-seed{1087,1111,1148,1190,1199,1242}-sigma1.25.csv`, columns `case_id,activity,timestamp` (ISO 8601
UTC), 240 cases each. Archive sha256 cb682db89bf3e4b6c006a5d12ee4a9f594be40e0416e7c5d64313db98b54b285.

Command:

    node tools/sweep/run-logs.mjs /tmp/six/clean-n240-seed*.csv
    node tools/sweep/run-logs.mjs /tmp/six/clean-n240-seed*.csv --adapt peer

The second run is the peer's adaptation (actor empty, timestamps to epoch ms, `environment: 'sample'`, `process: 'x'`). Both
runs produce identical findings; `environment` is required by `analyseProcess` (line 134), and the process label only
changes the printed sentence.

## Result

| file | groups reported |
| --- | --- |
| seed 1087 | 0 |
| seed 1111 | 1 |
| seed 1148 | 0 |
| seed 1190 | 0 |
| seed 1199 | 0 |
| seed 1242 | 0 |

The finding on seed 1111, in the engine's own words:

    3 cases at X1 → B waited 8.2 days or longer, while the other 125 waited 2.3 days or less.

Group: 3 cases of 128 measurable waits at X1 -> B, boundary 711,636,999 ms, highest below 200,674,547 ms, median below
27,344,079 ms, separation 3.55, materiality 26.03, share 0.023. Separation is 1.18x its threshold, so this is a
low-confidence finding (CONFIDENCE_MARGIN 10).

## What this settles

The peer's per-log dump is right about our engine. Our shipped `analyseLog` reports a group on its seed-1111 log, on the
step pair it named, with three cases. Our own draws at the same parameters report none on any of the six (0 of 300 clean
logs), and both statements are true: the difference is the data, not the rule. Parameters are not logs.

## What it changes about the thin-step reading

X1 -> B here has 128 measurable waits, so this is not a thin step: the group is the extreme tail of a fat step, where the
gap between the third and fourth largest wait happened to be 3.55x. The thin-step rate measured in `thin-steps.md`
(0.06% per step at 240 waits) is a floor on the false-group rate, not the whole of it: a fat step still fires on its own
tail at a low but non-zero rate, and one of roughly 130 step-tests across these six logs did.
