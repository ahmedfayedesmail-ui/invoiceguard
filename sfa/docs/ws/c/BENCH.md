# Benchmark (workstream C), baseline = engine at feat/sfa-v2 head 70fc12f (unchanged by C)

Reference box: 1 core, 2 GB RAM, Node 22, Chrome headless. Repeat with `node tools/bench/bench.mjs [--max N] [--profiles a,b]` (one child process per case, synthetic files from `tools/bench/synth.js`).
`parseMs` = parseSettlement alone. `auditMs` = whole runAudit (includes a second parse). `maxLagMs` = longest event-loop block on the thread that ran the audit (sync run: equals the audit time, the page would freeze that long). `peakRssMb` = process peak.

## Before (audit on the page thread, as v1 ships)
| profile | rows | MB | parseMs | auditMs | page frozen (ms) | peakRssMb |
|---|---|---|---|---|---|---|
| mixed | 1k | 0.1 | 9 | 15 | 5 | 58 |
| mixed | 10k | 1.4 | 62 | 109 | 100 | 86 |
| mixed | 50k | 7 | 213 | 546 | 536 | 167 |
| mixed | 100k | 14 | 409 | 1012 | 1002 | 262 |
| mixed | 500k | 70.7 | 1965 | 5037 | 5027 | 1084 |
| mixed | 1M | 141 | - | - | - | killed (out of memory) on the 2 GB box |
| one SKU | 100k | 14 | 399 | 941 | 931 | 259 |
| one SKU | 500k | 70.7 | 1932 | 4641 | 4631 | 1089 |
| one fee series | 100k | 14 | 395 | 888 | 878 | 258 |
| one fee series | 500k | 70.7 | 2010 | 4641 | 4631 | 1093 |
| 400 marketplaces | 100k | 14.2 | 406 | 947 | 937 | 260 |
| 400 marketplaces | 500k | 71.5 | 2239 | 4368 | 4358 | 1129 |
| 20,000 SKUs | 100k | 14 | 422 | 1119 | 1109 | 284 |
| 20,000 SKUs | 500k | 70.7 | 1912 | 4937 | 4927 | 1106 |
| 400-char SKUs | 100k | 52.8 | 487 | 1333 | 1323 | 304 |
| 400-char SKUs | 50k | 26.4 | 250 | 695 | 686 | 205 |
| 400 extra columns | 20k | - | see test | | | |
Other sizes (1k, 10k, 50k) for every profile are in the same ratio: about 10 microseconds per row for the whole audit, 4 per row for parse. Nothing is quadratic any more (the median fix holds); every adversarial shape is within 30% of the mixed case.

## After (audit in the module Worker, real Chrome, via src/runtime)
| case | rows | total ms | page thread max block (ms) |
|---|---|---|---|
| Worker, mixed | 50k | 591 | 3 |
| Worker, one SKU | 100k | 1434 | 4 |
| Worker, mixed | 490k | 11525 | 7 |
| Worker cancel at 400 ms (100k) | | returns in under 1 s (asserted) | |
The audit itself costs the same: the Worker moves it off the page, it does not make it faster (see what remains slow). 11.5 s at 490k includes decode, run, and cloning the report back, on a slow shared core.

## What remains slow or heavy
1. Memory, not time, is the real ceiling: about 2.2 KB per row (1.1 GB at 500k, killed at 1M on a 2 GB box). Causes: every row object holds about 15 separate strings, `lines` array plus the `keys` array hold every raw line, every row is spread-copied again into `fee`, and GC took about a third of the time (762 of about 2300 ms at 200k). These are in parse.js and engine.js, which C does not own: see REQUESTS.md R2 to R4.
2. The audit is one synchronous block inside the Worker, so there is no progress inside it and cancel is a Worker terminate. See R1.
3. The no-Worker fallback blocks the page for about the audit time (about 0.5 s at its 50k cap on the reference box, more on a slow phone). It is held to 50,000 rows and says so.

## Note for later: engine cost at the limit (not optimised on purpose, Main 09:50)
Integrated tree, 60 MB (415k rows): 7.4 to 8.2 s in node, 17.9 s in real Chrome on the 1 vCPU box; the older engine took 3.6 s in node on a different CPU (EPYC vs Xeon 8375C). The cause of the roughly 2x was NOT profiled, so it is unattributed between the larger report surface (coverage block, finding shape) and the CPU. If it matters later: profile runAudit at 415k rows on this box first. No time is published anywhere.
