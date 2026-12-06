# C7 challenger notes (round 6), base 9e375ce

Tests: test/b7-office/c7-challenge.test.js (28 tests). On base src/web: 7 pass (guards) / 21 fail. With patch: 28/28.
Browser test test/b7-office/office-page.test.js NOT run: puppeteer-core is not installed in this sandbox. web/office/office.js was changed (2 small edits), so that Chrome test must be run by the architect.
Not run: full suite (1 CPU). Run here: test/b7-office/c7-challenge.test.js, test/b7-office (non-browser), see report for the rest.

Findings fixed (all red first):
- seal: NaN/Infinity hashed as null; dropped/blanked rule packs; versions truncated at 40; duplicate inputs; empty-input seals compared "same"; verifySeal never recomputed sealHash (new checkSealSelf).
- ledger: report.blindSpots=[] hid health.blindSpots; object blind spots dropped; notes, dataQuality, truncated, collapsed duplicates, non-ok reconcile without findings, reliable=false, completenessChecked=false, SKUs missing from preview, guessed encoding, degraded ingest items, health.rejected-only files, refused run, perRule not-run / zero-examined all missing; whitespace-only text dropped or blank.
- month-close: id revived after contradiction; 2026-02-30 rolled over, 2026-13-01 threw; overlap named the wrong settlement; reconcile mismatch + "every day covered" summary; refused/empty parse vanished from the list.
- files-needed: unusable period silently ignored; "xyz" accepted as a store.

Not changed, for the architect: see report (marketplace not carried by settlementsFromParse; completeCoverage ignores the month edges; asOf only mentioned in claim_window text; golden untouched; no thresholds touched).
