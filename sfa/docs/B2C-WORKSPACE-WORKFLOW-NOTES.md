# B2c notes: workspace persistence, compare view, keyboard flow

Branch `local/sfa-r6-b2c` from `local/sfa-round4` @ 2e9ede7. SYNTHETIC data only. Validation level: Synthetic Technical. No Financial Logic, Commercial Readiness or Real-world claim. Measured on the commits in the patch series; no benchmark number is quoted.

## Built
1. `workspace.js`: `setOfficeEntries` / `officeEntries`. Office parts (`log.jsonl`, `clients/<id>/decisions.jsonl`, `signoffs.jsonl`) are listed in MANIFEST.json, hashed, copied as stored when unchanged, refused as `OFFICE_ORPHAN` when a client was removed but its decisions remain. Open still refuses an unlisted or missing entry (existing checks).
2. `src/office/persist.js`: `saveOffice(ws, store)`, `loadOffice(ws)`. Load = manifest hash per part (damage) + store `fromEntries` (hash chain, three files agree with each other) + every client exists in the index.
3. `web/office/compare-view.js`, `compare-screen.js`: overview of all clients and a per-client two-period compare. Absent from the later period = status `unknown`, text "Not in the later period. This does not show why". No "removed/resolved/fixed/gone" word. Money per currency, never mixed; reference-only note when a period is on hold; a note when the difference contains not-found items.
4. `web/office/focus.js`: focus kept on the same control after a screen re-renders (Sign-off, Log, Compare); WAI-ARIA tab keys (Left/Right wrap, Home/End, roving tabindex).
5. `office-page.js`: demo clients live in a real in-memory workspace; "Save workspace file" (download of the .sfaws), "Open a workspace file" (refuses damaged files and says nothing was loaded). Footer: "Saved: <time>" after the file is handed to the browser, "NOT SAVED" after any later change (names the last saved file).

## Limits (stated, not hidden)
- "Saved" means the file was built and handed to the browser's download. The page cannot see where it went.
- The hash chain detects edits, deletions, reordering. A consistent rewrite of the whole chain, or of all office parts plus the manifest, is not detectable (no signing key). Same wording as the Log screen.
- The whole office store is read on open (the chain and cross-file agreement need all of it); only the file bytes of clients stay lazy.
- Compare has no date logic: the user picks earlier and later. The page does not order periods from labels.
- Demo periods for compare are generated (`demoLaterPeriod`); the demo page does not read period snapshots out of the workspace file. Real periods from workspace snapshots into Compare are not wired.
- A file whose clients differ from the demo's clients is refused by the demo page.

## Not done
- Queue screen (B3b) still re-renders without keeping focus; not changed.
- No screen-reader test; keyboard tested in headless Chrome only.
- No gate floor edit (architect owns it). Golden untouched. Thresholds untouched.
