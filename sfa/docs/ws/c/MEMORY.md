# Memory (workstream C)

How measured: `tools/bench/min-heap.mjs <rows>` runs the whole job (bytes in, report out, as the Worker does) in a worker_thread and bisects `resourceLimits.maxOldGenerationSizeMb` for the smallest heap in which it still completes. That is the real peak-heap need, with the garbage collector working under pressure (the earlier RSS figures, 1.1 GB at 500k, include GC slack and are higher than what a tight heap needs). `tools/bench/mem-case.mjs` gives retained heap after each phase. Synthetic "mixed" file, 1 core.

| rows | file | min old heap, wave-0 tree (before B) | min old heap, integrated tree (B merged) | bytes per row |
|---|---|---|---|---|
| 100k | 14 MB | 112 MB | 120 MB | about 1.2 KB |
| 250k | 35 MB | 264 MB | 279 MB | about 1.1 KB |
| 499k | 71 MB | not run | 546 MB | about 1.1 KB |
Retained after parse alone (rows kept, text kept): 45 MB at 100k, 105 MB at 250k. The rest of the peak is working set: the line array and per-row cell arrays in the parser, the `all`, `fee` and `series` copies and the sorts in the engine.

## Findings
1. Memory is linear, about 1.1 KB per row, with no sign of a super-linear step. The earlier "2.2 KB per row" was RSS, not the heap the audit needs.
2. B's ingest merge did NOT reduce memory: it is about 6% higher than the wave-0 tree (120 vs 112 MB at 100k, 279 vs 264 at 250k). Nothing regressed badly, but nothing was won.
3. The only change I could test is R4's fee-row spread copy (`fee.push({ ...x })` becomes `Object.assign(x, {...})`): 250k went from 264 to 248 MB (6%), 100k unchanged inside the 8 MB resolution; 26 integration/golden tests stay green. It is small and it mutates the shared row object, so it is A's call. Patch: `docs/ws/c/patches/R4-fee-no-spread.diff` (made against the wave-0 engine line, must be re-applied by A on the current engine).
4. No bigger reduction exists without changing the row shape (about 25 fields per row object, about 1.1 KB/row in total). That change belongs to B (row shape) and A (what a rule reads) and has to keep the golden master byte-identical. Candidate list for them, in order of expected size: (a) keep only the columns the rules read (drop orderItemCode, shipmentId, adjustmentItemId, marketplace, settlementId strings from rows that no rule uses, or hold them in typed arrays), (b) do not keep the whole `lines` array and `keys` after the row loop, (c) let `fee` and `series` hold row indexes, not row copies, (d) release `all` after the series are built. I did not do these in other workstreams' files: they are not C's paths and A is changing the engine's series keying right now.

## What it means for a phone
- 100k rows needs about 120 MB of JS heap (about 0.26 GB measured as process heap in the earlier retained-heap run, plus transient). That is a small fraction of a 1.5 to 2 GB tab. Combined with the time result (11.6 s at 6x), 100k is comfortably inside a mid-range phone budget. Published phone figure stays 100,000 rows.
- 500k needs about 550 MB of JS heap plus the text and the page. That fits a desktop easily. Whether it fits a given phone depends on the browser's per-tab heap limit, which this box cannot show. An Android Chrome tab limit near 512 MB (an assumption, not verified) would make 500k fail and 250k pass, so no phone number above 100k is published. If the real device limit is measured, the ceiling is about (limit - 60 MB) / 1.1 KB rows.
- Not measured: real device behaviour, background tab kills, the page's own memory (File objects, the report held on the page, evidence downloads).
