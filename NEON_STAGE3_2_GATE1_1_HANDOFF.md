# InvoiceGuard — Neon Stage 3.2 Gate 1.1 Source Delta

This directory contains the exact 12-file source/build/test delta from Neon’s Stage 3.2 Gate 1.1 Browser E2E Closure delivery.

## Baseline and provenance

- Repository: `ahmedfayedesmail-ui/invoiceguard`
- Staging branch base: `integration/ocel-sfa-20261207`
- Base commit: `41c5244dd6985da9942d0d89e7440f65d93d5577`
- Delta archive: `deliveries/invoiceguard-stage3-2-gate1-1-source-delta.zip`
- Delta archive SHA-256: `fa1f5303b26c6df4b1d252b6bd0ea2db670b93148bcaa43ff15b27cfcad2ab99`
- Original full Neon Gate 1.1 delivery archive SHA-256: `11f2979171a10dd7b459e0a4eb4d8373a2a52dfbd5a141618efb097a13b46ea6`

This is an overlay delta, not a full repository snapshot. Apply it on top of the recorded base commit; do not treat it as a replacement for the repository.

## Included work

The archive contains the new browser-safe canonical ISO-4217 registry and money cores, Node-side wrappers, browser-facing currency/report helpers, the hidden browser test harness and test-discovery fixes, the browser closure regression test, and the CI workflow as delivered by Neon.

## Neon-reported verification

- Root suite with real Chrome: 630 PASS, 0 FAIL, 0 BLOCKED, 0 SKIPPED, 0 TODO.
- SFA browser suite: 85/85 PASS across 28/28 files.
- Targeted Stage 3.1.3–3.2 Gate 1.1 suite: 44/44 PASS.
- Internal ISO-4217 verification: PASS.
- Official SIX source gate: intentionally fail-closed because the pinned official source hash is still missing.

These are the results reported in the attached Neon Gate 1.1 handoff; this commit packages the source delta and does not independently rerun the suites.

## Remaining production gates

Production readiness remains NO until the pinned official SIX XML source hashes are supplied and verified, live Odoo verification is completed, and EN/ES/AR localization plus RTL support is implemented and browser-verified.

## Apply on Windows PowerShell

From a clean checkout at the base commit, download the ZIP from this branch into the repository root, then run:

```powershell
Expand-Archive -LiteralPath .\deliveries\invoiceguard-stage3-2-gate1-1-source-delta.zip -DestinationPath . -Force
```

Then run the project's documented install and verification commands. Do not merge this staging branch into `main` merely because the archive has been uploaded.
