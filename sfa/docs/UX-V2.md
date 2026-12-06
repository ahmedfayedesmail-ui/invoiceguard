# Settlement Fee Auditor v2: UX

Owner: workstream E. Status: implemented in `web/index.html`, `web/app.js`, `web/ui/*`, frozen at integration 72e89ed. Tested in a real browser at 390 px (phone) and 1280 px (desktop) by `test/e-web/` (32 tests). Screenshots in this round come from the real worker and the real report layer, not a stand-in.

**Architecture rule.** The page owns placement, not words or figures. It builds one export view (`exportView(report, book, {generatedAt})`) with the same instant the bundle uses, and reads only that. Labels, sentences, route labels, the In short card, Next step, Timing and totals are the engine's and the report layer's, printed verbatim. The page never recomputes a total, never adds across currencies, and fails closed with a card if the view cannot be built. A value that came from the seller's file goes into prose only through `web/ui/token.js` (`proseToken`: a plain token as it is, otherwise "<kind> N"). The seller's file name appears only in the chooser.

## 1. Principle

The seller never leaves with only a number. For every finding they can answer four questions without help: where is the problem (SKU, date, row numbers), why did it appear (one plain sentence plus the formula), how solid is it (a group, not a guess), and what do I do next (one step that never promises a refund).

Honesty rules that the layout enforces, not just the wording:

1. Two axes, never mixed. The claim state of a finding (Arithmetic on your rows, needs review, estimate, held and so on, from `claimState`) and the filing axis, which is what you can do about it: **Has a stated claim route**, **Held**, **No claim route stated**, **Past your window**. The In short card shows the four filing groups per currency from `summaryOf`. They are the same money grouped, nothing is counted twice, and none of it means Amazon owes money. Suspicions carry no figure. Totals come from the report (`totals.byCurrency`), per currency, and are never added across currencies. Money with no currency is printed from `totals.heldNoCurrency.text`. The words "ready" and "claimable" are not used in seller text. An empty group says only "No findings in this group.".
2. Estimates look different at a glance: dashed border, "≈" in the badge, "about" before the amount, never in the same tile as confirmed money.
3. Held findings are hatched, the amount is struck through and labelled "not counted", and a red "Read this first" block comes before everything else. A held finding is the seller's state: nothing says Amazon blocked anything.
4. Every finding card shows "What this does not prove" and "Formula" on its face, not behind a click.
5. Nothing is rounded for effect. Amounts are the engine's two-decimal figures. No headline mixes groups or currencies.
6. The page says it does not prove that Amazon owes money, in the results summary and in the footer.
7. Privacy claims are limited to what the CSP and the code guarantee: files are read by the page only, the CSP tells the browser to refuse network connections, no browser storage is used. There is no live "0 requests" counter, because Resource Timing cannot see blocked requests.

## 2. The journey

### 2.1 First visit
Promise (h2): "See where your Amazon fees changed, and why." Under it, three steps (Add files, Check, Read results), then the privacy card. Prototype and synthetic-data badge stays in the header. Primary action is below the fold on phone by design: the seller reads the promise, then the file boxes.

### 2.2 Guidance before upload (step 1)
Four file boxes, in order of need:
- **Settlement report, Required.** Says what it is (Flat File V2, tab-delimited), that several periods can be added, which checks it runs (D1, D5, D2, D7, D8), and that the removed XML and old flat file are rejected.
- **FBA Fee Preview, Optional.** Unlocks D4 and D3.
- **Your own dimensions and weight, Optional.** Names the exact columns. Unlocks D3 with the Fee Preview.
- **Size-tier rule pack, Optional, advanced.** Unlocks D9. States that nothing is built in.
"Limits for one check" lists the declared budget (from `src/runtime/budget.js`) and whether this browser can run in the background. "Try with SYNTHETIC demo data" loads made-up files into the same boxes and runs them, labelled SYNTHETIC.

### 2.3 Validation (before anything runs)
Each file is checked when it is added. Result per file, in the box it belongs to, as a list item with a colour bar and a text prefix (colour is never the only signal):
- **Ready:** name, settlements, lines read, date range, currency, marketplace, and "Adds up to the total written in the file".
- **Ready, with a warning:** the same, plus each warning: file does not add up (lines X vs file Y), no summary row (findings will be held), unreadable lines, cut-off file, undecodable characters.
- **Cannot use:** a title naming what the file is ("This is a Fee Preview report, not a settlement report"), why, and what to do. Covered: wrong slot (settlement, Fee Preview, dimensions), removed XML, removed old flat file, not tab-delimited, empty, missing columns, not JSON, duplicate file, same settlement id in two files, over the size limit.
A rejection also puts a summary card in the results area and clears any earlier results, so old findings never sit next to a new file name. A failed read clears that input entirely (kept from v1 fix P1-1).

