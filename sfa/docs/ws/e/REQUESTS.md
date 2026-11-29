# Workstream E: requests to other owners

1. **C (src/runtime/worker-core.js), B (declared parsing).** The page now sends the dimensions file as bytes (per the runtime protocol). `worker-core.js` decodes it to text and passes the text to `runAudit` as `declared`, but the engine iterates `declared` as a parsed list (`{sku, longest, median, shortest, dimUnit, weight, weightUnit}`). Result today: D3 (dimension mismatch) and D9 silently do not run after the redesign, while the page lists them as "will run". Needed: the worker core (or ingest) must call the declared-dimensions parser on the decoded text, with the 5,000-row cap disclosed as a note. The page's own validation checks the seven column names and warns about blank cells.
2. **I (src/index.js facade).** Web still imports `src/engine.js`, `src/parse.js`, `src/export.js`, `src/rulepack.js` (legacy facades) for validation and the evidence pack. Switch to the facade once it exports `parseSettlement`, `parseFeePreview`, `validatePack`, `evidencePack`, `clean`, `csvRow`.
3. **D (src/report).** `web/ui/exports.js` is a transitional exporter. It adds the group column, group subtotals from `report.totals`, and the folder layout. When `src/report` ships the `sfa-evidence.v2` bundle (manifest, hashes, report.json), switch the Download button to it and delete `web/ui/exports.js` and `web/ui/zip.js`.
4. **A / F (gate).** The page reads `claimState` and `report.totals.byCurrency` and `reasons[]`. Until they exist it falls back to v1 flags and shows counts only, with the engine's single total labelled "upper bound at most". In v1 output D4 (Fee Preview estimate) has `claimable: true` and is inside `totalsByCurrency`, which is why the page does not show that figure as confirmed money. D4 should be `estimate_only` or `needs_review`, decided by A and F.
5. **I (tests).** `window.__report` and `window.__netAfterLoad` are removed from the shipped page (security finding S-1, S-8). `test/ui.test.js` (frozen v1) asserts both and fails. It needs its two assertions removed, and the live counter assertions replaced. `test/e-web/ui-states.test.js` covers the same ground without hooks.
6. **G (web/demo).** `app.js` imports `gen/generate.js` for the demo. Replace with `web/demo/**` when it exists.
7. **I (CSP).** No change needed. The page uses inline `<style>` only, same-origin module scripts, and a same-origin module worker.

## 8. submitState and blocked money (architect)
The UI needs these exact names before it can show the second axis:
- per finding: submitState ("ready" | "blocked") and submitBlockers[] (each with a code and a seller-readable sentence from the engine)
- per currency in totals.byCurrency: the blocked amount of the claimable money, and the blockers that cause it, so the page can print "claimable X, of which Y is blocked until Z" without adding anything itself.
Until these exist the page will say submit-readiness is unknown and will not imply claimable money is ready to claim.

## 9. Demo audit fails the bundle's own integrity check (engine/report owners)
On the synthetic demo, buildBundle refuses: D1 finding 1 cites rows that add to 507.60 but the reversal lines are not cited, and D4 finding 2 states 479.40 against cited rows adding to 507.60. The page shows "Downloads were not built" and lists the issues. This is correct behaviour for the page. Someone must make D1/D4 cite their reversal rows (or fix D4), and the gate must write report.totals.

## 10. Coverage per run
Done: the page renders the engine's canonical coverage.run, coverage.packs and coverage.perRule (7ee7bc2). Absent coverage prints that the run did not say which tables or checks it used. Unknown dispositions are counted, never listed as used or checked. The page uses no coverage shape of its own.

## 11. web/methodology.html still carries the old privacy sentence (not an E path)
Line 8 says "The page asks your browser to refuse every network request". The agreed wording is the one now on index.html: "Your files are read by this page only and are never sent anywhere. The page's code makes no network requests, its security policy blocks them, and a test tries every route a page can use to send data and finds none. Opening the page or the methodology link loads it from where it is hosted; your files are not part of that." Line 24 also says "Amazon does not publish a list of fee description values..." and should be checked against the same rule: never state a limit of Amazon's publishing when the limit is ours. The E sweep test excludes this file for that reason.
