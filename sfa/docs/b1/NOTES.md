# B1 notes
Entry points (additive, exported from src/index.js):
- parseSettlementStream(source, opts) -> same result shape as parseSettlement plus `streaming:{accounting,decode,textBytes}`. source = string | Uint8Array | { kind:'bytes'|'text', byteLength, chunks() } where chunks() returns a NEW (async) iterable each call (read twice, plus once for the encoding head). opts: maxRows, maxBytes, encoding, decode, isCancelled(), onProgress(o), file, fileName, allowMissingContext.
- chunksFromBytes(bytes, chunkBytes), chunksFromString(text, chunkChars), chunksFromBlob(blob, chunkBytes).
- ingestStreams(files:[{name,source}], opts) -> { ok, inputs } | { ok:false, error, message, file, partial:false }.
- runAuditStream(input, params, hooks, opts): input.settlementSources replaces input.settlements. Read failures refuse the whole run (READ_FAILURES); content refusals of one file are reported like the string path.
- load.js accepts { name, parsed, bytes, decode? } items (additive hook; no `parsed` = unchanged path).
Known differences / limits: see CHUNKED-INGEST-DESIGN.md (hash-based duplicate-line check; precedence between a header refusal and the row cap kept equal to the reference; a source read three times). Duplicate-code risk: the row loop is a copy of settlement.js logic, kept equal by tests, not by sharing. Not built: mergeable engine state, UI/Worker wiring, preflight/limitSentence update, floor entry for test/b1-chunked.