### 2.4 Readiness (step 2 and 3)
"Checks you set yourself" is collapsed. Inputs validate inline (all four surcharge boxes or none; rate 0 to 100; window 1 to 3650 days). Step 3 lists every check with a tick or dash and a one-line reason ("Add the Fee Preview report to run this", "Held: the rule pack has expired"). The run button uses `aria-disabled`, so it stays focusable and explains itself ("Add a settlement report to begin."). On phone it sticks to the bottom of the screen.

### 2.5 Progress
Real stages from the runtime (`read, decode, parse, rules, gate`), a native `<progress>` with a value when the runtime reports `done/total`, and a **Cancel** button that is focused on start. Cancel ends the worker, shows "Cancelled. Nothing was checked", keeps the files loaded, and a new run works. If the browser has no Worker, the check runs on the page, the page says it may pause, and the results carry a notice with the smaller limit. Screen readers hear each stage change through a polite live region.

### 2.6 Results
Order, top to bottom, focus lands on the results heading:
1. Heading with the finding count.
2. **Read this first** (red, only if data-quality problems exist).
3. **In short. What this file shows:** one card (`#readout`). Its group tiles (`#group-tiles`, each with `data-group` and `data-count`) count findings by what the file supports; the counts add up to the heading. Groups with no findings collapse into one line (`#group-empty`, "No findings in: ..."), never empty tiles. Findings held for a bad file get their own tile, "File problem: do not use yet". Below it, "By claim route" (`#summary`) regroups the same money by filing route; the filing tile is "Needs review: add a report". With zero findings the card opens with one sentence (`#no-findings`), no alarm colour. Figures are read from the report per currency ("None" when empty, "not stated" when missing, never added across currencies).
4. **Biggest problems first:** up to three findings (confirmed, then decisions, then estimates), each with an Open button.
5. **All findings:** sort (Amount, Importance, Confidence, First posted), filter by group, SKU search, live count.
6. **Download your evidence.**
7. Collapsed: Seen but not flagged, What could not be checked, Report health.
Sorting: Amount is absolute size. Importance is group order (confirmed, decision, estimate, suspicion, held) then amount. Confidence is the engine's confidence label, most solid first.

### 2.7 Drill-down (a finding)
Face: number, claim-state badge, filing badge where the report gives one, title, amount, the report's route label (`routeLabel`, verbatim, under the title; when no route is stated the label is the report's neutral one and the page adds no label of its own), Why it appeared, Formula, rule and first posted date and row count and confidence, review reasons, What this does not prove, then **Next step, What to ask for, Attach, Timing and Before sending, all printed from `nextStep(f, ctx)`** with the same context the bundle uses, so the page and `report.md` cannot disagree (`next-step-agreement.test.js`). A deadline comes from the export view only. The window source the seller chose is shown as the report's quoted `sourceNote` block. The download links appear only for files that exist in the bundle: `evidence-N.csv` always, `case-text-N.txt` and `submission-N.csv` only when the finding has a verified route. "Show the rows, assumptions and downloads" opens the underlying rows: reference (file name and line number), posted date, SKU, description, quantity, amount, order id; the first 20 rows with "Showing 20 of N" and a pointer to the evidence file for the rest; then assumptions and any deadline from the window the seller typed.

### 2.8 Exports
One store-only ZIP, `sfa-evidence.zip`, built by `buildBundle` in `src/report/bundle.js` (the page has no exporter of its own): findings.csv, next-steps.csv, report.md, report.json, `evidence-N.csv` per finding, `case-text-N.txt` and `submission-N.csv` only for findings with a verified route, and MANIFEST.txt with a SHA-256 of every file here and of every file uploaded. The same files are offered one by one. If the bundle cannot be built the page says so and lists the integrity issues instead of offering partial downloads. Links are made with `URL.createObjectURL` on an anchor with `download` and nothing else.

### 2.9 Empty and error states
| State | What the seller sees |
|---|---|
| Run with no file | "Choose a settlement file first", focus moves there |
| Wrong report, XML, old format, empty, junk | Per-file "Cannot use" with why and what to do |
| File over the limit (add time) | Held: "Nothing was checked, and nothing was cut off silently." |
| Over the run budget (rows, total bytes) | Held card with the runtime's sentence plus the same sentence, no results |
| Cancelled | "Cancelled", files still loaded |
| File does not add up | Red Read this first, findings marked Held, not counted |
| No summary row | Warning at add time, findings Held |
| Run refused by the engine (duplicate upload) | "The check did not run" with the message, no results |
| No findings | "Nothing crossed the checks that ran. This does not mean there are no errors", and a pointer to what was not checked |
| Empty filing group | "No findings in this group." and nothing else (`empty-buckets.test.js`, with and without a window) |
| Unverified store (for example ES or DE) | The report's route label and "no filing step is given here". No case-text or submission link (`engine-demo-fixture.test.js`) |
| Seller file text in an error | A fixed sentence ("could not be read. See file N."), never the file's own text |

