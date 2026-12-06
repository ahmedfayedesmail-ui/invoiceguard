# W1b: per-period line fingerprints in .sfaws (round 6)

Base: local/sfa-round4 @ 5dd28dd7 + W1 patch (cc16116, e890f5d, 81c0ee3, 2b66439). All data SYNTHETIC.
Task: close the W1 gap — the .sfaws Mode A workspace kept no parsed rows, so crossPeriodReposts could not run
for imported workspaces after the fact. Build a privacy-preserving per-period line fingerprint stored at import,
covered by MANIFEST.json, and make repostScan use it. Real end-to-end test: import period files -> save .sfaws ->
reload -> portfolio queue shows the possible duplicates across periods (estimate-only, no money in any total).
Presentation: observation, not a finding; no dismissal flow. No thresholds, no golden changes.

Format decision (reported to main BEFORE changing the format; architect answered: proceed, with changes 1-5 below):
- NO workspace format version bump. WS_FORMAT stays 'sfa-workspace.v1'. Fingerprints are an OPTIONAL new field
  `lineFingerprints` inside the existing per-period snapshot entry (clients/<cid>/periods/<pid>.json), which
  MANIFEST.json already hash-covers. Old builds ignore the unknown field, so a new .sfaws still opens in them.
- Old .sfaws without fingerprints: the period is listed honestly as not checkable ("saved before line
  fingerprints existed; import the period again"), never silently skipped. No migration, no invented data.
- Retention: fingerprints live and die with the snapshot entry; a pruned period keeps summary + decisions only.
  Retention semantics unchanged (architect confirmed: do not extend retention).

Architect's required changes (all accepted):
1. Full 64-hex SHA-256 per line, and an explicit fingerprint schema tag (v + algo naming the canonicalization).
   The reader accepts only its own schema; anything else is notCheckable "format this version cannot read".
2. Preimage is a canonical JSON array [schema, salt, ...identity fields], never delimiter-joined text. Amount
   canonicalized by Number round-trip; qty canonicalized; empty/missing normalized. A group forms only when the
   hash AND the independently stored minor-units string AND the currency all match (collision cannot merge money).
   Posting day is NOT part of the identity and never required equal.
3. Legacy notCheckable + prune behaviour as proposed.
4. Wording: PSEUDONYMOUS line fingerprints, not anonymous. Amounts, days, markets stay readable in the file; the
   salt is stored in the same file; a holder can test a fully guessed line. No claim that hashing prevents all
   recovery.
5. Salt from crypto.getRandomValues by default; injectable only for deterministic tests.

## What the fingerprint reveals (stated in code and UI too)
Per line, readable in the file: amount in minor units, currency, marketplace, posting day, and the file+line
position. Not stored: order id, SKU, description, any text. A holder of the .sfaws can TEST whether a fully
guessed line (all 11 identity fields) is present; they cannot enumerate lines from hashes (the preimage includes
a 128-bit per-client salt and a ~17-digit order id). Two clients never match: the salt is per client.

## Running log (one entry per slice, commit id added after commit)

### Slice A: fingerprint module + storage at import
(red-first; pending)

## Slice B — repost hardening + R1 defect fixes (D2-D7 + ambiguous ruling)
- repost.js: D3 same-file collapse via period fileSha256 (row whose file hash first seen under an earlier period counts with that period, sameFileRows); D4 zero-money lines excluded, counted as zeroMoneyRows; D6 null/malformed rows counted as unusable, never thrown; ambiguous bucket per architect ruling (blank shipment id AND blank item code -> ambiguousGroups, reason AMBIGUOUS_REPOST_REASON, no amountMinor/possibleExcessMinor fields at all).
- repost-scan.js: rewritten. Fingerprint path scanFingerprintPeriods with schema-tag check, per-client saltCheck consistency, hash-collision split counted, file-hash collapse; legacy fallback unchanged in shape; both paths now return { items, ambiguous, totalsByCurrency, nonOrderRows, unusableRows, zeroMoneyRows, sameFileRows, hashCollisions, notCheckable, skippedClients, note }. Defensive per-client try/catch -> skippedClients (D6 at scan level). Ambiguous items carry no figure.
- portfolio-queue.js: D7 fix (currency null no longer drops every repost), repostAmbiguous carried, completeness.repostAmbiguous.
- portfolio-view.js: repostEmpty (says what was not checked), repostNotCheckedText, repostAmbiguousText. portfolio-screen.js renders all three (D2 UI).
- R1 tests: D2/D3/D4/D5/D6/D7 todo flags removed (fixed). R1-5c rewritten per ruling (0 primary, ambiguous>0, reason named, no totals); R1-5d added (split-order control: planted stable-identity re-posts still all found; recall preserved). r1-gen: plant never picks the ambiguous-blanked order (its stable identity is destroyed by construction). R1-4b: line-fingerprint.js allow-listed as schema carrier, exempt from guarded-path regex.
- f2 oracle tests updated to the ruled behavior (zero lines never group, oracle counts zeroMoney; shuffle test covers both stable identity and the ambiguous case; zero-amount test asserts no group + count). Was green at baseline, broke under the new rules, now asserts the ruled behavior.
- U+001F authoring hazard: literal separator stripped on write; fixed joins to '\\u001f' escapes, verified by grep.
- Green: b8-portfolio 56/56 + 1 todo (R1-1c, D1, needs slice B2 adapter), b2 43, c2 37, a-engine 267, b7-office 61, f2-verify 12. Chrome UI tests green (R1-6a/6b/6c).

## Slice B2 — portfolio adapter (DEFECT D1 fixed)
- src/workspace/portfolio-adapter.js: portfolioWorldFromWorkspace(re) builds the queue world from a re-opened .sfaws. Periods carry stored lineFingerprints (verified against the client's key via saltCheckOf -> salt_mismatch on mismatch) or fingerprintStatus missing_legacy|error|salt_mismatch|pruned, each surfaced by the scan as notCheckable with a plain reason. Pure read path. States "pseudonymous, not anonymous" in the header (architect point 4).
- line-fingerprint.js: saltCheckOf extracted (same value as before: sha256(salt) first 8 hex).
- repost-scan.js: pruned branch -> notCheckable (fingerprints die with the pruned snapshot, per approved design).
- R1-1c un-todoed (D1 FIXED): importedWorld() now builds the world through the real adapter; import -> save -> reload -> queue shows the planted re-post. R1-1a updated: pins "no parsed rows stored" AND "compared via fingerprints". R1-1d moved to the legacy path (fingerprints stripped) so the not-compared wording is still exercised.
- Green: b8-portfolio 57/57 with Chrome (0 todo, 0 skip), b2 43, c2 37, f2 12.

## Slice C — workspace page Queue lane + real Chrome e2e
- web/workspace/app.js: third queue lane "Possible duplicates across periods". queueView is async now; duplicatesView builds the world via portfolioWorldFromWorkspace(ws) and renders scan.items (estimate-only, per-currency separate, no money totals, "pseudonymous, not anonymous" stated in the UI), the not-checked reasons (per client/period), and the ambiguous count with no figure. Null currency lists everything (D7).
- R1-1b updated: the scan's real callers are the demo page and the workspace page via the adapter; workspace core stays repost-free; app.js never rebuilds rows (asserted textually). R1-4b: web/workspace/app.js allow-listed as the sanctioned UI reader; src/workspace/ export code stays guarded.
- R1-2d/R1-2e added: fingerprint-path same-file collapse (real generated files, real sha256 wiring) and replaced-period staleness (synthetic rows). Caught a test-only bug: fingerprintsFromSources needs per-file sha256 (product passes it from import inputs; the test helper did not).
- test/b8-portfolio/repost-ws.ui.test.js (Chrome, real page): add client -> import two periods (second needs "Store it anyway", exercised) -> save (.sfaws bytes captured from the blob) -> reload -> open -> Queue -> duplicates lane lists "the same settlement line appears in 2 periods", estimate-only, pseudonymous wording, no verdict words, no console errors, no off-origin requests. Second test: a byte-flipped .sfaws is either refused at open or caught by Verify ("do not match"), never silently trusted.
- Green: b8-portfolio 61/61 with Chrome, 0 todo 0 skip; b2 43, c2 37, f2 12. a-engine 267 / b7-office 61 unchanged since slice B2 (slice C touched no src/office files).
