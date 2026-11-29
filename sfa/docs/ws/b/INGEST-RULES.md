# Ingest rules (workstream B)

Code: `src/ingest/` (decode, reader, dates, numbers, settlement, feepreview, declared, detect, dictionary). `src/parse.js` and `src/dictionary.js` are legacy facades. Sources and grades: `docs/research/amazon-report-formats.md`. Amazon publishes only column names for the settlement report. Every rule below about types, dates, encoding or values is unverified third-party practice or a safety choice, and is labelled.

## Encoding (decode.js)
- BOMs for UTF-8, UTF-16LE, UTF-16BE are honoured. UTF-16 without BOM is detected from NUL byte pattern.
- Strict UTF-8 first. If invalid, fall back to Windows-1252 with `guessed:true` and issue `ENCODING_FALLBACK_1252`. Never produce U+FFFD for a decodable file. Amazon's own sample guide says nothing fixed about encoding (grade A source 588), so this is a guess and is reported.
- Possible Shift-JIS (JP) and mojibake are flagged (`ENCODING_MAYBE_SHIFT_JIS`, `MOJIBAKE_SUSPECT`), not converted.
- Japanese (Shift_JIS / Windows-31J) is REFUSED with the named error `ENCODING_JAPANESE`, not parsed. Detection counts hiragana, katakana and kanji byte pairs (leads 82, 83, 88-9F) in the bytes that failed strict UTF-8; 10 or more flags it. Western European Windows-1252 files do not trigger it (tested). It needs the caller to pass the `decodeBytes` result as `opts.decode` to `parseSettlement`; a caller that passes only text cannot be told. If the seller confirms the encoding (`decodeBytes(bytes, {encoding:'shift_jis'})`, not guessed) the file is read normally. Detection is a heuristic, not verified against a real Japanese file (none used).
- When the encoding was guessed, SKUs with non-ASCII characters are not trusted for matching (note in `notes`).

## Reader (reader.js)
- A field is quoted only if it begins with `"`. It closes at a `"` followed by delimiter, line end or end of text; `""` is an escaped quote. A mid-field `"` is literal (5" shelf).
- Stray and unterminated quotes are literal and counted. Multiline quoted fields are counted. Physical line numbers are never renumbered.
- A record with MORE cells than the header is not read (counted `longLine`, lines in `shiftedLines`), because later columns would be shifted. Shorter records follow the older rule (`shortLine`, cut-off last line).

## Dates (dates.js)
- Accepted: ISO (date, T or space time, Z/UTC/offset), `dd.mm.yyyy [hh:mm[:ss]] [UTC]`, `dd/mm/yyyy` and `mm/dd/yyyy` with the same suffixes. Offsets are converted to UTC.
- Slash dates where both parts are 12 or less and differ are AMBIGUOUS: not guessed, counted `ambiguousDate`. Years outside 2000-2100 are bad.
- posted-date-time unreadable: posted-date is used as a DAY and the row has `datePrecision:'day'`. Counted `badDateTime` and `dayPrecisionRows`, with a note. Nothing readable: `datePrecision:'none'`, counted `badDate`. Never silent.
- Date formats for the settlement report are not published by Amazon. The EU dotted-UTC form is grade B (one third party).

## Caps (declared budget)
- Settlement: 500k data lines, 100 MB per file. Fee Preview: 100k rows, 30 MB. Over the cap the file is REFUSED (`TOO_MANY_ROWS`, `TOO_LARGE`), enforced inside the parsers, never half-processed. The legacy facade `parse.js` alone passes `overCap:'truncate'` because the frozen engine and test expect truncation. Remove with the legacy facade in Wave 4.
- Rows intern repeated strings (sku, description, type, currency, settlement id, marketplace), cache the date parse, and keep the physical line number only. Measured about 130 bytes/row for the row objects at 200k synthetic rows.
- Duplicate collapse compares full original lines during the parse only; they are not kept on rows.

## Detection (detect.js)
`detectReportType(bytesOrText)` follows ARCHITECTURE-V2 2.8. Reads the first 4 KB. `delimiter` is the name (`tab`, `comma`, `semicolon`) from `splitHeader`. Types come from `matchSchemaByHeader`; a fully matched report SFA does not audit (e.g. reimbursements) is `unknown`/`none` with a message. `rulepack_json` is always `probable` (needs validation by the rulepack loader). Declared dimensions are SFA's own format (`sku, longest, median, shortest, dimUnit, weight, weightUnit`).

## Reporting
See DECLARED-FORMAT.md (last section) for `describeSettlement` and the stat codes.

## Dictionary (ingest/dictionary.js)
Pair keyed `(amount-type, amount-description)`, exact match, no prefix rule. The amount-type spellings (ItemPrice, ItemFees, Promotion) are third-party and unverified. Unknown pairs are `unclassified`. The engine still uses the legacy `classify()`; switching it is the engine owner's change (see REQUESTS.md).
