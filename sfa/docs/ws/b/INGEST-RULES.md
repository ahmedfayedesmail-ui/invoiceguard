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
- We found no date format for the settlement report on the pages we read (whether Amazon states one elsewhere is unknown). The EU dotted-UTC form is grade B (one third party).

## Numbers (numbers.js)
Amazon prints amounts in the marketplace locale: Spain and Germany use a DECIMAL COMMA with a DOT thousands separator ("95,00", "1.234,56"); the UK and US use a decimal dot ("95.00", "1,234.56"). The convention is settled PER FILE, never guessed:
- `classifyAmountShape` says what one amount string proves. Decisive for one convention when only that convention can read it ("95,00", "1.234,56", "1.234.567" are comma; "95.00", "1,234.56", "1,234,567" are dot). AMBIGUOUS when both conventions read it to different values: a single 3-digit group ("1.234" is 1.234 dot-decimal or 1234 comma-thousands). PLAIN when there is no separator (both read it the same). INVALID when neither reads it (letters, currency symbols, broken grouping).
- `analyzeConvention` settles the file from every amount the parser will read: the amount column AND the summary totals, over the whole file, excluding rows the shape check will not read (so a corrupted line cannot decide the convention or trip a refusal).
- A file with at least one value decisive for EACH convention is REFUSED (`MIXED_NUMBER_FORMATS`), whatever the majority. A file with no decisive value and at least one ambiguous one is REFUSED (`AMBIGUOUS_NUMBER_FORMAT`): the message names a real value from the file, says why it cannot be settled (wrong by a factor of a thousand if guessed) and what the seller can do. A refusal the seller can understand beats a total that is silently wrong.
- Ambiguous values in a file whose convention IS settled follow that convention ("1.234" in a comma file is 1234); that is not guessing, the file itself settled it. Integer-only files parse under either convention because both read them the same.
- Spaces and non-breaking spaces are stripped before classification and parsing (same normalisation as `parseAmount`). Currency symbols are never reinterpreted: such amounts are unreadable, counted `badAmount`, and their rows are not read.
- `parseAmount(raw, conv)` itself is unchanged: it parses one amount under a given convention or returns null. Every reader (settlement, Fee Preview, Reimbursements, Inventory Ledger, Customer Returns) settles the convention with `analyzeConvention` and refuses through `conventionRefusal` (one vocabulary, one pair of seller sentences, `MIXED_NUMBER_FORMATS` / `AMBIGUOUS_NUMBER_FORMAT`). `detectConvention` (majority vote, dot on ties) remains only as a legacy export of the parse facade; no reader uses it.
- Rows a parsed file could not read are never silent: the engine counts them per file with reasons (`health.files[].skipped`, including `longLine` for shifted columns), the run result and the coverage block carry `rowsSkipped` / `rowsSkippedByFile`, the report prints "Rows not read: N (file: reasons)", and the run is marked `partial` whenever the count is above zero, so the PARTIAL RUN sentence goes beside every total.

## Caps (declared budget)
- Settlement: 500k data lines, 100 MB per file. Fee Preview: 100k rows, 30 MB. Over the cap the file is REFUSED (`TOO_MANY_ROWS`, `TOO_LARGE`), enforced inside the parsers, never half-processed. The legacy facade `parse.js` alone passes `overCap:'truncate'` because the frozen engine and test expect truncation. Remove with the legacy facade in Wave 4.
- Rows intern repeated strings (sku, description, type, currency, settlement id, marketplace), cache the date parse, and keep the physical line number only. Measured about 130 bytes/row for the row objects at 200k synthetic rows.
- Duplicate collapse compares full original lines during the parse only; they are not kept on rows.

## Detection (detect.js)
`detectReportType(bytesOrText)` follows ARCHITECTURE-V2 2.8. Reads the first 4 KB. `delimiter` is the name (`tab`, `comma`, `semicolon`) from `splitHeader`. Types come from `matchSchemaByHeader`; a fully matched report SFA does not audit (e.g. reimbursements) is `unknown`/`none` with a message. `rulepack_json` is always `probable` (needs validation by the rulepack loader). Declared dimensions are SFA's own format (`sku, longest, median, shortest, dimUnit, weight, weightUnit`).

## Reporting
See DECLARED-FORMAT.md (last section) for `describeSettlement` and the stat codes.

## Dictionary (ingest/dictionary.js, ingest/value-sets.js)
Seed: the rules workstream's observed value sets (12 transaction-types, 7 amount-types, 79 amount-descriptions), embedded as `value-sets.js` GENERATED from `docs/research/data/settlement-value-sets.json` on feat/sfa-v2-rules @06d61bd. Every entry is `observed:true, authoritative:false` with its source URLs. Amazon publishes none of these lists.
- Key is the pair (amount-type, amount-description), compared case-insensitively with spaces collapsed (`FBAperOrderFulfillmentFee` = `FBAPerOrderFulfillmentFee`). The raw strings stay on the row.
- Known = description observed AND amount-type observed AND the pair seen (or the description has no recorded type at all). Anything else is `HELD_UNKNOWN_VALUE`: the row is KEPT, counted (`stats.unknownValueRows`, `unknownPairs`, `unknownTransactionTypeRows`) and described (`HELD_UNKNOWN_VALUE`, `HELD_UNKNOWN_TRANSACTION_TYPE`). No prefix rule. Never an accusation.
- SFA classes (`item_price`, `referral_fee`, `fba_fee`, `shipping`, `tax`, `promotion`) are SFA's reading for 9 pairs; every other known pair is `observed_other`. The same description under another type (e.g. Shipping under Shipment-Fees) is NOT the `shipping` class.
- The summary first row is skipped before classification (it has no amount-type, description or amount).
- Two values in the source file carry `?` in amountTypesSeen (`FBAFees?`, `ServiceFee?`): treated as uncertain types, accepted for those pairs only.
- Single source: the JSON stays in the rules branch; `value-sets.js` is a build artifact. Regenerate when it changes. The engine still uses the legacy `classify()` (REQUESTS.md item 1).

