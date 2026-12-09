# InvoiceGuard — Security, Privacy, and Operations Status

**Document ID:** `MIS-15-SECURITY-PRIVACY-OPS`  
**Security Architecture Principle:** Zero-egress browser isolation (`connect-src 'none'`), fail-closed input hygiene, strict cross-office separation, and zero premature certification claims.

---

## 1. Verified Phase 1 Security & Privacy Controls

| Control Area | Exact Implementation | Verification Method & Latest Status |
| :--- | :--- | :--- |
| **Content Security Policy (`LOCAL_CSP`)** | `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'; form-action 'none'; frame-src blob:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'` on `/local/entitlement*` in `src/app.js` | HTTP header assertion + Chrome `fetch('/api/sample/run')` probe blocked (`test/entitlement-workbench.test.js`) |
| **Zero-Egress Dynamic Behavior** | All CSV intake, Stage 1–12 calculation, aggregation, and ZIP/PDF assembly run in-browser (`public/local/entitlement-engine.js`, `176.1 KB`) | Static code scan + Headless Chrome request trace (`0` outbound requests after load, `#netcount === '0'`) |
| **Zero Browser Persistence** | Financial files and entitlements never write to `IndexedDB`, `localStorage`, `sessionStorage`, Cache API, or `document.cookie` | Static scan + Chrome persistence audit (`0` DBs, `0` LS, `0` SS, `0` caches, `0` cookies) |
| **Isolated Browser Bundle Boundary** | Standalone bundle `web/entitlement-entry.js` excludes `invoice.js`, `repair.js`, `pipeline.js`, `db.js`, `vies.js`, `app.js` | Verified by `tools/build-local.mjs` metafile assertion (`test/entitlement-workbench.test.js`) |
| **Explicit Consent Gate** | Calculation blocked with `CALCULATION_BLOCKED` / `REJ_EXPLICIT_CONSENT_REQUIRED` unless `consent_granted: true` | Verified in `GT-067`, `AT-001`, and Headless Chrome E2E |
| **Human Review Export Gate** | `buildClaimDossierPackage` throws `HUMAN_REVIEW_CONFIRMATION_REQUIRED` and UI disables ZIP/PDF button without `#human-review-check` | Verified in `GT-073`, `AT-026`, and Chrome E2E |
| **OWASP CSV Formula Injection Defense** | Intake detects `=`, `+`, `-`, `@`, `\t`, `\r` payloads; `neutralizeCsvCell` escapes prefixes in `schedule.csv` | Verified by `AT-025` & 500-seed `PBT 14/14` |
| **Ambiguous Input Quarantine** | Strict parser rejects `'1.234'`, non-leap `'2026-02-29'`, negative amounts, and conflicting duplicates at Stage 1 | Verified by `GT-052..058`, `AT-018`, `AT-022..023` |
| **Cross-Office Portfolio Isolation** | `aggregateOfficePortfolio` strictly shards per `office_id` with `cross_office_merge_forbidden: true` | Verified by `GT-062`, `AT-020`, `PBT 11/14` |
| **Operational Kill Switch** | Setting `DISABLE_ENTITLEMENT_PAGE=1` immediately disables `/local/entitlement*` routes with zero DB impact | Verified in `test/entitlement-workbench.test.js` |

---

## 2. Honest Security, Privacy & Compliance Posture

- **Zero Customer Data Exposure:** `ZERO_EXTERNAL_CUSTOMERS_TESTED`. No external customer PII has been collected, uploaded, or stored on any server.
- **Compliance Disclaimer (No Overstatement):** InvoiceGuard has **NOT** undergone external SOC 2 Type II, ISO 27001, GDPR DPO audit, or ENS (*Esquema Nacional de Seguridad*) certification. Zero-egress client-side processing minimizes GDPR processor exposure for local browser diagnostics, and full legal/compliance certification remains an unfulfilled milestone prior to any future cloud persistence or paid enterprise rollout.
- **Open Vulnerability / Risk Watchlist:**
  1. Unaudited future SaaS features (cloud accounts, encrypted vaults, ERP OAuth tokens) are intentionally **not built** in Phase 1.
  2. External `pdfkit` / server dependencies on `main` (`app.js` VAT routes) remain separate and untouched; keep Phase 1 isolated from `db.js` and `vies.js`.
  3. GitHub CI runs `lxml` via `pip` on runner (`ubuntu-latest`); local environment required `python3-lxml` (`apt`) + `pip install lxml` for baseline KSeF tests.
