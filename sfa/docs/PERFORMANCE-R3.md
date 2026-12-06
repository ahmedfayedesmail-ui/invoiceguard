# Declared-limit measurements, round 3 (a measurement, not a pass)

Command: `node --no-warnings tools/bench/limit-case.mjs <case>` (the cases of tools/bench/limit-bench.sh), one process each, on head 3a356c3.
Machine: 1 CPU (AMD EPYC), 2 GB RAM, node 22. Synthetic data only. Times on a 1-CPU sandbox are slow compared with a laptop; treat them as an upper bound, not a promise.

| Case | Input | Rows | Result | Time | Peak RSS (includes building the input) |
|---|---|---|---|---|---|
| at | 1 file, 59,074,448 bytes | 418,745 | audit completes, 34 findings, limit notice shown | 7.2 s | 733 MB |
| split-at | 2 files, 58,770,308 bytes together | 418,744 | audit completes | 3.5 s | 569 MB |
| exact | 1 file, exactly 60,000,000 bytes | 415,389 | audit completes | 7.4 s | 759 MB |
| exact-plus1 | 60,000,001 bytes | 415,389 | refused TOO_LARGE before any decoding | 0.1 s | 320 MB |
| over | 60,000,001 bytes | 415,389 | refused TOO_LARGE before any decoding | 0.1 s | 319 MB |
| split-over | 2 files, 60,000,002 bytes together | 419,586 | refused TOO_LARGE (the limit counts all inputs together) | 0.2 s | 281 MB |
| engine-boundary | characters vs bytes | n/a | page and engine agree on every case: 45M characters of 2 bytes (90 MB) refused by both; 30,000,000 two-byte characters (60,000,000 bytes) pass the page and the engine stops it as NOT_TSV; 30,000,001 refused by both | 2.6 s | n/a |

What this shows: the published limit (60 MB over all inputs, about 415,000 rows) is enforced at the byte, the refusal happens before decoding, and a file at the limit completes on a 1-CPU machine in well under a minute.
What it does not show: speed in a browser on a seller's own machine (the browser worker path is covered by the e-web and g-quality tests, not by this bench), behaviour of files with unusual shapes at the limit (the bench file is one clean synthetic shape), or any real Amazon file.
