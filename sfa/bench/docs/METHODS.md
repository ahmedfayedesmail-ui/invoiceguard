# Arm methods (what each arm actually does)

Evidence class of everything in this directory: **Synthetic Technical**. No real seller file, no real Amazon data, no person was timed. Nothing here is Financial Logic validation, Commercial Readiness or Real-world.

## Common unit and answer schema
A unit is one client in one market with six two-week settlement files (p1..p6) and one Fee Preview file. T1 runs each file alone, T3 runs all six. Every arm returns `{findings:[{class, sku|null, firstDay, money|null, currency, state, refs:[{file,line}], formula?, doesNotProve?}], warnings, integrityFlag}`. `state` is `asserted` or `review` (hard flag), `estimate` or `listing` (soft, not a claim), `held`.

## arm `product`
`src/index.js` `runAudit` only, at the pinned product tree (`git rev-parse HEAD:sfa/src` = 5e8035ba97342081eae3a6d7123916db2ed0a81f, equal to the tree at commit 36e7c5b; the runner records both and refuses nothing but reports `srcDirty`). Rule to class map: D1/D2/D4 unit_fee_step, D5 referral_rate, D8 duplicate, D7 unexplained_charge. claimState map: claimable=asserted, needs_review=review, estimate_only=estimate, listing_only=listing, unreliable/unverified=held. Integrity warning = any signal the product raises (not reliable, partial, not ok, any data-quality note, rejected or unread file, skipped rows, reconcile status other than ok); the same rule applies to the clean control and benign cases.
T4 value for a client = EUR-equivalent sum of `money` on hard findings. The product attaches no money to D7 and D8 listings by design, so lump and duplicate amounts do not count toward its T4 value.

## arm `excel` (scripted Excel-pivot method; `arms/excel.mjs`)
A script that does what a careful spreadsheet user does. It is not Excel and measures no human time or error. Steps, in spreadsheet terms:
1. Import all files of the unit into one sheet; keep a column for file number and line.
2. Helper columns: posted day; quantity (from the ItemPrice row of the same order when the fee row has none); per-unit fee = -amount / quantity; refunded-order flag (SUMIFS over Refund rows with an FBA fee for the order id).
3. Pivot SKU x posted order, baseline = the first posted per-unit fee of the SKU. Flag a fee row when it is at least 0.10 above baseline and its order was not refunded. Money = units x (fee - baseline). 
4. Referral: commission / principal per order; baseline = first posted rate of the SKU; flag rows at least 1.0 point above it (increases only). Money = commission - principal x baseline rate.
5. Duplicates: key = type|order|item|description|amount|day, COUNTIF > 1; flag later copies; money = amount of the copies.
6. Lumps: rows whose transaction type is other-transaction with a negative amount.
7. Hand-over table: one row per flag with SKU, kind, first day, currency, amount, number of rows, formula text. Nothing else.
`excel-diligent` adds one check an accountant may do: sum of the lines of each file against the total in the file's own summary row, and unreadable amounts.
Fairness caveats: the script author knows the file layout; a real user has more variance and no row-level formula text; baseline rule and thresholds were chosen by the harness author and not tuned on results. The method has no fee table, no preview use and no integrity check in its basic form.

## arm `checker` (ylishi-style, by written protocol; `arms/checker.mjs`)
We could not obtain or run the real ylishi tool. This arm is our reading of the brief: recompute each FBA per-unit fee from a fee table (US-table style; here the Fee Preview column `expected-domestic-fulfilment-fee-per-unit`) and flag a row more than 0.10 per unit above the table. It covers FBA per-unit fees only; no refund netting (the written protocol does not net), no referral, duplicate, lump or integrity step. Its low T1/T3 numbers on other issue classes follow from that scope. It is labelled a protocol arm, not the real tool.

## External repos
Both were fetched by us with `git clone` (public GitHub, shallow, outside the product; the product has no network code and ran with none). The product never touched the network.
- `prathamk11/amazon-settlement-reviewer` @ 5a4ac38e01d704f091b57504b20526f45e3be5e6: run locally (`bench/ext/run_settlement_reviewer.py`, python 3.10, pandas). A single-settlement overview and "unusual transaction" tool with no per-SKU fee-change, referral, duplicate-amount or multi-period logic. It is NOT force-fitted into T1/T3/T4 (would require inventing a mapping). Scored only on T6 and T8 by `score/ext-reviewer.mjs`.
- `linerss/amazon-fee-ledger` @ 6a37bdd8325d81daf42014c53eeafb5df3c05417: a DuckDB model over its own four CSV schemas (financial events, settlement lines, storage estimates, reimbursements). It does not read settlement flat files. Converting our files into its schema would be our own re-implementation. **NOT RUN.**

## arm `ai` (general AI, fixed prompt x3, run by main)
`ai/PROMPT.md` (fixed), `bench/out/ai/pack/F01..F22.tsv` from `ai/make-ai-pack.mjs` (10 files holding a seeded issue, 8 files of clean clients, 4 damaged/control files), answers scored with `ai/score-ai.mjs` through the same scorer functions. The scorer key (`key.json`) stays with the scorer. Scope: T1, T6, T8 only (six-file drift, 100-client ranking, 1M rows, export are NOT RUN for this arm). Main should run the identical prompt three times in fresh conversations and save each raw reply as run1.json..run3.json.

## API-connected tools
NOT RUN.

## Task definitions and scoring (independent scorer `score/score.mjs`; imports no product or arm code)
- **T1** each file alone. Expected = seeded issues that start in that file. Issues continuing from earlier files are tolerated (neither hit nor false positive). Surfaced = a non-held finding of the same class and currency on the same SKU (no-SKU issues: by cited row, else same day). Money right = within max(0.50, 2%) of that file's own seeded amount. Hard FP = asserted/review finding that matches nothing. Soft flags = estimate/listing findings that match nothing.
- **T2** per seeded issue the matching finding's cited rows: precision against the issue's rows plus other rows of the same SKU, sufficiency (at least min(5, issue rows) true rows cited), formula and does-not-prove text present. (Counts in `scores.json` under T2.)
- **T3** six files together: detected, onset period right (period of first day), hard FP.
- **T4** 100 clients ranked by arm value; GBP converted at 1.15 EUR for both truth and arms (a declared scoring convention, not a rate). Truth value = sum of seeded issue money. Reported twice: with all four issue classes, and with unexplained charges excluded (the product intentionally attaches no money to them).
- **T5** one file of 999,999 rows (163 MB) and variants, measured in a 1 CPU, 2 GB sandbox. Times are of this sandbox only.
- **T6** file 4 of six is damaged in 11 named ways, plus 4 benign controls (untouched, CRLF+BOM, shuffled rows, no final newline). Warned = integrity flag or held finding. Silent wrong = not warned and a seeded issue missing or off by more than max(0.50, 2%).
- **T7** automated rubric over each arm's findings table: finding rows with currency, first day, formula, rows cited > 0 and amount-or-state; limit text; formula-injection cells. Not measured: legal fitness, client readability, workbook usability.
- **T8** clients with nothing real seeded (30 clean, 20 decoy-only): a client is accused when any hard finding appears for it.
