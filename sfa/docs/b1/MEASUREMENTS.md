# B1 chunked ingest: measurements (SYNTHETIC files only, a measurement and not a pass for real files)
Level: Synthetic Technical. Machine: 1 CPU, 2 GB RAM, Node v22.23.5, one process per run, node --max-old-space-size=1700. Code measured: commit 7aa7312 (stream-reader, stream-settlement, load.js hook; the only later change is STREAM_LIMITS values). Files: tools/b1/synth-file.mjs (profile mixed, seed 1, 3 rows per order, about 142 bytes per row, one summary row), chunk 1 MiB read from disk. Driver: tools/b1/bench-stream.mjs. Peak RSS = process maxRSS. One run each, no repeats: timings are indicative.

| rows | file | reference (string path) | stream parse only | stream full audit |
|---|---|---|---|---|
| 100,000 | 14 MB | audit 1.3 s, 273 MB RSS | 0.9 s, 177 MB | 1.7 s, 235 MB, report sha256 prefix equal to reference (4612c295dcc61260) |
| 500,000 | 70.7 MB | REFUSED TOO_LARGE (60 MB limit), 0.2 s | 3.9 s, 415 MB | 8.0 s, 761 MB, 45 findings |
| 1,000,000 | 142 MB | refused (over limit) | 7.8 s, 649 MB | 16.4 s, 1424 MB, 98 findings |
| 2,000,000 | 285 MB | refused (over limit) | 16.9 s, 1027 MB | NOT RUN TO END: process killed (out of memory) in the audit stage |

Equality at a size the reference accepts: manyFindings profile, 300,000 rows (about 42 MB, 3,784 findings, 11.8 MB report): reference 4.1 s / 552 MB RSS, stream 4.2 s / 477 MB RSS, reports byte-identical (cmp).

Reading: the chunked ingest itself is bounded (parse of 2M rows fits in about 1 GB). The engine is the limit: it still holds every row and its derived data, about 1.4 GB at 1M rows. So the declared tested limit of the chunked path is 1,000,000 data rows per file for a full audit (STREAM_LIMITS.maxRows), not 2M. Parse-only memory is not a promise for a full audit.

Not measured: browser (Worker, File API, real disk speed, phone), real Amazon files (row width differs: real rows are wider, so bytes per row are higher while rows in memory are the same count), a profile with 20,000+ SKUs at 1M rows, repeated runs for timing variance.

## Declared limits of the chunked path (Synthetic Technical level only), commit recorded below
- Row cap: 1,000,000 DATA LINES per file, counting the summary line (a settlement summary row is one of the lines). So a file with 999,999 order lines plus one summary line is accepted; 1,000,000 order lines plus a summary is refused (TOO_MANY_ROWS).
- Size unit: DECODED UTF-8 bytes of the text (the unit load.js uses for the 60 MB aggregate), never file bytes. 400 MB per file. The string path counts UTF-16 code units per file; the two units only differ for non-ASCII text. No aggregate cap across files on the chunked path (per file), but the memory budget below is shared by all files of a run.
- Wide unique-row refit (parent defect report, 11:36 PM; probe test/c1-reader-red-team/mem-probe.mjs, mode unique, default heap of 1021 MB, one run each): 100,000 rows / 18 MB peaked at 406 MB; 200,000 / 35 MB at 740 MB; 300,000 / 53 MB at 1,007 MB; 400,000 / 71 MB and 540,000 / 96 MB were stopped by the runtime guard before the model could say so. The old 330 B per row + 9 B per text byte predicted 195, 381 and 576 MB for the first three, about half of measured, so a shape could pass the static check and then run out of memory inside the engine. Refitted to 400 B per row + 17 B per text byte: 346, 675 and 1,020 MB predicted against 406, 740 and 1,007 measured. With the refit, 540,000 wide unique rows estimate 1.85 GB against a 1,021 MB budget and are refused with TOO_MANY_ROWS before a row is built (peak 121 MB, 5.5 s), where the same shape used to abort with SIGABRT at 1,085 MB.
- Memory budget (replaces the first version, which counted rows only and was shown wrong by C1 on wider rows): the estimate for a file is rows x 330 B + decoded UTF-8 bytes x 9 B (`estimateHeapBytes`). The run refuses a file, before rows are built, when the estimate is over the heap budget (Node: v8 heap_size_limit; Chrome: jsHeapSizeLimit; unknown: 400 MB). The budget is shared by all files of a run. Over it: TOO_MANY_ROWS with a message that states the estimate and the budget in MB. A standalone parseSettlementStream call has no budget unless one is passed.
- Fit (Synthetic Technical, 1 CPU / 2 GB, Node 22.23.5, bench-stream.mjs, budget switched off with B1_NO_BUDGET=1 to find the true need; "need" = smallest tested --max-old-space-size that finished; the estimate is the model value):
  | profile | rows | file MB | need (tested limits) | estimate (final constants) |
  |---|---|---|---|---|
  | uniqueSku (141 B/row) | 400,000 | 56.4 | between 450 (abort) and 500 (ok) | 132 + 507 = 639 MB |
  | uniqueSku | 700,000 | 98.7 | at most 850 (ok) | 231 + 888 = 1119 MB |
  | uniqueSkuWide (42-char SKU, about 200 B/row) | 300,000 | 60.1 | between 350 (abort) and 450 (ok) | 99 + 541 = 640 MB |
  The estimate is 1.28x to 1.42x the measured need at the points above. It is a model fitted to these two synthetic profiles. It is not proven for other row shapes (more distinct SKUs per byte, many marketplaces, many findings), and real Amazon rows are not measured.
