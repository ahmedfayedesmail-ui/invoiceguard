# ADR-004: Pure-JS ZIP/PDF Claim Dossier Assembly & Mandatory Human Review Gate

- **Status:** Implemented & E2E Verified
- **Date:** `2026-12-09`
- **Module:** [src/entitlement/dossier.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/dossier.js)

## Context
Phase 1 outputs must serve as an auditable Claim Dossier (`manifest.json` + sanitized `schedule.csv` + human-readable PDF) generated cleanly in-browser inside `public/local/entitlement-engine.js` with **zero server transmission** and **mandatory human professional confirmation** before creation (`AT-026`). Relying on Node's `zlib` breaks browser bundling or requires `pdfkit` (`~2.8 MB` bundle bloat).

## Decision
1. Implement zero-dependency pure-JS uncompressed (`STORE` method 0) CRC-32 PKZIP container (`makePureZip`) and deterministic PDF 1.4 writer (`buildClaimDossierPdfBytes`) directly in `src/entitlement/dossier.js`, keeping the entire Phase 1 browser bundle at `177.7 KB`.
2. Enforce `options.humanReviewConfirmed === true` inside `buildClaimDossierPackage`, throwing `HUMAN_REVIEW_CONFIRMATION_REQUIRED` otherwise.
3. Neutralize every CSV cell via `neutralizeCsvCell` (`=`, `+`, `-`, `@`, `\t`, `\r` prefix escaping while keeping signed numbers like `-12.34` uncorrupted), compute `manifest_sha256`, and embed legal disclaimers affirming findings are preliminary audit schedules requiring professional human judgment.

## Consequences
- Browser generates `manifest.json`, `schedule.csv`, and `claim_dossier.pdf` bundled inside `claim-dossier-<office>.zip` locally in `~114 ms` for 240 invoices without pulling in heavyweight PDF/compression libraries.
- Impossible to emit an automated external demand or claim without explicit UI consent and human-review confirmation clicks.
