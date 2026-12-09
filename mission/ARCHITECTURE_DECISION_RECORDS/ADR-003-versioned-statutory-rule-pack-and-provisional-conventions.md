# ADR-003: Versioned Statutory Rule Pack & Provisional Blocking Conventions

- **Status:** Implemented (`ES-LEY-3-2004-v1.1.0`); Sign-Off `BLOCKED_PENDING_LEGAL_DECISION`
- **Date:** `2026-12-09`
- **Modules:** [rules/entitlement/ES-LEY-3-2004.json](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/rules/entitlement/ES-LEY-3-2004.json), [src/entitlement/rule-pack.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/rule-pack.js), [src/entitlement/engine.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/engine.js)

## Context
Spanish statutory rates change semi-annually via Treasury *BOE* resolutions (`BOE-A-2025-27201` 10.15% in 2026 H1, `BOE-A-2026-14327` 10.40% in 2026 H2), Supreme Court jurisprudence actively shapes limitation periods (`STS 756/2026`, `STS 1514/2025`) and indemnity units (`STS 5012/2025` / `C-585/20`), and Phase 0 blocking legal conventions (`DEC-01`..`DEC-11`) require formal legal counsel sign-off before external claim validity can be certified.

## Decision
1. Externalize all legal parameters, exclusion enums, and date-bounded official *BOE* rate tables into `rules/entitlement/ES-LEY-3-2004.json` (`rule_pack_version: "ES-LEY-3-2004-v1.1.0"`), explicitly placed under `rules/entitlement/` so legacy `src/rules.js` (`rules/*.json` VAT loader) remains untouched.
2. Fail closed with `ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD` (`CALCULATION_BLOCKED`) whenever accrued periods extend beyond verified *BOE* intervals (e.g., 2027+), rather than extrapolating `10.40%`.
3. Implement fail-closed legal guards: Art. 9.1 (`<=30%` statutory presumptively abusive -> `REVIEW_REQUIRED`; `<100%` requires `CLEARED_BY_COUNSEL`), missing delivery receipt dates -> `INSUFFICIENT_DATA`, `>=1095d` age -> non-blocking `limitation_notice` citing both 3y *Art. 1967.4ª CC* and 5y *Art. 1964.2 CC*, and compute sensitivity deltas (`delta_365_fixed_cents`, `delta_art_1173_cents`) whenever leap-year or partial-payment conventions affect cents.
4. Use O(N+M) `Map` indexing (`buildRefIndex`/`lookupByInvoice`) in Stage 5 so 12,000-invoice multi-office runs finish in ~2.56s (`4,693 inv/sec`) instead of O(N×M) quadratic scanning (`52.9s`).

## Consequences
- No code change is needed to add `2027 H1` official *BOE* rate rows once published in December 2026 — simply add an audited rate entry and bump rule pack version.
- Every dossier and UI run carries explicit `BLOCKED_PENDING_LEGAL_DECISION` disclosure until Counsel signs off `DEC-01`..`DEC-11`.
