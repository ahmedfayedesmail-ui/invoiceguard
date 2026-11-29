# Requests from workstream B to shared-file owners

1. Engine owner: `classify()` in the engine path still keys on description alone (any `FBA*` prefix becomes `fba_fee`) and Principal is hardcoded. `src/ingest/dictionary.js` exports `classifyPair(amountType, desc)` (exact pair, else `unclassified`) for the engine to use. Not changed by B.
2. Engine owner: the engine should call `parseSettlement` from `src/ingest/index.js` (refuses over-cap files with `TOO_MANY_ROWS`/`TOO_LARGE`) and treat `ok:false` as a held state. `src/parse.js` truncates for legacy only. New stats fields to surface: `badDateTime`, `dayPrecisionRows`, `longLine`, `shiftedLines`, `quotedMultiline`, `strayQuote`, `unterminatedQuote`, `encoding`, `encodingGuessed`.
3. Integration: `src/index.js` should export `detectReportType`, `parseDeclared` from `src/ingest/index.js`; `web/app.js` `parseDeclared` can be replaced by it. Declared-file cap and the 100 MB total across inputs are enforced by the caller (per-file caps are in the parsers).
4. Architect: `src/data/report-schemas.js` stays where it is (not in the ownership table). Say if it should move.
5. Engine/runtime owner: pass the decodeBytes result to parseSettlement as opts.decode (needed for ENCODING_JAPANESE refusal and encoding stats).
