# Declared performance budget (source: src/runtime/budget.js, tested in test/c-runtime)

| | Worker (normal) | Main-thread fallback (no Worker) |
|---|---|---|
| bytes, all inputs together (settlements + Fee Preview + declared + rule pack) | 100 MB | 1.5 MB |
| Fee Preview | 100,000 rows, 30 MB | same inside the total |
| declared dimensions, rule pack | 50,000 lines and 5 MB (same as the ingest parser), 1 MB | same |
| rows per run (all settlement files together, data lines) | 500,000 | 10,000 |
| bytes per run | 100 MB | 1.5 MB |
| bytes per file | 100 MB | 1.5 MB |
| progress event | at least every 250 ms when the engine reports it, a stage event otherwise | same |
| cancel | under 1 s (Worker terminate), asserted in Chrome | stops at the next step boundary |
| page thread block | under 100 ms (asserted in Chrome: measured 3 to 7 ms) | about the audit time: 0.5 s at cap on the reference box |
| reference time at cap | 500k rows about 5 s audit, about 11 s end to end in Chrome | about 0.5 s |
| reference memory at cap | about 1.1 GB in the Worker (not testable in CI; measured) | about 0.1 GB |

## What happens at the cap
Preflight counts newline bytes before decoding anything. Over the cap the run is refused with a plain sentence: the row count found, the limit, "Split the report by date range and run it in parts", "Nothing was checked, and nothing was cut off silently". Nothing is parsed, so the page cannot run out of memory first.
v1 behaviour this replaces: the 150 MB cap was about size only; about 1M rows fit in 150 MB, needing about 2.2 GB, which crashes the tab on many machines; and the parser cut rows at 1,000,000 with only a note.

## Why 500k and 100 MB, not 150 MB / 1M
Measured 2.2 KB per row. 1M rows is about 2.2 GB in one tab: fails on a 2 GB box (observed), phones and 32-bit or low-memory browsers. 500k is about 1.1 GB: fits a normal desktop. The limit is declared (visible before a run) and tested. It can be raised only after R2 to R4 (memory) land and the bench shows the peak.
## Streaming
Not built. A true streaming parse cannot work with the current rules: D1 sorts a series by date over all of its rows, reconciliation compares a settlement's whole row sum to its summary line, and duplicate collapse needs every raw line. Chunking would change results. The honest alternatives are the budget above, and R2 to R4 which cut memory without changing results.
