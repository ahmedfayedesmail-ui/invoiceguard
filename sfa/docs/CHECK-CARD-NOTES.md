# Settlement Check Card: notes

Local prototype on branch `local/sfa-checkcard`. Synthetic data only. Not a finished feature, and not reviewed by the architect.

## Pain records it answers
R1#1, R1#7, R2#1, R3 B1, B2, B7. Where the source does not state the need, it is an inference (marked in the code comments of `src/report/settlement-check.js` and `web/workspace/check-card-view.js`). Willingness to pay is inference.

## What it shows
Per settlement in an uploaded file: "N of M checks passed. K lines need a human", totals by amount type with the source lines behind each, whether the lines add up to the total the file itself states (yes / no / unknown), a notice at intake when a file or settlement id is already stored, a "What this file cannot tell you" panel, a re-run fingerprint, and per client "files checked / nothing found / needs review". "Nothing found" is shown as a normal result.

## Data shape: `sfa-settlement-check.v1`
One object per settlement (`settlementChecks()` in `src/report/settlement-check.js`, stored as `snapshot.checks` of each period):
`schema, id, fileIndex, fileSha256, settlementId|null, currency|null, period{start,end}|null, status (nothing_found|needs_review|not_read), headline{checksPassed,checksTotal,linesNeedingHuman,text}, checks[{id,status passed|needs_human|not_checked|info,lines,text}], needsHumanLines[{file,line,why}] (capped 200), needsHumanLinesTotal, fileLevel{linesNotRead}, ties{status yes|no|unknown,reason,statedMinor,computedMinor,diffMinor,summaryLine}, categories[{key,label,currency,count,lines[{file,line}],linesTotal,minor|null,unsafe?}], findings{claimable,needsReview,estimate,other each {count,lines}; other = listing-only, unreliable or unverified findings, which count as needs review}|null, cannotTell[{code,text}], fingerprint{fileSha256,normSha256,engineVersion,id}, intake{duplicate}`.
Money is integer minor units per currency. An unsafe sum is `{minor:null, count, unsafe:true}`. Proven and needs-review counts are separate fields and never added.

## Needs numeric review
New integer sums by category and the ties comparison (`categories[].minor`, `ties.computedMinor`). They reuse `toMinor` and `sumMinor`; the ties result is also cross-checked against the existing reconcile result and becomes "unknown" if the two disagree. No detection threshold and no money reducer was changed.

## Limits
- "Ties" compares with the total the file states, not with a bank deposit. Unknown when the file has no total.
- Categories follow the amount type; refunds are not split out.
- The intake notice cannot tell a re-issued settlement from an edited file, and cannot see a rolled-over settlement.
- The fingerprint covers file bytes and engine version only, not settings or reference files.
- Periods stored before this feature show "not recorded".
- The card is computed on the main thread and parses each settlement file a second time at import; very large files may pause the page.
- Line text for a drill-down is held in page memory for the session of the import; after reopening, only stored excerpts exist and other lines say so.
- No claim is made about privacy or offline use here; only the existing stored tests back such claims.

## Reviewer RV1 changes
- Headline is exactly "checks passed" or "N lines need a human" (N >= 1). The M-of-checks count is `headline.detail`. A failing check that cites no line of its own (the sum does not tie, several currencies) is pinned to the settlement's total line so N is never 0 next to a failing check.
- The same file bytes twice: the later copy is a `duplicate_file` card (`countInTotals:false`, no categories, no N) and the rollup counts the file once.
- The same settlement id in files with different contents: neither is guessed at. Both cards are `needs_review`, `countInTotals:false`, with a `duplicate_settlement_id` check. A consumer summing categories must skip cards with `countInTotals === false`.
- No stated total gives status `could_not_tie`, a separate rollup bucket (`couldNotTie`), never "nothing found".
- A file with any line that could not be read makes ties `unknown` (the sum may miss an amount).
- `status` values: nothing_found, could_not_tie, needs_review, not_read, duplicate_file.
- `cannotTell[].standing`: true for the five caveats on every card (NOT_COMPARED_TO_BANK, RATES_NOT_JUDGED, OTHER_SETTLEMENTS_NOT_SEEN, NAMES_LIST_INCOMPLETE, FILE_AS_GIVEN), false for card-specific ones (NO_STATED_TOTAL, CURRENCY_ASSUMED). A consumer that raises attention items should skip the standing ones.
- A card with status `could_not_tie` shows "Could not tie to a stated total" directly under the headline.
- Currency exponent: the card converts amounts with the existing exponent table (JPY 0, KWD 3, default 2) but only when exact. money.js toMinor rounds (1000.50 JPY would become 1001), so settlement-check.js wraps it: an inexact amount gives {minor:null,count,unsafe:true}, ties unknown.
- Sub-precision money (wave-2 reader fix, landed): the reader (both whole-file and chunked) detects excess precision exactly on the normalized raw string at the row currency's own exponent (numbers.js amountParts + hasExcessPrecision). Only an amount that LOSES value past the exponent is counted (stats.subCentAmounts) and rounded to the currency's smallest unit; the original string stays on the row (row.subCent, row.amountRaw). The reconcile accumulates and compares in the currency's own minor units (was hardcoded cents), so a 3-decimal KWD file now ties exactly instead of failing closed, and fractional yen is counted and rounded instead of silently kept. A file that still has counted amounts keeps the fail-closed card (no totals, no tie) but now says the original amounts stay on their rows. Known edge: a blank-currency row is read at the default exponent 2 before any currency carry, so a 3-decimal KWD row whose currency arrives by carry is rounded and counted.
