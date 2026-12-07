# Measured: browsers, devices and declared caps (workstream C, branch feat/sfa-v2-measure, off d6d0632)

Everything here was run on ONE machine: 1 vCPU (Intel Xeon, cloud VM), 1,993 MB RAM, node v22, synthetic files only. No real Amazon file was used and no accuracy claim is made.

## Browsers and devices: what was and was not tested
| Target | Tested? | What was measured |
|---|---|---|
| Chromium / Google Chrome 157 (headless, Linux x64) | YES | Module Worker starts under the locked CSP; audit runs in the Worker; 100k rows 1.2 to 2.5 s; page lag 2 to 9 ms (58 ms under 7x CPU contention); cancel returns at about 400 ms; zero off-origin requests. 415k rows (60 MB): 17.9 s in Chrome (7 to 8 s in node). |
| Firefox 159 (headless, Linux x64) | YES (new) | Same checks: Worker ran the audit, 100k rows 2.1 s, 415k rows 8.2 s, page lag 1 to 3 ms, cancel 0 to 1 ms after trigger, zero off-origin requests. One CSP console error: the browser's own /favicon.ico request is blocked by `img-src data:`. Harmless to the audit, but it is a console error (R19c). |
| Safari / WebKit (macOS, iOS) | NO | The Playwright WebKit build downloads but cannot start here (missing system libraries: libgtk-4, libevent, gstreamer, libavif; no root). Module Workers are documented as supported in Safari 15+; that is a claim from documentation, not a measurement. |
| Edge, Opera, Samsung Internet | NO | Not installed. Edge is Chromium based, but that is an inference. |
| Any phone or tablet (iOS Safari, Android Chrome) | NO | No device and no emulator. The only phone-class evidence is CPU-contention emulation (4x, 6x) on desktop Chrome in docs/ws/c/SLOW-DEVICE.md. Low memory cannot be emulated here: --max-old-space-size does not constrain the Worker. |
| Real low-RAM laptop | NO | Memory figures come from a bisected V8 heap limit in a worker_thread (tools/bench/min-heap.mjs), not from a device. |

Re-run: `PW_DIR=/tmp/pw PLAYWRIGHT_BROWSERS_PATH=/tmp/pw/browsers node tools/bench/browsers.mjs [chromium|firefox|webkit] [rows]` (playwright-core lives outside the repo; not in `npm test`). A browser that cannot start is printed as tested:false with the reason.

## Declared caps: each one tested at the cap, one past it, and over the byte cap
Test: test/c-runtime/caps.test.js (real process per case, tools/bench/caps-case.mjs). Parse only, no engine.

| Input | Row cap | Byte cap | At the cap: time, heap | One past the row cap | Over the byte cap |
|---|---|---|---|---|---|
| Fee Preview | 100,000 | 30 MB | 0.8 s, 161 MB (9.7 MB text) | TOO_MANY_ROWS | TOO_LARGE |
| Declared dimensions | 50,000 | 5 MB | 0.2 s, 40 MB (1.4 MB text) | TOO_MANY_ROWS | TOO_LARGE |
| Reimbursements | 100,000 | 30 MB | 1.1 s, 243 MB (8 MB text) | TOO_MANY_ROWS | TOO_LARGE |
| Customer Returns | 100,000 | 30 MB | 0.4 s, 92 MB (5.7 MB text) | TOO_MANY_ROWS | TOO_LARGE |
| Inventory Ledger | 500,000 | 60 MB | 4.3 s, 794 MB (39 MB text) | TOO_MANY_ROWS | TOO_LARGE |
| Settlement | 500,000 | 60 MB | not reachable: 500,000 synthetic rows are 70.7 MB, over the byte limit, so the byte limit always fires first | | TOO_LARGE |

## Findings
1. Inventory Ledger at its own declared cap needs about 800 MB of heap to PARSE (1.6 KB per row), before any rule runs. The published sentence says roughly 1,150 MB at the limit (it said 470 MB until 2026-12-07, when the widest shape's measured floor and the enforced estimate replaced it); that figure is for settlement text only. The ledger is not yet wired into the runtime (runAudit/preflight take settlements, Fee Preview, declared, rule pack), so nothing misleads a seller today, but the moment it is wired a 500,000-row ledger will exceed the published memory figure. See R19a.
2. The 60 MB summed limit does not yet count the report kinds. Their per-file caps add up to 60 + 60 + 30 + 30 + 30 = 210 MB across inputs, which would break "up to 60 MB of files in one run". See R19b.
3. Nothing found that is declared but unenforced: every cap above refuses past the limit with its own code and does not half-read.
