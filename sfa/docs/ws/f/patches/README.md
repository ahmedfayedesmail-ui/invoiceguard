# Patches from workstream F (apply by the owner; F does not edit these files)

Made against origin/feat/sfa-v2 @a72a162 with feat/sfa-v2-security merged. Apply from the repo root: `git apply docs/ws/f/patches/<file>` (paths start with `sfa/`).

| File | Owner | What it fixes | Test that proves it |
| --- | --- | --- | --- |
| S-11-titleText-for-D.patch | D (src/report) | A crafted SKU got into case text, paste text and report.md through the finding title (the engine puts the SKU word for word in the title, so skuText() was bypassed). Adds `titleText(finding, rank)` to text.js: it swaps the SKU for what skuText() prints, then dataText(). Also widens the link pattern from http(s)/www to any scheme (javascript:, data:, file:, mailto: and so on). | test/f-safety/claim-text-injection.test.js C1, C2 (todo until applied; flip to normal tests on apply) |
| S-5-runaudit-input-guard-for-A.patch | A (src/engine/index.js) | `runAudit(null)` threw a raw TypeError; a `declared` input that is not a list threw "not iterable". Both now return the plain result (NO_INPUT, or the check is skipped with a dataQuality line). | hostile-files S3.14 (todo until applied) |

Checked with the patches applied: test/d-report 95 pass (1 failure that is there without the patches too: "shipped checklists are identical to the research artifact"), test/a-engine, contracts, e-web, regression and hardening 62 pass, F claim-text and S3.14 pass.

Not a patch, a recommendation for A: docs/ws/f/RECOMMEND-aggregate-cap.md (S3.16).
