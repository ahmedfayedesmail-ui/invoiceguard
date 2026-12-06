# W2d notes: description-cap check moved before deriveFeeLines
Base: fd8c3a8d. Code commit 062d403 (see git log). Validation level: Synthetic Technical only. No Financial Logic, Commercial Readiness or real-world claim.

## What changed
`TOO_MANY_UNCLASSIFIED_DESCRIPTIONS` (cap 2000 distinct unrecognised (amount-type, description) pairs) now runs after loadFiles and after the NO_INPUT and DUPLICATE_UPLOAD refusals, immediately before deriveFeeLines. It counts the same accepted rows with the same dictionary mapping (`classify` from derive/fee-lines.js, now exported, unchanged). Ingest, src/parse.js, row limits, thresholds, stream refusal shape and message text are untouched.

## Measured (synthetic, 250,000 rows, every description unique, 1 CPU, `node tools/bench/cap-position.mjs 250000 <string|stream> <audit|auditstream>`; time includes the audit call only, RSS is the whole process peak including building the input text)
| path | fd8c3a8d | 062d403 |
| runAudit (string) | 3502 ms, 457 MB | 2079 ms, 454 MB |
| runAuditStream | 4072 ms, 386 MB | 2976 ms, 326 MB |
Single runs, not repeated; treat as indicative. Most remaining time is parse/load, which this slice does not touch.

## One behaviour difference (needs the architect's decision)
At fd8c3a8d the refusal was built AFTER deriveFeeLines, so the returned `health` carried what deriveFeeLines had written: rename notes in `health.dataQuality` (up to 20 per SKU plus a summary line, 420 in the 2001-row/20-SKU case), the multi-currency note in `health.notes`, and `health.blindSpots` entries. Moving the check earlier means those are no longer in a refusal. All returned top-level keys, `health` keys, `error`, `message`, empty findings/explained/unchecked and the cap note are identical (pinned by test/a-engine/w2d-cap-position.test.js); only those derive-written entries (and file-level data-quality notes from loadFiles stay) differ. Strictly identical `health` is impossible without running deriveFeeLines, which is the cost being avoided. `tools/bench/cap-fingerprint.mjs` prints per-case hashes of the full refusal for string and stream paths; hashes differ between the two commits for that reason only (checked field by field on a multi-currency case: diff limited to health.notes, health.blindSpots, health.dataQuality).

## Why the earlier early-stop stack (W2/W2b/W2c) was not shipped
R2 / R2b / R2c reviews found repeated contract drift: counting pairs while parsing changed which refusal wins for multi-file input (a good file plus a file that is later rejected for format or row-limit reasons), for blank-first-line files, for maxRows truncation through the parse facade, and string vs stream agreement. The reference tests (R2b-D1..D3, R2c-D4/D5) pass unchanged on this slice because ingest is untouched; they are kept out of the gate on purpose (they test the dropped design). Option kept for separate research: a bounded-memory speculative validation scanner that decides early-stop only when it can prove the file would be accepted by the real parser.

Integration decision: omission of derive-only notes from an entirely refused run is accepted, not byte-identical refusal health. Accepted reports remain identical. On fd8c3a8d versus the integrated W2d tree, 402 catalogue/golden input full report hashes match exactly: aggregate 590c133b5d197821eedb2ad814688b29322cd9f1376b55cf80b35d192d20a629. R2b/R2c ten regression tests retained unchanged, all green.