## Regression corpus (test/b-ingest/corpus)
12 synthetic fixtures (ES and DE comma/dotted, cp1252, BOM, CRLF, quoted tab and newline, trailing summary row, duplicate header, zero quantity, summary mismatch, UK GBP split across two files). `build.mjs` rebuilds them and `expected.json` from the intended rows (independent of the parser). `corpus.test.js` checks row count, physical lines, line sum in cents per currency, reconcile status, unknown-value counts, refusals and encoding. Change a fixture only with a reviewed diff of `expected.json`. Not real seller data; real files can differ.

## Fee Preview (feepreview.js) as the fallback evidence source
Purpose: Amazon's own expected fulfilment fee per unit (`expected-fulfillment-fee-per-unit` US spelling, `expected-domestic-fulfilment-fee-per-unit` EU/UK) to compare with Amazon's own charge, with no table of ours between. Also ASIN, FNSKU, dimensions and weight per SKU.
- Refused with a named code: `EMPTY`, `TOO_LARGE`, `TOO_MANY_ROWS` (100k lines, 30 MB), `NOT_TSV`, `MISSING_COLUMNS` (no sku), `DUPLICATE_COLUMN` (a repeated known column), `BLANK_HEADER` (an empty header label), `WRONG_REPORT` (header matches another known report or has settlement-id), `UNKNOWN_SCHEMA` (a sku column but none of the columns we read).
- Units: unit words seen in third-party samples are mapped (in/inches, cm/centimeters, oz, lb, g, kg). Any other word is not converted: the row's dimensions or weight are unusable (`hasDims`/`hasWeight` false) and counted as `unknownUnitRows`. UNVERIFIED: Amazon publishes no unit list.
- Unreadable numbers are counted per column (`stats.unreadable`). Shifted lines and lines without a SKU are not read and counted.
- Duplicate (store, sku): identical values count once, different values make the key ambiguous. `feePreviewLookup(result, sku, {store})` returns `found`, `ambiguous` or `absent`. SKU is byte-exact; store comparison is case-insensitive and applies only when the file has a store column. It never picks the last row.
- `describeFeePreviewContribution(result)` states in plain words what the file lets the report compare and what it cannot show: the expected fee is Amazon's estimate from the file as downloaded, not a bill, and the dimensions are what Amazon holds, not what the product measures.
- Every column's meaning, type and unit is unverified (Amazon publishes names only); see `src/data/report-schemas.js`.

## Reimbursements, Inventory Ledger, Customer Returns (ingest/reports.js)
One reader, one spec per report. Detected by header signature (fba_reimbursements, ledger_detail, fba_customer_returns). Column names are from Amazon's list; types, units, date formats and value lists are UNVERIFIED. Event types, reasons and dispositions are kept as Amazon's raw strings; the tool never decides which one means a loss.
- Refusals (named): EMPTY, TOO_LARGE, ENCODING, TOO_MANY_ROWS, NOT_TSV, MISSING_COLUMNS, DUPLICATE_COLUMN (repeated header column), BLANK_HEADER (empty header label), WRONG_REPORT, UNKNOWN_SCHEMA. Caps: 100k rows / 30 MB (ledger 500k / 100 MB). Never truncated.
- Counted, never guessed: unreadable amounts and integers per column, bad dates, ambiguous dates (e.g. 03/04/2026), shifted lines (more cells than header, not read).
- Customer Returns: the `customer-comments` column is never kept; the drop is counted.
- Lookups (`reimbursementsFor`, `ledgerEventsFor`, `returnsFor`): byte-exact keys, every match returned, an empty key matches nothing.
- Contribution (`describeReportContribution`): what the file shows and what it does not prove. Reimbursements show payments made, not claims owed. The ledger shows what Amazon logged, not fault. A return line shows a unit came back, not that a refund was wrong.
- Nothing in the money engine depends on these yet.

## Seller values in our sentences (ingest/plain.js)
A value from the seller's file (column name, amount-type, description, transaction-type, event type, disposition, currency, encoding label) prints in a sentence we built only when it is a plain token: starts with a letter or digit, then letters, digits and . _ : -, at most 60 characters, no spaces. Anything else prints by position ("column 1", "value 2", "pair 1") and the sentence says how many there were. Raw values stay in the stats data; only prose is guarded.
Known limit, stated on purpose: a value with spaces or unusual characters prints by position only. A seller with multi-word column names sees "column 1, column 2" and has to open their own file for the names. The strict rule stays: a rule that allowed spaces would allow a sentence from the seller's file into ours.
