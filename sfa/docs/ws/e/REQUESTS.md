# Workstream E: requests to other owners (status at integration 72e89ed)

Closed since the first version of this file (checked against the code on 72e89ed, not assumed):
- Declared dimensions: `src/runtime/worker-core.js` now calls the declared parser and holds the run with the parser's own reason if the file cannot be read.
- Facade and evidence pack: the page builds the bundle with `buildBundle` and reads `exportView` from `src/report`. `web/ui/exports.js` and `web/ui/zip.js` are gone.
- Gate: the page reads `claimState`, `filingState`, `summaryOf` and `totals` from the report. The v1 fallback to a single upper-bound total is not used.
- `window.__report` and `window.__netAfterLoad` are removed from the page. No test of mine asserts them.
- submitState and blocked money (old item 8): replaced by the filing axis, which the report owns.
- Demo bundle integrity (old item 9): the demo builds a bundle on 72e89ed.
- Coverage panel (old item 10) and methodology page (old item 11): done.

Still open (item 3 below is confirmed, kept for the record):
1. **Engine (windows.js, lines about 147-148).** The engine composes the seller's chosen window source into its own `basis` and `windowNote`. The page prints the report's `deadline.sourceNote` as a quoted block and does not read those two fields. The engine should stop composing seller-chosen text into its own sentences.
2. **Engine, one report-owned sentence.** In the demo the finding's "Why it appeared" ends with a lower-case fragment, "still at the new level in the last row of the file", printed as its own line. The page prints it verbatim. The wording belongs to the report or engine.
3. **B (settlement parser), confirmed by the engine owner.** The same eight documented Flat File V2 columns are listed as not read in `docs/ws/a/FOLLOWUPS.md` ("Known limit: D8 and the cross-file overlap check compare a subset of columns"): settlement-start-date, settlement-end-date, deposit-date, merchant-order-id, adjustment-id, fulfillment-id, merchant-order-item-id, promotion-id. They stay named in `test/e-web/settlement-columns-published-format.test.js`. That file also records a consequence for D8: two lines that differ only in adjustment-id, merchant-order-id or merchant-order-item-id are treated as the same. This item is closed for the page. `posted-date` is used only as the fallback for a blank or unreadable `posted-date-time`.
4. **I (src/index.js, web/demo).** `web/app.js` still imports `gen/generate.js` for the demo, marked with a TODO for `web/demo/**`, which is empty.
5. **F (test/f-safety).** Three reds (C11, S6.3 sku, S6.3 currency) are present on a clean checkout of integration 3fb9c24. They are not caused by the page.
6. **Legacy `test/ui.test.js` (frozen v1).** It asserted the removed `window` hooks. It should be removed or rewritten by I.
7. **CSP.** No change needed.

## From the UX review (feat/sfa-v2-ux-fixes)

- Engine (A): the gate gives no overlap link between D1 and D4 findings for the same money in the demo (overlapsWith is set only for claimable overlaps). The page links the two cards only by identical (file, line) citations. Please set an overlap reference for any two findings that cite the same lines.
- Engine (A/D): data-quality notes carry no severity. The page tells quiet notes (byte order mark removed, file read as an encoding) from real faults by matching the engine's text. Please give each dq note a severity field so the page stops matching words.
- Generator (G): demo weights come out as 0.6000000000000001. The page now writes the demo dimensions file at 3 decimals; the generator should round.
- Marketplace names with a space (for example "Amazon DE") are not plain tokens, so prose shows "marketplace 1". This follows the prose-token rule and is left as it is. If the owner wants store names shown, the engine should supply a short plain code.
