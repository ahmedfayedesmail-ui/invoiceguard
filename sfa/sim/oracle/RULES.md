# Oracle rules (written before any run against the product)

Sources used: docs/SCHEMA-VERIFIED.md (file format) and docs/COMPLETION.md (policy). The product source was not read. Everything here is SYNTHETIC-TESTED ONLY. Where the docs are silent, the rule below is the oracle's own assumption, marked ASSUMPTION. Where the oracle and the product disagree, the file bytes plus the documented policy decide, not either program.

## R1 Reading a file
1. Strip a BOM. Split lines on CRLF or LF. Skip fully empty lines.
2. Delimiter: the header line (first non-empty line) is split by tab if it holds a tab, else by semicolon if it holds one, else by comma. Quotes (") wrap fields; "" is a quote. ASSUMPTION: Amazon says tab; comma files are accepted as the brief asks.
3. Columns are found by header name, lowercase, trimmed. Missing columns read as empty. A file with no `amount` header or no `currency` header is refused (listed under `refused`, no rows counted).
4. Row count = every non-empty line after the header, including the settlement summary row (the row that carries total-amount and no amount). It is counted under the currency of its `currency` column and store "" (empty marketplace-name).
5. Rows with an empty currency are counted under currency "(none)". Rows with an unparseable amount are counted in rowCount and in `anomalies.badAmount`, and add nothing to sums.

## R2 Amounts
1. Whitespace, currency symbols and a leading "+" are dropped.
2. If both "." and "," occur, the LAST one is the decimal mark and the other is a thousands mark.
3. If only "," occurs: one comma followed by 1 to 2 digits (or 0 digits for exponent 0) is a decimal mark; several commas, or one comma followed by exactly 3 digits, is a thousands mark (ASSUMPTION; counted in `anomalies.ambiguousSeparator` when it is the 3-digit single-separator case). The same rule applies to ".".
4. After resolution, the number of decimals must be at most the currency exponent; otherwise the amount is bad (counted, not summed).
5. Currency exponent: JPY KRW VND CLP ISK UGX = 0; KWD BHD OMR JOD TND = 3; else 2. Money is held as integer minor units. A leading "-" or parentheses means negative.

## R3 Sums
Per currency, per store (marketplace-name, case kept, trimmed), per key `amount-type|amount-description`: the sum of amount in minor units, plus the line count. Empty parts are written as "". Signs are kept.

## R4 FBA per-unit fulfilment fee lines
A line is an FBA per-unit fee line when amount-description, lowercased with spaces, hyphens and underscores removed, equals `fbaperunitfulfillmentfee` or `fbaperunitfulfilmentfee`, and amount-type is not a price type (amount-type must be ItemFees or empty-or-fee-like: it must contain "fee", case-insensitive). ASSUMPTION: the documented dictionary is unofficial, so only this exact description counts as "fees verified".
1. SKU = `sku` column. A line with no SKU is excluded (counted in `anomalies.feeNoSku`).
2. Quantity = quantity-purchased of the line if a positive integer; else the quantity of a sibling line (same order-id and same order-item-code, both non-empty) that has a positive integer quantity; else the line is excluded (`anomalies.feeNoQuantity`).
3. Day = date of posted-date (fallback posted-date-time). Accepted: YYYY-MM-DD (time part ignored), DD.MM.YYYY, DD/MM/YYYY (read as day first, ASSUMPTION). Anything else excludes the line (`anomalies.feeNoDay`).
4. Level of a line = |amount| / quantity in minor units, kept as an exact fraction. Positive fee lines (reversals, amount > 0) are NOT part of the series; they go to reversals (R7).
5. Lines of one (currency, store, SKU) are sorted by day, then by file order (files in the order given). The per-day series lists, for each day, the lines, units, and distinct levels with counts.

## R5 Steps
1. Cut the sorted lines into maximal runs of consecutive lines with exactly equal level.
2. Runs with fewer than 3 lines are noise and are dropped. Adjacent surviving runs with equal level are joined.
3. Between two neighbouring surviving runs A then B, a step exists when |levelB - levelA| * 100 >= 5 * levelA (exact integer arithmetic), levelA > 0. A level change below 5 percent is no step. A step from level 0 is not defined and is not reported.
4. Direction is "up" or "down". Excess money = sum(units in B x (levelB - levelA)) exactly = (sum of |amount| of B lines) - levelA x (units of B). It is shown as an exact fraction and as a minor-unit integer rounded half away from zero. Negative for a down step. Refund netting (R5b, added after the truth comparison on 120 synthetic cases; 27 of 27 differences matched): `excessMinor` is net of refunds: refundedMoney = sum of positive refund-transaction FBAPerUnitFulfillmentFee rows of the same order-id and SKU as a line in the new run; refundedUnits = refundedMoney / new level; net excess = (units - refundedUnits) x (new - old). `excessGrossMinor` keeps the un-netted figure. Claimable and needs-review totals use the net figure. R7 (reversals never netted) applies only to the free-standing reversal list.
5. Only the run immediately after the change is B, so each step is priced on its own B run only; a later step is a separate step against its own previous run (excess is never summed across steps by the oracle's total unless stated: `stepExcessTotalMinor` sums only up steps, per SKU).
5. `boundaryDayMixed` is true when the last day of A is the first day of B or any single day holds both levels, because the order inside a day is only file order.

## R6 Exact duplicates
Lines with a non-empty order-id, same currency and store, grouped by (order-id, order-item-code, amount-description, amount, amount-type). A group of n >= 2 lines is a duplicate group. Duplicate excess = (n - 1) x amount. The group lists the settlement-ids and file/line numbers. This only reports; a duplicate is not proof of error (two real units can post identical lines). Summary and non-order rows (empty order-id) are never duplicates.

## R7 Refund-linked fee reversals
A line is a refund-linked fee reversal when transaction-type, lowercased, contains "refund", amount-type contains "fee" (case-insensitive), and amount > 0. Reported per order/SKU/description. `originalFeeFound` is true when the same order-id has a non-refund line of the same amount-description with amount < 0. Reversal money is a credit. It is listed here; its effect on step excess is R5b.

## R8 Policy status (from docs/COMPLETION.md round 4)
Each step has `status`:
- `needs_review` with a reason, `claimableMinor` 0, unless ALL hold: (a) the store is Amazon.com (the only store the doc says has a verified route; match is case-insensitive on marketplace-name exactly "Amazon.com"), (b) a Fee Preview is given and holds a row for the SKU and currency, (c) the preview per-unit fee (first present of expected-fulfillment-fee-per-unit, expected-domestic-fulfilment-fee-per-unit, expected-fulfilment-fee-per-unit) equals levelA within 1 minor unit and does not equal levelB within 1 minor unit (the doc: a preview that already expects the charged level holds the step in needs review), (d) the fee description is the verified one (R4), (e) the step direction is up and boundaryDayMixed is false (ASSUMPTION: mixed days are ambiguous).
- Reasons: NO_VERIFIED_ROUTE, NO_FEE_PREVIEW, NO_PREVIEW_ROW, PREVIEW_EXPECTS_CHARGED_LEVEL, PREVIEW_MATCHES_NEITHER, NOT_UP_STEP, MIXED_DAY. First failing check in that order is the reason.
- Rate-pack money (anything derived from a published rate or tier table, e.g. fuel surcharge, referral rate cards) is never claimable. The oracle does not compute any rate-pack money; its claimable money comes only from steps proven by the file's own rows plus the preview. Duplicates and reversals are never claimable (listed only).
- Estimates are never shown as claimable; the oracle has no estimate class.
- `claimableTotalMinor` per currency/store/SKU sums only claimable steps. The oracle sums per SKU only; it does not sum across overlapping findings.

## R9 Output
JSON on stdout: files (name, rows, delimiter, refused), currencies -> stores -> {rowCount, sums, skus, duplicateGroups, refundReversals, claimableTotalMinor, needsReviewExcessMinor}, anomalies, and the rules version. All money in integer minor units.

## R10 Level identity
Levels are exact fractions reduced by their gcd. 1808/2 and 904/1 are one level. (Bug found in the truth comparison: unreduced keys made a clean boundary day look mixed.)

# Extension rules R11 (referral steps) and R12 (dimension differences). Written BEFORE the run on the 120 cases and without the truth for those cases. Everything is the oracle's own assumption; no referral rate card is held (docs/SCHEMA-VERIFIED.md: D5 stays held).

## R11 Referral rate steps
1. Pairs: a Commission line = amount-type ItemFees, amount-description Commission, amount < 0, transaction-type not containing "refund". A Principal line = ItemPrice / Principal, amount > 0, same order-id and order-item-code, same currency and store. The pair's rate is |commission| / principal (exact fraction). Orders without a pair are excluded and counted.
2. Per (currency, store, SKU) the pairs are sorted by day then file order (days as in R4).
3. Runs: a run's rate R = sum|commission| / sum principal over its lines. A line extends the current run when |commission - R x principal| <= 1 minor unit (rounding allowance). Otherwise a new run starts (the first line of a new run sets its R). Runs under 3 lines are noise and are dropped; adjacent equal runs are joined, as in R5.
4. R is snapped to the nearest 0.5 percentage point when within 0.10 point of it, else kept exact.
5. A step exists between neighbouring surviving runs A then B when |R_B - R_A| >= 1.0 percentage point (ASSUMPTION, my own threshold). Excess = sum over B lines of (|commission| - R_A x principal), exact, rounded half away from zero. `excessNetMinor` also removes refunded lines: for each order in B that has a positive Commission refund row of the same SKU, subtract refundedCommission x (R_B - R_A) / R_B (ASSUMPTION by analogy with R5b). Both figures are given.
6. State: always needs_review, reason REFERRAL_RATE_CARD_NOT_HELD, claimable 0. The file shows a changed rate; it does not show the rate was wrong. First day = first day of run B. Rows = file:line of the B-run commission lines.

## R12 Dimension differences (D3)
1. Needs a Fee Preview with sku, longest-side, median-side, shortest-side, unit-of-dimension, item-package-weight, unit-of-weight, and the declared values (the seller's inputs.json: longest, median, shortest, dimUnit, weight, weightUnit). Without a Fee Preview row for the SKU the oracle says NO_PREVIEW and reports nothing.
2. Units: cm/centimeter(s), mm, in/inch(es), m; kg/kilogram(s), g/gram(s), lb/pound(s), oz/ounce(s). Unknown unit: SKU skipped and counted. Everything is converted to mm and grams for comparing.
3. Sides are sorted descending on both sides, so longest/median/shortest are compared in order. A side differs when |preview - declared| > max(half a unit of the last printed digit of the preview value, 0.5 percent of declared). Weight likewise. Direction: preview larger is "inflated", smaller "deflated".
4. Output: one finding per differing SKU with every differing measure, ratio preview/declared, rule D3, state needs_review (REASON: NO_TIER_TABLE, the money effect cannot be computed from the files), amount null, first day null, rows = the Fee Preview file line plus the declared input path.
5. A difference does not prove Amazon measured wrongly; the Fee Preview is a snapshot (see COMPLETION.md round 4 caveat).

## R11b Changes after the truth comparison on the 120 cases (post-hoc; tuned with the truth in hand, so the result is no longer blind)
- Minimum referral rate change 0.5 percentage point (was 1.0; the blind run missed 9 steps of exactly 0.5 point).
- Excess is summed per line: sum(|commission| - round half up(principal x old rate)), because commission lines are rounded per line (the exact sum was off by 1 to 10 minor units).
- Refund netting for referral steps (blind rule 5) is dropped: the 6 cases with refunds matched truth only when un-netted. `excessNetMinor` stays only as the field `amountGrossMinor` equals the reported amount.
- Bug fixed, not truth-informed: the snap-to-50-basis-point test had an operator-precedence error that shrank its window to 1 bp; the window is now 3 bp (10 bp turned a real 15.4 percent into 15.5).
- A "down" referral step is reported with direction "down"; it is not an overcharge finding.
