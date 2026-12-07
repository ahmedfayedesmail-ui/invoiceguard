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

## Quadratic hot spot: deriveGlobals window test (red team 17:27), fixed on feat/sfa-v2-measure
Profile (cpu-prof, globalStep6k 144k rows): src/engine/derive/globals.js line 16 (the per-step `sorted.filter` window) plus `median` (a full sort per step) were the top self-time after GC. For each up-step it scanned and re-sorted every step within 2 days, so one account-wide change of n steps cost n x n log n.
Unit level (windowsSlow vs windowsFast, same input, 1 vCPU): 2,500 steps 301 ms vs 11 ms; 5,000: 1,229 vs 21; 10,000: 5,745 vs 17; 20,000: 25,585 vs 45. Slow quadruples per doubling.
Whole-audit curve, profile globalStep6k (6,000 SKUs, every fee +10% on day 14), audit ms: 
| rows | before | after |
|---|---|---|
| 48,000 | 1,008 | 1,040 |
| 96,000 | 2,201 | 2,047 |
| 144,000 | 5,095 | 3,137 |
| 288,000 | 11,966 | 6,134 |
| 415,000 (about 59 MB, the limit) | not run | 8,298 |
500,000 rows is not reachable: synthetic rows are 140+ bytes, so 500,000 rows exceed the 60 MB limit and are refused first. The red team's 14.9 s at 144k is not reproduced on this box (5.1 s before); their file has a different step count, but the cost per step is what was quadratic and the unit table shows it. Output is unchanged: windowsFast equals the reference on 600 random groups (members and insertion order), golden-repro unchanged on 24 cases, test/a-engine and h-deadlines pass.
Not measured: mutations 720 and 721 (they cover this file) were not run to completion (the mutation runner exceeds my 120 s tool limit); only the integrity check (anchors) passes. Please run `node tools/mutate.mjs 720 721` on a box without that limit.

## Findings-heavy export (profile manyFindings: 4,000 SKUs, each with its own step day and size, so one D1 finding per SKU; no global change)
Tool: tools/bench/bundle-case.mjs (audit then buildBundle) and tools/bench/bundle-minheap.sh. 1 vCPU Xeon, 1,993 MB, node 22.
| tree | rows | findings | audit | buildBundle | bundle files / MB |
|---|---|---|---|---|---|
| c43a542 | 48,000 | 269 | 1.0 s | 6.5 s | 273 / 7.6 |
| report-bounds b035379 | 48,000 | 269 | 1.0 s | 6.0 s | 254 / 3.2 |
| c43a542 | 96,000 | 1,633 | 2.0 s | 73.8 s | 1,637 / 20.1 |
| report-bounds b035379 | 96,000 | 1,633 | 2.0 s | 12.2 s | 254 / 7.0 |
Audit alone at 240,000 rows: 3,627 findings, 7.0 s, report JSON 8.7 MB, same on c43a542, c43a542+sec-review and b035379 (the bounds do not touch runAudit's report).
Min old heap (audit plus bundle): 48k rows, 269 findings: 115 MB on both trees. 96k rows, 1,633 findings, b035379: 168 MB (c43a542 not bisected: one trial takes 74 s). So the bounds cap the bundle size and time, but heap is driven by rows, not findings.
Remaining hot spot: comparisonRows (src/report/comparison.js:42) is 72 % of buildBundle at 96k rows. Each finding re-splits and scans every line of the settlement file for its baseline rows, so cost is findings x rows (the cap of 250 detailed findings bounds it only above 250). Report-engine code, not changed here.

## Review of the comparisonRows index (report-bounds 69ff698 vs b035379), perf as independent reviewer
- manyFindings 96k rows, 1,633 findings: buildBundle 16.1 s before, 1.4 s after (this run; the earlier run of the before tree was 12.2 s, so machine noise is about 30 %). Bundle bytes identical: 254 files, 6,971,175 bytes, same overall sha256 (a33161940efae6a8). Tool: tools/bench/bundle-hash.mjs.
- 13 adversarial end-to-end inputs (tools/bench/index-differential.mjs: duplicate SKUs with case or trailing space, odd characters (accents, quotes, backslash, __proto__, constructor, emoji, leading space, separators), two settlement files, same file twice, rows without order id, without order id and item, empty SKU, empty SKU in Fee Preview, short and blank lines, NUL in order id, quantity only on item rows, CRLF): fingerprints identical before and after. Rules reached: D1, D3, D4, D7, D8. D5 and D6 were NOT reached by those inputs.
- Direct differential on comparisonRows (tools/bench/index-direct.mjs old new): 1 difference. Quantity lookup key is order-id + NUL + item-code; an order id containing NUL collides across (order, item) pairs ('a\0b','c' vs 'a','b\0c'). Before: the cited row's own order item has no quantity, so the gap "has no quantity and no other line supplies one" is reported. After: the quantity row of a DIFFERENT order item is cited as the quantity row. Reachable: ingest accepts NUL in order-id (runAudit ok:true on a 3,000-row file with one). Suggested fix: key by a nested Map (order, then item) or JSON.stringify([order, item]).
