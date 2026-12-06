# Declared dimensions: SFA's own input format

Not an Amazon report. The seller types their own measurements. Their data quality, not Amazon's, decides whether a size-tier finding (D9) is real, so every rule is strict and every rejected line is counted by reason. Code: `src/ingest/declared.js` (`validateDeclared`, `parseDeclared`). Tests: `test/b-ingest/ingest.test.js`.

## Schema
Header row, tab or comma separated (chosen by the first line), UTF-8 text. Header names ignore case, spaces, hyphens and underscores (`dimUnit`, `dim-unit`, `DIM_UNIT` all work). All seven columns are required.

| column | rule |
| --- | --- |
| sku | non-empty, matched byte-exact (case matters) |
| longest, median, shortest | number > 0, and longest >= median >= shortest. Never re-sorted for the seller |
| dimUnit | `cm` or `in` |
| weight | number > 0 |
| weightUnit | `kg`, `g`, `lb` or `oz` |

Numbers: digits with `.` or `,` as decimal mark, no thousands separator (`parseLoose`). Quoted fields work (`"12,5"`).

## Validation rules
- A line that breaks any rule is NOT used and is counted by reason: `missingSku`, `sideMissing`, `sideInvalid`, `sideOrder`, `dimUnit`, `weightMissing`, `weightInvalid`, `weightUnit`, `tooManyCells`, `conflictingDuplicate`. `issues[]` holds line, SKU and reason (first 200). Nothing is corrected, converted or guessed.
- Duplicate SKU with identical values: counted once (`collapsedDuplicates`). Different values: every line of that SKU is rejected.
- Each used row has `source:'declared'`, `file`, `fileName`, `line` (1-based physical line).
- Whole-file refusals: `EMPTY`, `MISSING_COLUMNS` (names the missing ones), `DUPLICATE_COLUMN` (repeated header column), `BLANK_HEADER` (empty header label), `TOO_MANY_ROWS`, `TOO_LARGE`, `NO_VALID_ROWS`. `parseDeclared` returns null for these (architecture contract); use `validateDeclared` for the reason.

## Cap (a B proposal, not from the architecture doc)
50,000 data lines and 5 MB. Over the cap the file is refused, not truncated (the old `web/app.js` parser silently cut at 5,000 lines). Change `DECLARED_LIMITS` if the architect disagrees.

## Sentences for the UI (exact, from `DECLARED_MESSAGES`)
- Not added: "No declared-dimensions file was added. Size-tier checks against your own measurements were not run."
- Empty: "The declared-dimensions file is empty. Nothing was checked against your measurements."
- Missing columns: "The declared-dimensions file is missing the column(s): {cols}. It needs a header row with sku, longest, median, shortest, dimUnit, weight, weightUnit (tab or comma separated). Your measurements were not used."
- Too many lines: "The declared-dimensions file has more than {max} lines. It was not read. Split it or remove SKUs you do not need."
- Too large: "The declared-dimensions file is larger than 5 MB. It was not read."
- Some lines rejected: "{n} line(s) of the declared-dimensions file were not used because a value is missing or not valid (see the reasons). Those SKUs are marked as not checked against your measurements."
- Nothing usable: "No line in the declared-dimensions file could be used. Your measurements were not used, so size-tier checks are marked as not checked."

`declaredMessage(code, {n, cols, max})` fills the placeholders. The engine must treat a SKU with no accepted declared row as "not checked", never as "matches".

## Stats the UI can name (settlement and Fee Preview)
`describeSettlement(result)` and `describeFeePreview(result)` (`src/ingest/summary.js`) return `[{code, count, text, severity}]`, severity `held | ignored | degraded | info`. Codes: OVER_CAP_ROWS, REFUSED_<error>, LINES_NOT_READ_SHIFTED, LINES_NOT_READ_SHORT, LINES_NOT_READ_AMOUNT, LINES_NOT_READ_NO_SKU, DATE_TIME_UNREADABLE_DAY_USED, DATE_UNREADABLE, DATE_AMBIGUOUS, ENCODING_GUESSED, ENCODING_REPLACEMENT_CHARS, LINES_TRUNCATED (legacy facade only), QUOTES_UNCLOSED, QUOTED_MULTILINE, COLUMNS_IGNORED, SUMMARY_ROWS, BLANK_LINES, DUPLICATES_COLLAPSED, VALUES_UNREADABLE. Raw counters on `result.stats`: `rowsNotRead` (= longLine + shortLine + badAmount), `rowsWithoutDate`, `dayFromBadDateTime`, `dayPrecisionRows` (includes lines that only ever had a day).
