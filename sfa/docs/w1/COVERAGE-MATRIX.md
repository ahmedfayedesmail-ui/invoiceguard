# W1 format coverage matrix (public material only)

Every source below is third-party and unverified. No real Amazon file was read. Fixtures (test/w1-real/fixtures, built by build-fixtures.py) are written from the public descriptions, not from the parser. Author is the ingest owner: an independent reviewer is still needed.

| # | Format | Public source | Parser result (observed) |
|---|---|---|---|
| f1 | Currency only on the summary row, blank on detail rows | booksready.org sample, robnu.com | Detail currency null, summary currency USD read. Detail money held (heldNoCurrency). No fee finding can be priced. GAP |
| f2 | Currency on every row | old V1 doc text | Read |
| f3 | UK dotted dates `25.10.2024 14:28:39 UTC`, point decimals | booksready.org | Read, day ISO |
| f4 | DE decimal comma and thousands dot | booksready.org (only the comma is sourced; the thousands dot is my assumption) | Read |
| f5 | FBA shipment id in order-id, reversal rows with empty order-id | amzn/selling-partner-api-models issue 5353 | Read; unknown types held and disclosed |
| f6 | Two settlements, two currencies in one file | none (my construction) | Read per row |
| f7 | INR | robnu.com | Read |
| f8a-d | UTF-8 BOM, UTF-16LE BOM, windows-1252, Shift-JIS | none (encodings not documented in what I read) | First three read. Shift-JIS is read as windows-1252 and disclosed as guessed (wrong text, money fine) |
| f9 | CRLF | none | Read |
| - | Header `type` instead of `transaction-type` | dataprep.dev (low grade) | Refused MISSING_CONTEXT_COLUMNS (correct) |
| - | Mixed decimal styles in one file | none | Refused MIXED_NUMBER_FORMATS |

## Columns of the 24 not read (8; the parser reads 16)
- settlement-start-date, settlement-end-date, deposit-date: period and payout dates. Not used, so period coverage comes from posted dates only. Dates on the summary row are UTC in the files described; Amazon's PDF periods are PDT/PST (StackOverflow 79861412), so edges may differ by hours.
- merchant-order-id, merchant-order-item-id, adjustment-id: alternate identifiers. Not used for joins.
- fulfillment-id: described publicly as the channel (`AFN`, `Amazon` for AWD fee rows; issue 5353). Not read, so FBA and merchant-fulfilled lines are not told apart by this column. The earlier note that it "holds a currency code" is the issue reporter's claim and is probably wrong.
- promotion-id: promotions not attributed.

## Silent-wrong-money risks
1. f1 layout: held and counted, not lost, but every D rule that needs a currency does nothing on such files. Proposed fix (design decision, not done): carry the summary row's currency to blank-currency detail rows of the same settlement-id, only if valid, counted and disclosed.
2. Order-id is not always an order (issue 5353). Any rule that treats a non-empty order-id as an order can misfire on FBAFees rows.
3. Dates from the summary row are not read, so a settlement split across periods is judged only by posted dates.

## Order-less lines in overlapping files (engine owner A's request; fixtures g1a, g1b, g1c)
Lines with empty order-id, a SKU and a date (ServiceFee, FBA Inventory Fee). Engine behaviour observed, not a claim about real files:
- One file: counted once.
- Same file twice (same settlement id): lines counted twice. Caught only because the settlement total no longer adds up, so both files are marked not reliable.
- Partial repeat under a different settlement id (2 of 4 lines repeated, own summary total correct): both files reconcile ok, the 2 repeated lines are counted twice, no overlap note. Cross-file overlap detection and the F12c merge both skip lines with no order-id, by design.
Open question: a real recurring charge (same SKU, date, amount) is legitimate, so merging order-less lines by sku+date+amount is unsafe. Needs a rule from engine owner A, with a disclosure, not a silent merge.

Update after engine A @2767b6f (merged into this branch): g1b (4 of 4 shared) and g1c (2 of 3 shared) are refused as DUPLICATE_UPLOAD. g1d (1 of 4 shared, under 50%) is audited; D7 gives possibleRepeat {lines 1, amount 1.50} and a data-quality note. Expected figures for g1d were derived by hand from the fixture. Still unverified whether real files repeat lines this way.
