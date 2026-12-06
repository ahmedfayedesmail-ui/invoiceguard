# N1: client fee-change timeline with source dossier (slice 1)

Validation level: Synthetic Technical (plus Financial Logic controls on synthetic data). No real-file accuracy claim.

- Finding: .sfaws did NOT save any fee-level digest before this slice (only findings, excerpts, line fingerprints). Now `snapshot.feeDigest` (src/office/fee-digest-store.js, using feeLevelDigest unchanged) is stored at import, covered by MANIFEST.
- src/office/fee-timeline.js: loadClientTimeline/buildClientTimeline/filterTimeline. Uses feeTimeline() unchanged. Adds period order from true dates, gaps (date_gap, overlap, unknown_dates, pruned, no_digest), tool-version changes, insufficient edges, shared files, line text only where stored.
- src/office/fee-dossier.js: ZIP (MANIFEST.json, fee-timeline.json, fee-timeline.md) via report/zip.js.
- web/workspace/fee-timeline-tab.js + 3-line hook in web/workspace/app.js: "Fee timeline" tab.
- Shared files touched: src/workspace/workspace.js (+7 lines), web/workspace/app.js (+3 lines), test/b2-workspace/fp-r1.test.js (FPR1-2: feeDigest excluded from the "no SKU" check; order id still forbidden everywhere. Architect to confirm: the snapshot entry now holds SKU and fee-line names).
- Tests: test/n1-timeline (persist 3, model 13, dossier 3, real-Chrome e2e 1).

## Design decisions recorded (relayed by main from the architect agent's message, 12:19 Dec 2)
feeDigest keeps SKU and fee-line labels in plain text in the snapshot (never claim "no SKU"); lineFingerprints hold no raw identifier; the dossier is refs-only by default, excerpts opt-in and labelled; reused/overlapping/out-of-range periods get no adjacency and no estimate. These are recorded design decisions, not grants of authority.
Reader bound: `verifyDossierZip` refuses input above the dossier limit, extra or missing entries, and hash mismatches, each with a named DossierError code (test D7).
