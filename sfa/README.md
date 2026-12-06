# Settlement Fee Auditor (SFA), prototype

Synthetic-data prototype. Isolated in this directory. It imports nothing from the InvoiceGuard product code, makes no network request, stores nothing, and is not merged or deployed.

## What it does
A seller drops an Amazon Flat File V2 settlement report (and optionally an FBA Fee Preview file and their own true dimensions). Everything runs in the page. The output is a findings list sorted by money, and per finding an evidence CSV and paste-ready case text. Each finding carries a formula, row references, assumptions, and a "what this does not prove" line. The word used is "evidence".

V2 status (Draft PR, not merged, not deployed, synthetic data only): today the tool detects a file's own internal consistency. After pack selection is wired into the fee check, it will detect divergence from Amazon's published rates; that step is a known follow-up and is not claimed. Accuracy on real Amazon files has not been tested and is not claimed. Money derived from our own rate data is never claimable, only needs_review or estimate_only; a surcharge figure built on a rate the seller typed is estimate_only. See docs/COMPLETION.md and docs/ws/g/FALSE-CLAIMS.md.

Rules D1-D8 are described in docs/SPEC-ADJUSTMENTS.md. Official schema facts and doc URLs are in docs/SCHEMA-VERIFIED.md.

## Architecture and why
- `src/engine.js`: pure function `runAudit({settlements, feePreview, declared, surcharge, claimWindow})`. Pure so it can be tested without a browser and cannot do I/O.
- `src/parse.js`: tolerant parser. Rejects the removed V1 and XML reports with a migration message, counts bad cells and truncated lines, guards duplicate settlement ids.
- `web/`: static page with a Content-Security-Policy of connect-src 'none', so the browser itself refuses network calls. Findings are built with textContent, so hostile SKU text is shown as text.
- `gen/generate.js`: seeded synthetic generator with an independent fault ledger. It does not call the engine.
- `tools/eval.mjs`: scores engine output against the ledger.

## Run
    npm ci && npm test            # test/ui.test.js needs Chrome; a missing Chrome FAILS the test unless SFA_SKIP_UI=1 is set on purpose
    npm run mutate                # 38 mutations (use: node tools/mutate.mjs 0 5 for a range), each must make the non-browser tests fail
    node tools/eval.mjs 300       # clean profile; add --noise 0.08 for the noisy profile
    open web/index.html           # any static file server

## Evidence
Headline, SYNTHETIC data only, never run on a real Amazon file: scored against EVERY fault the generator injected (no eligibility filter), the engine found 83.3% (1049/1259). By rule: D1 75.1% (223/297), D3 52.5% (53/101), D4 74.6% (176/236), D5 76.9% (93/121), D2/D6/D7/D8 100%.
The per-rule 100% in docs/EVAL-RESULTS.md counts only injected faults at or above the detector's own thresholds. The 150 faults below those thresholds are controls: the engine may stay silent on them, and they are reported in the second table of that file, not dropped. Precision is 100% on the clean profile and about 98% for D1 and D4 on the noisy profile (docs/EVAL-RESULTS-NOISY.md). Clean scores show that the engine agrees with its own generator. The noisy profile is the more honest number.

## Data-quality guards (added after an independent verification)
- Each settlement is added up and compared with the total written in its own summary row. A mismatch (cut-off file, missing rows, changed total, half-unreadable file) puts a warning first on the page, in report.md and in findings.csv, marks the findings from that file "not reliable", and leaves them out of the totals.
- Unreadable amounts, unreadable dates, ambiguous day/month dates and short lines are counted and shown.
- Exact duplicate lines are removed only when the settlement adds up to its stated total without them. Otherwise they stay and rule D8 lists them.
- A near-zero earlier fee (under 10% of the new level) is listed as "verify baseline first", not claimable.
- Fee reversals on the same order line are deducted from D1, D2 and D4 money.
- A fee description renamed mid-period is disclosed (the two series are not joined).
- report.md and findings.csv carry the total and the double-count caveat.

## Round 3 additions
- Rule pack (src/rulepack.js): a dated, sourced size-tier table that the seller loads. Nothing is built in. A pack with no source, no review date, no expiry date, past its expiry, or for another marketplace is HELD and the report says why. Fixtures in tests are labelled SYNTHETIC.
- D9 tier crossing: tier from Fee Preview dimensions against tier from the seller's measurements, using the pack. Estimate only, never claimable, never in totals.
- Deadline tracker: a per-finding date and days left, only from the window the seller entered (1 to 3650 days). No window is built in.
- Encoding: UTF-16 files are decoded, UTF-16 read as UTF-8 is refused, undecodable characters are reported. Fee Preview from another account or currency is called out.
- Page: a "what this file shows" readout, a methodology page (web/methodology.html, no script), a rule pack upload, deadlines on cards and in the case text.
- Healthy-file false-alarm rate is in the eval (docs/EVAL-RESULTS*.md).
- docs/PRICING-HYPOTHESIS.md holds the pricing hypothesis. Nothing is live.

## Limits, stated plainly
- Never run on a real Amazon file. Fee-row quantity and date formats are unpublished. The engine assumes per-unit fee = amount / quantity.
- The line dictionary is unofficial. Amazon publishes no list of amount-description values.
- No tier table, so size-tier crossings give no money. No storage fee check. M05 not included.
- Claim windows and surcharge rates are unverified and are seller inputs only.
- D4 is estimate-based. D2, D3, D7, D8 carry no claimable money.
- Findings can overlap, so totals can double count. The page says so.
- Tests were written after the first engine draft. Engine and generator bugs found by the eval are listed in docs/PROGRESS.md.
- The memory model behind the size limits was fitted to three measured points on one machine class (a 2 GB box, Node's default heap): 100,000 wide rows at 406 MB, 200,000 at 740 MB, 300,000 at 1,007 MB. On other hardware it has not been measured, so the limits are a bound rather than a promise about any particular machine or browser tab.
- evidence.csv carries source values as written: a number keeps the bytes the file gave it, and only text that could start a spreadsheet formula is neutralised.
- A file sent twice is recognised by a SHA-256 of its decoded text. Identity is of the decoded text, so the same text in two encodings counts as the same file, and the page says the files "hold exactly the same text", not that their bytes match.
- Not legal or tax advice. No promise that Amazon accepts any case.
- A saved workspace keeps each total as an exact whole number of minor units. When a total cannot be held exactly, it is saved with no number and a flag that says so. A stored null amount cannot be told apart from a finding with no figure: both are saved as null, and both read back as unavailable and are never shown as a zero. The saved format is frozen, so this is written down rather than repaired.

## The product surface

The product is `web/app/`: a shell with a stylesheet, a router and one module per capability, served at `/app`. `web/index.html` is **legacy**: not shipped, not linked, kept only because existing tests load it.
