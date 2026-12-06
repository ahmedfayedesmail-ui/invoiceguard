# Licence findings recorded so nobody researches them twice

Per-file, not per-repository. An unchecked file is an uncleared file.

| project | repository licence | file-level finding | verdict |
| --- | --- | --- | --- |
| pm4js-core | BSD-3-Clause | `heapq.js` inside it is CC BY-SA 2.5, which is ShareAlike and therefore copyleft | rejected for copying; replacing heapq is a licence requirement, not a preference |
| pm4js `interface/` | not established | bundles viz.js and plotly, and the Graphviz licence inside viz.js has not been checked by anyone | excluded entirely rather than picked through |
| Rust4PM | MIT OR Apache-2.0 | 115 packages permissive by manifest, which is not the same as audited; per-file reads and optional features still owed | not cleared; no file enters a tree until read |

Standing policy, unchanged: MIT, BSD, Apache-2.0 and ISC may enter with attribution and the licence text stored beside the
component. GPL, AGPL, MPL and every other copyleft is studied, recorded rejected, and never integrated. Code with no licence
does not exist.

## Vendored into the shipped page (web/app), 2026-12-06

| Component | Where | Licence | Notes |
|---|---|---|---|
| @tanstack/table-core 8.21.3 | `web/app/vendor/tanstack-table-core/index.mjs` | MIT | Copied unmodified from the npm package build/lib/index.mjs; licence text beside it (`LICENSE`), provenance and sha256 in `SOURCE.txt`. Single file, no imports. Replaces the inline import map the page's own policy blocked. |
| Inter (Latin subset, weights 400/500/600) | `web/app/styles/fonts/Inter-*-latin.woff2` | SIL Open Font License 1.1 | Extracted unmodified from the base64 data URIs that were inside `fonts.css`; licence text `Inter-OFL.txt` beside them (fetched from the rsms/inter repository). OFL is outside the MIT/BSD/Apache/ISC/0BSD list: it allows bundling and commercial use with the licence text, and is not copyleft on the product, but it is not on the owner's list, so it is recorded here as an exception to be confirmed. |
| JetBrains Mono (Latin subset, weights 400/500) | `web/app/styles/fonts/JetBrainsMono-*-latin.woff2` | SIL Open Font License 1.1 | Same as above; `JetBrainsMono-OFL.txt` (fetched from the JetBrains/JetBrainsMono repository). |

Not verified: that the extracted subsets are byte-identical to the upstream release files (they came from the page's embedded copies; the upstream release was not downloaded).

Engine-side rejections (duckdb-wasm, osv-scanner, sentry-javascript, hyperformula, perspective and the rest) are recorded in the data-platform dossier, which is the source for them.
