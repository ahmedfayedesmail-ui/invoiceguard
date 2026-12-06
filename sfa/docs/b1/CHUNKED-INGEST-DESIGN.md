# B1 chunked ingest: design (written before the build)

Base: local/sfa-round4 @ 36e7c5b. Branch: b1-chunked. Status of this doc: design of record for slice 1-4; "Not built" is listed at the end.

## Problem
`parseSettlement(text)` needs the whole file as one string (60 MB cap, UTF-16 string 2x bytes), then builds a `recs` array of every record (cells + raw) before it makes rows. Memory is about 7.5x the file. The engine also needs every row. Two different memory costs: (1) text and record structures, (2) row objects and engine state.

## What this slice removes, and what it does not
- Removes cost (1): text never exists as one string and records are never all alive. Memory for ingest is O(chunk + rows).
- Does NOT remove cost (2): rows are still one array of objects and the engine still works on all of them. So the supported size moves from "60 MB / 500k rows" to "what the rows plus engine state fit in", which is MEASURED (docs/b1/MEASUREMENTS.md), not assumed.
- The engine state is not mergeable today (see "Mergeable state" below). Not built in this slice.

## Reader semantics kept exactly
`src/ingest/stream-reader.js` is `readTable` with a chunk mode. A record is emitted only when every character the reference reads to decide it lies inside the buffer (line end search, closing-quote look-ahead, the one character after a closing quote, the end of a CR run, the maxQuoted window). Otherwise the bytes are carried to the next chunk. At end of input the remainder is parsed as final, same as the reference. Proof: seeded property test, random hostile text (quotes, CR, CRLF, CR CR LF, tabs, multiline quotes) split at random points and at every single offset, equals `readTable` record for record, counts included.

## Settlement parse over chunks
`src/ingest/stream-settlement.js` `parseSettlementStream(source, opts)`. Two passes over a RE-READABLE source (bytes of a File/Blob are re-readable; a one-shot stream is refused):
1. Scan pass: resolve encoding (same rules as decodeBytes), header, number convention (streaming counts equal to analyzeConvention), record count, cut-off last line, row cap. Only counters are kept.
2. Row pass: the reference row loop, per record, with the settled convention. Per row only the compact row object is kept. Things the reference reads from `recs` afterwards (fulfillment-id, blank currency cell, raw record for duplicate collapse) are computed per record during the pass: channel inline, a set of row indexes with a blank currency cell, a 53-bit double hash (two 32-bit hashes) of the raw record for the per-settlement duplicate check.
Post-loop steps (period check, currency carry, unknown pairs, reconcile, duplicate collapse) are the reference code on the same row array.

Duplicate collapse (fixed after the C1/C3 red teams): the 53-bit hash only NARROWS which records might repeat. The source is read once more, the raw text of just those records is kept, and each repeat is decided on the exact text, as the reference does. A hash collision cannot drop a row (tests force constant and tiny hashes).

## Failure and accounting
- Any source error, decoder error mid-pass, cap breach or accounting mismatch returns `{ ok:false, error }` and no rows. There is no partial result type.
- Row accounting: records_read = header + blank + summary + longLine + shortLine + badAmount + rows_kept_before_collapse + cutLast + trailing_blank; and rows_used = rows_kept - collapsed. Checked inside the parser; a mismatch is a refusal `ROW_ACCOUNTING_MISMATCH`.
- Idempotent: the parser holds no state between calls; the same source gives the same result (tested twice, deep equal).

## Engine integration
`loadFiles` accepts an input item `{ name, parsed, bytes, decode }` (parsed = the stream result). With no `parsed` the code path is the reference path, unchanged. The aggregate 60 MB text check applies to text inputs only; parsed inputs are checked against `STREAM_LIMITS` (src/ingest/stream-limits.js), set from measurement.

## Mergeable state (design only, NOT built)
Findings are per (SKU, currency, marketplace) series (D1,D4,D5,D6,D9,D10) plus run-wide pieces: D2/deriveGlobals (share of SKUs that step on the same day), D8 duplicates (identity key), claim windows (min/max per report), totals (sum per currency, order independent). A shardable engine would: (a) partition rows by hash(sku|currency|marketplace) so each series is complete in one shard, (b) run per-series rules per shard and keep only findings, (c) keep for the run-wide rules a small mergeable summary per shard (counts of SKUs stepping per day, identity-key hash sets for D8), (d) merge in a fixed order so output is deterministic. Open problem: sorted order of findings and ids must equal today's order, and the cross-file dedup in load.js needs the identity keys of all files. This is a separate build with its own equality proof; this slice does not claim it.
