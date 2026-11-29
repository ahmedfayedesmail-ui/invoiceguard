# S-6b: total input size across files (recommendation for A; the number is a product decision)

Finding: `runAudit` checks each settlement file against `LIMITS.maxBytes` (100e6) one at a time (src/ingest/settlement.js line 32). Nothing in the engine adds the files up. The page layer does (src/runtime/budget.js, `maxBytes` across all settlement files), so the web path is covered. A direct caller of `runAudit`, a future entry point or a test harness is not. Test: hostile-files S3.16 (four strings of 60 MB each, 240 MB in total, each under the per-file limit: today the engine parses them one by one).

Memory arithmetic (measured here on the synthetic generator, Node 22, 1 CPU; real Amazon V2 text is similar, 143 to 183 bytes per row):
| Rows | Text | Heap after the run | RSS | Time |
| --- | --- | --- | --- | --- |
| 50,000 | 9 MB | 73 MB | 139 MB | 0.3 s |
| 200,000 | 36 MB | 268 MB | 338 MB | 1.1 s |
Heap is about 7.3 times the text size, and the browser tab holds the page copy, the decoded text and the parsed rows at once, so plan for about 9 times in the tab. The existing 100 MB cap therefore means roughly 730 MB heap and 900 MB RSS at its edge, on a phone or a low-memory laptop that is where a tab gets killed.

Recommendation (A decides): make the engine refuse a set whose summed length is over `LIMITS.maxBytes`, with `TOO_LARGE` and the same plain message as the single-file case. That needs no new number, because 100e6 is already the documented "across all settlement files" cap in budget.js, and it makes the engine agree with the page. If you want a safer ceiling for ordinary browsers, 60 MB (about 330,000 rows, about 440 MB heap) is where a mid-range laptop stays comfortable; that is a product choice about how large a seller's file set may be.