- With the budget on, commit recorded in the report: wide 300k at --max-old-space-size 700 ok (RSS 727 MB); wide 300k at 600 ok (estimate 640 MB is under v8's reported limit of about 650 MB; RSS 656 MB); uniqueSku 400k at 700 ok (RSS 702 MB); uniqueSku 999,999 at 1700: ok in two runs but with large run-to-run spread (24.6 s and 1643 MB RSS, then 43.6 s and 1749 MB RSS), so 1M narrow rows at 1700 MB is at the edge on this box, not comfortable. Earlier claim "1M ok at 1700" holds only for narrow rows and only barely. Default heap (about 1021 MB): the estimate allows about 670k rows of the uniqueSku shape (141 B/row) and about 500k of the wide shape (v8 reports about 1070 MB for the default).
- Parse peak (C1 F7): 300k identical-looking rows, peak growth 113-115 MB with 82 MB retained (was 190-226 MB after the F1 fix; 06ed491 measured 94-96 MB). Test: test/b1-chunked/peak-heap.test.js (limit 150 MB).

## Runtime memory guards (C1 F3c), Synthetic Technical level only
The static model above is only the cheap early refusal. It is a fit to two shapes and can be wrong. Three runtime guards sit behind it, so an unmodelled shape should end in a refusal, not a process abort:
- Parse guard: every 20,000 rows, if heapUsed is over 70% of the heap limit, the file is refused with MEMORY_EXHAUSTED (message carries memoryLimit, runtimeGuard, afterLines). A row cap is a different defect and keeps TOO_MANY_ROWS.
- Predictive engine guard: at the first engine emit, if heap in use x 3.0 is over the limit, the run returns OUT_OF_MEMORY_RISK with no findings. (Engine peak was 2.3 to 2.4x heap in use at engine start on the shapes measured.)
- Engine boundary guard: at later emits, heapUsed over 85% of the limit returns OUT_OF_MEMORY_RISK. A spike inside one engine stage is not seen by this guard; the predictive guard carries that case.
"Refuses cleanly" is proven only for these shapes, each at a small heap in a child process (test/b1-chunked/guard.test.js; with guards off all four abort, exit 134): uniqueRowWide 200k at 200 MB, uniqueSkuWide 200k at 180, manyMkts 250k at 170, manyFindings 250k at 170. Other shapes and the browser are not proven or measured.
The guards are conservative. They refuse some runs that would pass (uniqueSkuWide 300k at 500 MB needs at most 450; uniqueRowWide 600k passes at the default heap with no guard).
Measured with B1_NO_BUDGET=1 (static budget off, so this exercises the guards, not the production path); Node 22.23.5, 1 CPU / 2 GB:
| profile | rows | heap MB | result | wall | RSS MB |
|---|---|---|---|---|---|
| uniqueRowWide | 600k | 500 | refused, MEMORY_EXHAUSTED (parse guard) | 7.0 s | 515 |
| uniqueRowWide | 600k | 700 | refused, OUT_OF_MEMORY_RISK | 6.9 s | 544 |
| uniqueRowWide | 600k | 1070 | refused, OUT_OF_MEMORY_RISK | 6.4 s | 545 |
| uniqueRowWide | 600k | default, guards off | ok | 17.1 s | 1111 |
| uniqueRowWide | 450k | 1070 | ok | 10.3 s | 975 |
| uniqueSku | 400k | 450 | refused, OUT_OF_MEMORY_RISK | 8.1 s | 533 |
| uniqueSku | 400k | 600 | ok | 10.3 s | 653 |
| uniqueSkuWide | 300k | 400 | refused, OUT_OF_MEMORY_RISK | 3.3 s | 284 |
| uniqueSkuWide | 300k | 700 | ok | 9.1 s | 727 |
Not reproduced: C1's own 179 B/row shape (its generator was not available to this work). uniqueSku 999,999 at 1700 MB was measured before the guards and not re-run with them; the predictive guard may now refuse it. The earlier "1M ok at 1700" holds only for narrow rows, before the guards. Measured on the commit that contains this section.
Production path (budget and guards on), uniqueSku 999,999 at 1700 MB: ok, 24.6 s, RSS 1746 MB (one run; the guards did not refuse it).