### 2.10 Mobile layout
Single column under 720 px. Steps and file boxes stack. Tiles stack. Row tables become stacked cards (each cell shows its column name). The run bar is sticky at the bottom. All targets are at least 44 px high. No horizontal scrolling (tested).

## 3. Design system

**Type** (system fonts only, no files): 14 / 16 / 18 / 22 / 28 / 34 px (0.875, 1, 1.125, 1.375, 1.75, 2.125 rem). Body 16 px at 1.55. Hero heading scales with `clamp(1.5rem, 5vw, 2.125rem)`. Weights: 400, 600, 700.

**Spacing**: 4, 8, 12, 16, 24, 32, 48 px. Radius 10 px. Content width 62 rem.

**Colour** (CSS variables). Contrast measured with the WCAG 2.x formula:
| Pair | Ratio | Need |
|---|---|---|
| Ink #17202a on page #f4f6f9 | 15.2 | 4.5 |
| Ink on white | 16.5 | 4.5 |
| Muted #4a5866 on white / page | 7.3 / 6.7 | 4.5 |
| Primary #1d4ed8 on white, and white on primary | 6.7 | 4.5 |
| Confirmed #0b6b3a on #e6f4ec | 5.8 | 4.5 |
| Estimate #7a4b00 on #fff3d6 | 6.7 | 4.5 |
| Suspicion #34455a on #e9eef4 | 8.4 | 4.5 |
| Held #9f1c12 on #fdeceb | 6.9 | 4.5 |
| Decision #5b3a8c on #f0eafa | 7.4 | 4.5 |
| Review reasons #4d3000 on #fff3d6 | 11.0 | 4.5 |
| Disabled button text #3d4a58 on #e2e7ee | 7.3 | 4.5 |
| Focus ring #1d4ed8 on white | 6.7 | 3 (non-text) |
| Input border #6b7a8a on white | 4.4 | 3 (non-text) |
| Drop-zone border #7a8a9b on #fafbfd | 3.4 | 3 (non-text) |
Group is never colour alone: each has a glyph and a word (✓ Confirmed arithmetic, ? Needs review, ≈ Estimate, • Worth a look, ⏸ Held) and a border style (solid, solid, dashed, dotted, hatched).

**Components:** skip link; header with badge; hero with step list; privacy card; file box (heading, tag, unlock line, drop zone with native file input, file list); file item (ready, warning, cannot use, busy); limits panel; collapsible advanced inputs with inline hints; plan list; run bar; progress card (stages, native progress, Cancel); notice card (held, cancelled, error); summary tile (five variants); top-problems list; segmented radio group (sort, filter); text field; finding card (face, flags, details); row table (stacked on phone); download tile; collapsible info card; footer.

## 4. Accessibility target (WCAG 2.2 AA)
- **Keyboard:** everything reachable in a logical order; skip link first; file inputs are native; segmented controls are native radios; details use native summary; no keyboard traps. The run button stays focusable when not ready.
- **Focus:** a 3 px, 2 px-offset ring on every focusable element. Focus moves to the results heading after a run, to the message card on errors, and to the Cancel button when a run starts.
- **Labels:** every input has a visible label or `aria-labelledby` (tested: no unlabeled input). Remove buttons say which file.
- **Announcements:** one polite live region for status (file read, stage change, run finished with the group counts). File lists and the plan are live regions. Errors use `role="alert"`.
- **Contrast:** table above. Text 4.5:1 or better, non-text 3:1 or better. Forced-colors styles keep borders.
- **Motion:** no animation is required. Under `prefers-reduced-motion: reduce` all transitions and smooth scrolling are off.
- **Targets:** at least 44 px on buttons, radios and inputs (36 px for small inline buttons, with spacing).
- **Language:** `lang="en"`. Plain words, short sentences, no jargon without a gloss. String externalisation to `web/i18n/` is parked and not started.

## 5. What is not done
- Real-file testing: none. No real Amazon file was available. Fixtures are our own demo output (`engine-demo-report.json`, labelled as such), a hand-built red-team settlement file, and `amazon-flat-file-v2-published-format.txt`, built from the column list on the Amazon SP-API page (see the header of `settlement-columns-published-format.test.js`). None of them is a seller report.
- Window source: the engine composes the seller's window source into its own basis text; the page prints the report's `sourceNote` instead. That is an engine-side change to finish.
- The word list for the settlement-column parser: 8 documented columns are deliberately unhandled (named in the test). Engine owners should confirm them.
- Cancel is a worker terminate (the engine has no in-run progress), so the progress bar inside the "rules" stage has no sub-progress.
- No human screen-reader pass has been done. Checks were by structure (landmarks, names, live regions) in the browser, not with a screen reader.
- Right-to-left and other languages: not started.
