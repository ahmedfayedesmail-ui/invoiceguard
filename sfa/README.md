# Settlement Fee Auditor (SFA), prototype

Synthetic-data prototype. Isolated in this directory. It imports nothing from the InvoiceGuard product code, makes no network request, stores nothing, and is not merged or deployed.

## What it does
A seller drops an Amazon Flat File V2 settlement report (and optionally an FBA Fee Preview file and their own true dimensions). Everything runs in the page. The output is a findings list sorted by money, and per finding an evidence CSV and paste-ready case text. Each finding carries a formula, row references, assumptions, and a "what this does not prove" line. The word used is "evidence".

Rules D1-D8 are described in docs/SPEC-ADJUSTMENTS.md. Official schema facts and doc URLs are in docs/SCHEMA-VERIFIED.md.

## Architecture and why
- `src/engine.js`: pure function `runAudit({settlements, feePreview, declared, surcharge, claimWindow})`. Pure so it can be tested without a browser and cannot do I/O.
- `src/parse.js`: tolerant parser. Rejects the removed V1 and XML reports with a migration message, counts bad cells and truncated lines, guards duplicate settlement ids.
- `web/`: static page with a Content-Security-Policy of connect-src 'none', so the browser itself refuses network calls. Findings are built with textContent, so hostile SKU text is shown as text.
- `gen/generate.js`: seeded synthetic generator with an independent fault ledger. It does not call the engine.
- `tools/eval.mjs`: scores engine output against the ledger.

## Run
    npm test                      # needs puppeteer-core and Chrome for test/ui.test.js
    node tools/eval.mjs 300       # clean profile; add --noise 0.08 for the noisy profile
    open web/index.html           # any static file server

## Evidence
See docs/EVAL-RESULTS.md (clean) and docs/EVAL-RESULTS-NOISY.md. Clean scores only show that the engine agrees with its own generator. The noisy profile is the more honest number. Neither is validated on real Amazon files.

## Limits, stated plainly
- Never run on a real Amazon file. Fee-row quantity and date formats are unpublished. The engine assumes per-unit fee = amount / quantity.
- The line dictionary is unofficial. Amazon publishes no list of amount-description values.
- No tier table, so size-tier crossings give no money. No storage fee check. M05 not included.
- Claim windows and surcharge rates are unverified and are seller inputs only.
- D4 is estimate-based. D2, D3, D7, D8 carry no claimable money.
- Findings can overlap, so totals can double count. The page says so.
- Tests were written after the first engine draft. Engine and generator bugs found by the eval are listed in docs/PROGRESS.md.
- Not legal or tax advice. No promise that Amazon accepts any case.
