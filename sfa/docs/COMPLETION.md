# SFA v2 completion map

Checked against the integrated tree feat/sfa-v2. proven = a named test or artifact on this branch passes. Anything planned, drafted or on a side branch is partial. No evidence found = not started. Owner: Integration Lead. Update on every row change.

| # | Criterion (owner's words) | Evidence on the integrated tree | State |
|---|---|---|---|
| 1 | A user can open the product and understand how to use it | web/index.html, web/methodology.html, docs/UX-V2.md; test/e-web/ui-states.test.js (3 states); no test of comprehension or first-run guidance | partial |
| 2 | A user can upload supported files and verify their integrity | test/b-ingest/{ingest,reports,corpus,feepreview}.test.js, test/c-runtime/declared.test.js; encoding note and Shift_JIS refusal do not reach report.dataQuality (test/f-safety S3.17 is an open TODO) | partial |
| 3 | A full end-to-end analysis runs | test/integration/golden.test.js (24 cases), test/integration/pipeline.test.js (engine to bundle to page model, 4 scenarios; v2-shape check is todo until A's gate round), test/scenarios.test.js, test/g-quality/e2e/journeys.ui.test.js (currently red, harness counts module loads as requests) | partial |
| 4 | Results are accurate, traceable and reviewable | test/a-engine/refs-provenance.test.js, test/contracts/report-contract.test.js, golden.json (money unchanged vs wave0 in 24 of 24); test/d-report 132 pass 0 fail on c5b11d0 | partial |
| 5 | The user understands detected amount vs estimate vs proven discrepancy | claimState and submitState contracts (src/contracts), test/d-report/d-submit-state.test.js, per-report "does not prove Amazon owes you" line; held cases still count as claimable (test/f-safety B8, open) | partial |
| 6 | Evidence and reports can be downloaded | test/d-report/{d-report-exports,d-evidence,d-bundle-zip,d-roundtrip}.test.js, test/g-quality/property/export.test.js (EXP-2, EXP-4 red); d-report suite green on c5b11d0 | partial |
| 7 | No data and no error disappears silently | test/c-runtime/{job,budget}.test.js, test/f-safety/hostile-files.test.js, test/g-quality/property/invariants.test.js; open: encoding issues not surfaced (S3.17), null declared input (S3.14), no aggregate cap (S3.16) | partial |
| 8 | Large files work within declared and tested limits | test/c-runtime/perf-bounds.test.js, docs/ws/c/BENCH.md, tools/bench/run.mjs, limits in docs/ARCHITECTURE-V2.md section 7; real-device and 500k-row run on the final tree not repeated by integration | partial |
| 9 | Technical, security and adversarial tests specified have passed | npm test per directory: at c5b11d0 green: a-engine, b-ingest, contracts, integration, d-report; red: c-runtime 1 (limit-agreement 100 MB engine vs 60 MB page), e-web 3 (expects 100 MB wording), f-safety 5, g-quality 1 (J2), v1 fixed after; mutation table on the final tree: see MUTATIONS section below | partial |
| 10 | UI and experience at a professional product level | web/ (app.js, styles, i18n, ui), docs/UX-V2.md; test/ui.test.js and test/f-safety/browser-egress.ui.test.js; no visual or usability review artifact | partial |
| 11 | Complete user journey tested with varied synthetic files | test/g-quality/e2e/journeys.ui.test.js (J1, J2, J3, J6, J8 red), test/g-quality/fuzz/fuzz.test.js, test/b-ingest/corpus.test.js, fixtures/ | partial |
| 12 | Every claim and advertised property has test evidence | test/f-safety/claims-and-supply-chain.test.js and claim-text-injection.test.js (S5.1, S5.3 registry drift fixed on d825b22, to be re-verified in the full run); test/f-safety/net-static.test.js (CSP connect-src none) | partial |

## Mutations (final tree, restricted run)
Not yet recorded. Filled in when the run completes.
