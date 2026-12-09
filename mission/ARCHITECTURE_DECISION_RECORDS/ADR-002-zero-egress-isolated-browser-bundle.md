# ADR-002: Zero-Egress Isolated Browser Bundle Architecture

- **Status:** Implemented & Chrome-Verified
- **Date:** `2026-12-09`
- **Modules:** [web/entitlement-entry.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/web/entitlement-entry.js), [tools/build-local.mjs](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/tools/build-local.mjs), [public/local/entitlement.html](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/public/local/entitlement.html), [public/local/entitlement.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/public/local/entitlement.js), [src/app.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/app.js)

## Context
Accounting firms (*Gestorías*) hold sensitive multi-client invoice and collection ledgers protected by professional secrecy and GDPR. Uploading client files to an unvetted multi-tenant SaaS backend creates acute legal, privacy, and onboarding friction that destroys the zero-registration "first-result before commitment" breakthrough experience. Meanwhile, InvoiceGuard's legacy `public/local/engine.js` carries `pdfkit`, `src/invoice.js`, and server-stub couplings (`2.8 MB`) we must not destabilize or cross-contaminate.

## Decision
1. Package Phase 1 cleanly into a separate, standalone `esbuild` browser bundle `public/local/entitlement-engine.js` (`176.1 KB`) importing only `src/entitlement/*`, `src/loop/sha256.js`, `src/loop/ledger.js`, and `rules/entitlement/ES-LEY-3-2004.json`. Never bundle `invoice.js`, `repair.js`, `pipeline.js`, `db.js`, `vies.js`, or `app.js`.
2. Serve `/local/entitlement`, `/local/entitlement.js`, and `/local/entitlement-engine.js` strictly under `LOCAL_CSP` (`default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'; form-action 'none'; frame-src blob:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'`).
3. Inline CSS safely into `entitlement.html` (`style-src 'unsafe-inline'` forbids external `.css` files) and keep zero inline `<script>` tags (`script-src 'self'`).
4. Enforce zero browser persistence (`0` IndexedDB, `0` localStorage, `0` sessionStorage, `0` cookies) and expose an instant `DISABLE_ENTITLEMENT_PAGE=1` operational kill-switch.

## Consequences
- Zero customer ledger data can ever leave the browser tab or touch the server during intake, audit, or ZIP/PDF export (proven in Headless Chrome by `test/entitlement-workbench.test.js`).
- Any persistent history workspace added in a future phase must opt into explicit client-side PBKDF2-AES-GCM encryption matching `src/loop/vault.js`.
