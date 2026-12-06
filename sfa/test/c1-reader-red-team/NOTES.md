# C1 reader red team: notes

Status: harness and fixtures only. B1's chunked reader is NOT attacked yet (not available to C1). Nothing here claims the chunked reader is correct.

Adapter contract (proposal, B1 may adapt; C1 will adapt the harness to B1's real API):
- `candidate(chunks: Uint8Array[], kind: 'table'|'settlement', opts)` and `candidateStream(asyncIterable<Uint8Array>, kind, opts)`.
- Result must equal the reference: `table` = `readTable(decodeBytes(all).text)`, `settlement` = `parseSettlement(text, {decode})`, deep-equal (JSON canon).
- Run against a candidate: `C1_ADAPTER=/abs/path/adapter.mjs node --test test/c1-reader-red-team/`. Without it the concat shim is used (proves the harness runs only).
- Do NOT use `--test-force-exit` for this directory: top-level await tests are cut off silently with it (observed: 42 of 49 ran). The repo runner does not use it.

Files: fixtures.mjs (19 hard cases + latin1 fallback), harness.mjs, differential.test.js (every cut point, 1-byte/small/record chunks, empty chunks), mutants.mjs + mutants.test.js (8 broken readers the fixtures must catch), failure-and-fuzz.test.js (mid-stream failure, cancel, 40 seeded fuzz files, line-ref integrity, row cap, size-rule pin, memory probe).

Open contract questions for B1: (1) reference TOO_LARGE counts decoded UTF-16 units, not bytes (pinned by a test); (2) encoding detection looks at the whole file (UTF-8 validity decides fallback to 1252, Shift-JIS pair count over first 20000 bytes): a streaming reader cannot know the file is invalid UTF-8 until the end, so it must buffer or restart; (3) maxQuoted 5000 look-ahead crosses chunks.

## Round against B1 patch (5855952 + c1 8b5a42a), adapter-b1.mjs
Run: `C1_ADAPTER=$PWD/test/c1-reader-red-team/adapter-b1.mjs node tools/run-tests.mjs test/c1-reader-red-team`; heavy: add `C1_HEAVY=1`.
Differential (19 fixtures, every cut point, 1-byte chunks, record chunks, empties, 40 fuzz seeds, table + settlement): all equal to the reference after removing B1's extra `streaming` field.
Findings (each a failing test): F1 hash53 collision collapses a non-duplicate row (b1-attack.test.js); F3 high-cardinality 999,990-row audit dies from out of memory (heavy, gated); D1 size limit counts file bytes where the reference counts decoded units (failure-and-fuzz.test.js "contract pin").
Memory probe tool: mem-probe.mjs. Parse only 999,990 unique rows: 852 MB RSS, 10.5 s. Audit: 400k unique 1441 MB, 700k unique 1758 MB, 999,990 aborts.
Note: the declared 1,000,000 cap counts the summary line, so exactly 1,000,000 transaction rows + summary is refused (TOO_MANY_ROWS), while docs/b1/MEASUREMENTS.md reports a 1,000,000 row run.
