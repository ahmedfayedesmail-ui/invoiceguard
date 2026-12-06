# B1 slice 2 (started): what limits the engine above 1M rows, measured; plan for mergeable state
Level: Synthetic Technical. Code: a74c59f (no engine change made yet). Machine 1 CPU / 2 GB, Node 22.23.5, synthetic mixed profile.

## Measured
- Live heap after GC at 500k rows: after parse 159-172 MB (about 330 B/row); after loadFiles/derive 202-218 MB; peak live 307 MB at the D5 stage (global item map); report-only at the end 161 MB. (tools/b1/mem-stages.mjs, --trace-gc timeline).
- The same 500k audit finishes with --max-old-space-size=400 (RSS 508 MB) and dies at 300. The 761 MB RSS in MEASUREMENTS.md was V8 headroom, not need. So RSS numbers in MEASUREMENTS.md overstate the need by about 1.5x for that size.
- 1.5M rows (213 MB file, STREAM_LIMITS.maxRows raised only for this run, reverted): full audit OK, 168 findings, 32.8 s, 1646 MB RSS at heap limit 1700. 2M: killed (earlier run, same heap limit). The ceiling of this box and profile is between 1.5M and 2M; 1.5M is one run with almost no headroom, so it is NOT declared.

## Coupling inventory (why the engine is not shardable by a simple key today)
Whole-run state read by more than one SKU/series:
- load.js: cross-file order-line signatures (seenBefore/usedFromBefore), overlap sets.
- index.js: two run-wide Maps keyed by long joined strings (identical lines, near-identical lines), one entry per row: the largest per-row structures after the rows themselves.
- fee-lines.js: refundPool, refundRowsOf, reversalRowsOf (by order|item|sku|desc|currency; a refund row may carry no SKU, so a SKU shard would split it from its charge), itemQty (by order|item), unlinkedReversals, series by sku|desc|currency|marketplace, rename notes across series of one SKU.
- globals.js (D2): per currency|marketplace|fee-description groups across ALL SKUs (share of active SKUs, 2-day window, spread), plus a second pass that can add steps of other SKUs to the group.
- D5 (items by order|item|sku|currency), D6 (baseBy/basisBy over all rows), D7/D8/D10 scan all rows, D8 identity map.
- windows.js and calendar.js: rowAt = Map of every row by file:line.
- coverage.js and many health notes: counts and amounts over all rows (text of the report contains them).
- finding ids are made unique run-wide; order of findings follows rule order then series order.
So byte-identical sharding needs: (1) a co-location key that keeps order items, their refund rows and their SKU series together (order id + item code, with refund/reversal rows routed by order item, and SKU-less rows to a global bucket); (2) per-shard run of D1/D4/D5/D9/D10 and keep only findings plus the small group summaries D2 needs (per group: for every up step, time, pct, sku) merged and re-run globally; (3) run-wide counters (coverage, notes) as mergeable sums in a fixed order; (4) a merge that reproduces the reference order of findings and ids. Not trivially key-by-SKU: orders with several SKUs and SKU-less refund rows break it.

## Options (decision needed from the architect)
A. Memory-lean internals, behaviour-identical, ONLY on the chunked path (flag on the engine context): replace the per-row joined-string Maps (index.js dup scans, D8, D5, windows/calendar rowAt built lazily) by structures that need less memory. Expected gain: perhaps 25 to 35 percent of live heap, enough to move the declared limit to about 1.5M to 2M on this box. It does not make the state mergeable. Duplicate-key structures must stay exact (no hash-only keys where a collision creates a finding).
B. True mergeable/sharded engine as described above: a multi-slice build with its own byte-identity proof at 100k..1M on forced shard counts. Lifts the ceiling to disk/OPFS-bound sizes. High risk because of the coupling above.
C. Both, A first.
