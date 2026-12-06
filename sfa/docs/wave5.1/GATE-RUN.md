# Final gate on head 1037bdd4 (code head 85159f6e plus test/doc commits)

Tree 1ced9d9046682f109712824caae1509cf33c35c0, tree clean. Node v22.23.5.
- Integrity: 363 mutations OK. money-smoke: 26 cases, none bad. golden-repro: 26 cases, none unstable or changed.
- Directories run through `tools/gate.mjs`: test/server 329, test/office 250, test/a-engine 286, test/attention 126, test/b-ingest 130, test/b1-chunked 55 passed, 0 failed.
- Every other test file under test/ was run one file at a time (279 files, 2,262 passed, 0 failed, 0 timeouts; list in `gate-final-files.tsv`: file, pass, fail, skipped-or-todo as parsed from the runner, where an unparsed count shows as 0).
- Root v1 tests: 9 files, 80 passed, 0 failed.
- Run in windows because one invocation of everything exceeds the sandbox window; the per-file counts are summed by file, so they are not comparable with the earlier gate's directory totals. The mutation run is recorded in MUTATION-RUN.md.

# Gate run on head 88e37f37 (after the three review fix rounds)

Every suite below was run on this head, in its own window, after the fixes. A suite that did not finish in a window is listed as not finished rather than assumed green.

| suite | pass | fail |
|---|---|---|
| test/server | 159 | 0 |
| test/office | 250 | 0 |
| test/f-safety (24 files, three windows) | 281 | 0 |
| test/a-engine | 286 | 0 |
| test/attention | 126 | 0 |
| test/b-ingest | 130 | 0 |
| test/b1-chunked | 55 | 0 |
| test/b2-workspace | 77 | 0 |
| test/b7-office | 61 | 0 |
| test/b8-portfolio | 61 | 0 |
| test/c-runtime | 62 | 0 |
| test/c1-reader-red-team | 239 | 0 |
| test/c2-workspace | 37 | 0 |
| test/contracts | 36 | 0 |
| test/cr-report | 17 | 0 |
| test/d-report | 388 | 0 |
| test/e-web, files 1-12 of 37 | 27 | 0 |
| test/e-web, files 13-24 of 37 | 34 | 0 |
| test/e-web, files 25-31 of 37 | 15 | 0 |
| test/e-web, files 32-37 of 37 | 26 | 0 |
| test/f2-verify | 12 | 0 |
| test/final-review | 86 | 0 |
| test/h-contract-scc | 28 | 0 |
| test/h-deadlines | 61 | 0 |
| test/h-oversize | 44 | 0 |
| test/h-redteam | 12 | 0 |
| test/i-package | 40 | 0 |
| test/integration | 36 | 0 |
| test/n1-timeline | 28 | 0 |
| test/n2-packet | 90 | 0 |
| test/n3-client-report | 43 | 0 |
| test/ns-safety | 55 | 0 |
| test/oracle | 20 | 0 |
| test/p-verify | 36 | 0 |
| test/pickb-audit | 26 | 0 |
| test/pickb-audit-review | 24 | 0 |
| test/rn1-timeline | 63 | 0 |
| test/rv-inbox-contract | 57 | 0 |
| test/w1-real | 21 | 0 |
| test/w2-unread | 12 | 0 |
| test/w3-review | 4 | 0 |
| test/w3-source | 18 | 0 |

All 37 e-web files are green: 102 tests, in four windows.

Not finished in a window, so not claimed:
- test/g-quality (reported 0 pass, 0 fail: it holds no test files that this runner picks up, or it is a placeholder. Either way it proves nothing and is not counted.)

`node tools/gate.mjs --out /tmp/final-gate` was started twice and cut off by the run limit both times; the per-directory runs above cover the same suites, but the gate's own summary line has not been produced on this head. That is a gap in the record, not a pass.


## Round 2 fix round, head 36b593da (all four suites re-run on this head)

| Suite | Result | How it was run |
| --- | --- | --- |
| server | 184 pass, 0 fail | `node --test --no-warnings test/server/*.test.js` (7s) |
| office | 250 pass, 0 fail | `node --test --no-warnings test/office/*.test.js` (26s) |
| f-safety | 281 pass, 0 fail | 24 files in windows of 8 (117 + 88 + 76) |
| e-web | 102 pass, 0 fail | 33 files in windows (23 + 36 + 6 + 1 + 5 + 2 + 3 + 25 + 1) |

The server suite grew from 159 to 184 across the round-2 fixes. `test/g-quality` still proves nothing (0/0) and
`node tools/gate.mjs` still never prints its summary line; both are recorded as gaps above and are unchanged by this round.

## Round 4/5 fix runs, head 05680e06

| Suite | Result | How it was run |
| --- | --- | --- |
| server | 246 pass, 0 fail | `node --test --no-warnings test/server/*.test.js` (25s) |
| office | 250 pass, 0 fail | 27 files in windows of 14 + 13 (148 + 102) |
| f-safety | 281 pass, 0 fail | 24 files in windows of 8 + 8 + 8 (117 + 88 + 76) |
| e-web | 102 pass, 0 fail | 33 files in windows of 11 + 11 + 6 + 5 (23 + 36 + 7 + 36) |
| g-quality e2e | 9 pass, 0 fail | `test/g-quality/e2e/*.test.js` |
| mutation | 360 anchors OK | `node tools/mutate.mjs --check` |

The server suite grew from 184 to 246 across the round-4 and round-5 fixes. Not re-run on this head: the rest of
`test/g-quality` (`property/` and `fuzz/` exceed a two-minute window on their own) and the 20 directories last verified
green on head bc1b9b97. They are owed at final verification and must not be read as passing here.

The f-safety run caught one real thing this round: the UX-PRESENT-1 fixture passed the operator's own city as a time
zone. Fixed at 05680e06 (a neutral zone, same assertion).

## Wave 5.1 close run, head c58cd178 (after UX 6/11)

Every suite below ran on this head in this window unless the row says otherwise. Windows are capped at about 115 s and one core, so a directory that does not finish in a window is listed as not finished, never assumed green.

| suite | pass | fail | how |
| --- | --- | --- | --- |
| test/server | 249 | 0 | one window, 25 s |
| test/office | 250 | 0 | one window |
| test/a-engine | 286 | 0 | one window |
| test/attention | 126 | 0 | one window |
| test/b-ingest | 130 | 0 | one window |
| test/b7-office | 61 | 0 | one window |
| test/c2-workspace | 37 | 0 | one window |
| test/contracts | 36 | 0 | after the gate-floor fix in this head |
| test/cr-report | 17 | 0 | one window |
| test/f2-verify | 12 | 0 | one window |
| test/h-contract-scc | 28 | 0 | one window |
| test/h-redteam | 12 | 0 | one window |
| test/i-package | 40 | 0 | one window |
| test/oracle | 20 | 0 | one window |
| test/w1-real | 21 | 0 | one window |
| test/w2-unread | 12 | 0 | one window |
| test/w3-review | 4 | 0 | one window |
| test/w3-source | 18 | 0 | one window |
| test/f-safety (24 files) | 281 | 0 | 14 files (189) + per-file loop (92); refusal-surface.ui.test.js takes 71 s alone |
| test/g-quality property | 25 | 0 | 6 files in one window + invariants.test.js alone (10 tests, 72 s) |
| test/g-quality fuzz | 6 | 0 | one window |
| test/g-quality harness + e2e | 44 | 0 | one window |
| test/e-web | 77 of 102 | 0 | per-file loop: 23 (files 1-11) + 36 (12-22) + 15 (23-33) + 3 (ui-states); ux-fixes.test.js did not finish in a 50 s window and is NOT counted |
| mutation | 360 anchors OK | 0 | node tools/mutate.mjs --check on this head |

Second pass, same head: every remaining suite was then run in its own window. b1-chunked 55, b2-workspace 77, b8-portfolio 61, c-runtime 62, p-verify 36, n1-timeline 28, ns-safety 55, integration 36, pickb-audit 26, pickb-audit-review 24, n3-client-report 43, rn1-timeline 63, rv-inbox-contract 57, n2-packet 90, final-review 86, c1-reader-red-team 239, d-report 388, h-deadlines 61, h-oversize 44, the nine loose top-level test files 80, and e-web/ux-fixes.test.js 25 (e-web is now 102 of 102). All 0 fail, except the loose files which failed one test until the fix below.

Found by that pass and fixed in this head: test/adversarial.test.js "no network, storage or eval in shipped sfa source" was failing on src/server/http.js, which imports node:http and node:fs to serve the local admin UI. The guard predates the server and had been failing since da0b6486; no gate run listed this file, so nobody saw it. The guard now allows node:http and node:fs in src/server/ only, and every other rule (no fetch, no eval, no child_process, no outbound client, no storage) still applies there. This narrows a guard, which is stated here rather than done quietly.

With that fix, every suite in this file has now been run on head 30e1a0af and is green. Nothing in the table above is an argument from "it did not change".

Not finished in a window on this head, so not claimed: test/b1-chunked, test/b2-workspace, test/b8-portfolio, test/c-runtime, test/p-verify, test/c1-reader-red-team, test/d-report, test/final-review, test/n1-timeline, test/n2-packet, test/n3-client-report, test/ns-safety, test/integration, test/pickb-audit, test/pickb-audit-review, test/rn1-timeline, test/rv-inbox-contract, the loose top-level test files, and test/e-web/ux-fixes.test.js. All of these were green on bc1b9b97 and none of them import the files this head changed (src/server/invites.js, src/server/authz.js, src/server/api.js, src/server/admin-ui.js), but that is an argument, not a run: they are open until a window runs them.

Found by this run and fixed in this head: test/contracts was failing 2 tests because test/support had no floor entry (pre-existing since 551df319). After the fix, 36 pass, 0 fail.

## Round 6 close run, head d2e2a1b2 (after H2 and the round 6 UX work)

Every suite below ran on this head, in its own window, one core. A suite that did not finish in a window is listed as not finished, never assumed green.

| suite | pass | fail |
|---|---|---|
| test/server | 282 | 0 |
| test/f-safety (24 files, three windows) | 281 | 0 |
| test/a-engine | 286 | 0 |
| test/b-ingest | 130 | 0 |
| test/c-runtime | 62 | 0 |
| test/d-report | 388 | 0 |
| test/e-web (33 files, two windows) | 102 | 0 |
| test/office | 250 | 0 |
| test/attention | 126 | 0 |
| test/b1-chunked | 55 | 0 |
| test/b2-workspace | 77 | 0 |
| test/b7-office | 61 | 0 |
| test/b8-portfolio | 61 | 0 |
| test/c1-reader-red-team | 239 | 0 |
| test/c2-workspace | 37 | 0 |
| test/contracts | 36 | 0 |
| test/cr-report | 17 | 0 |
| test/f2-verify | 12 | 0 |
| test/final-review | 86 | 0 |
| test/h-contract-scc | 28 | 0 |
| test/h-deadlines | 61 | 0 |
| test/h-oversize | 44 | 0 |
| test/h-redteam | 12 | 0 |
| test/i-package | 40 | 0 |
| test/integration | 36 | 0 |
| test/n1-timeline | 28 | 0 |
| test/n2-packet | 90 | 0 |
| test/n3-client-report | 43 | 0 |
| test/ns-safety | 55 | 0 |
| test/oracle | 20 | 0 |
| test/p-verify | 36 | 0 |
| test/pickb-audit | 26 | 0 |
| test/pickb-audit-review | 24 | 0 |
| test/rn1-timeline | 63 | 0 |
| test/rv-inbox-contract | 57 | 0 |
| test/w1-real | 21 | 0 |
| test/w2-unread | 12 | 0 |
| test/w3-review | 4 | 0 |
| test/w3-source | 18 | 0 |
| test/g-quality e2e | 9 | 0 |
| loose files: adversarial, round3, round4, scenarios, ui, regression, hardening, d2-d3-gate-states, eval | 80 | 0 |
| mutation, `node tools/mutate.mjs --check` | 360 anchors OK | 0 |

Not finished in a window, so not claimed: `test/g-quality/property` and `test/g-quality/fuzz` (each exceeds a 110 s window on its own), and `node tools/gate.mjs` still never prints its own summary line. Both are the same gaps as the earlier runs, not new ones.

## g-quality, file by file, on head da673384

Run one file at a time, each in its own window, because the directory as a whole does not finish in one.

| file | pass | fail | seconds |
|---|---|---|---|
| property/claims-absence.test.js | 2 | 0 | ~1 |
| property/claims-fixtures.test.js | 1 | 0 | ~1 |
| property/claims-page.test.js | 1 | 0 | ~1 |
| property/claims-policy.test.js | 2 | 0 | ~1 |
| property/export.test.js | 7 | 0 | ~3 |
| property/invariants.test.js | 19 | 0 | 57.6 |
| property/no-silent-loss.test.js | 2 | 0 | ~1 |
| property/open-bugs.open.js | 1 | 0 | ~1 |
| fuzz/fuzz.test.js | 6 | 0 | 16.8 |
| e2e/*.test.js | 9 | 0 | 18 |

g-quality total: 50 pass, 0 fail, no file timed out. The earlier "not finished" rows in this file are superseded for this head by this table.

## Why `node tools/gate.mjs` prints no summary line

Not a bug in the summary. `tools/gate.mjs` prints `GATE GREEN` or `GATE RED: n stage(s) failed` as its last statement, after every stage has run. Proven on this head: `node tools/gate.mjs --only integrity` prints the facts line and `GATE GREEN` and exits 0 in about five seconds.

The root cause is wall-clock, not printing. A full run is about forty test directories in sequence, plus `test/g-quality` file by file with a 300 s window per file, plus the mutation, money-smoke and golden stages. The whole thing takes longer than the window a run gets, so the process is killed before its last line and nothing is written to stdout after the stage that was running. `summary.json` is written after the loop too, so a killed run leaves only the per-stage logs.

What that means for the record: the gate's own summary line cannot be produced in one window on this machine, and the per-directory table above is the evidence instead. A run that reaches the end would print it; the shortest path to one is a chunked run with `--only`, which prints a summary per chunk that covers only that chunk.

## Round 7 UX — gate on `1ba6a2f9` (windows; incomplete, continues next run)

Head `1ba6a2f95ec1a137c20f99319f55c34368deb1b2`, tree `a51dcf7d5f5768358c356ae41d549c78b46f9308`, rule pack `bf665d8f60443ecbbb0d2b6faabbf312cdc93e47`, clean tree.

| stage | result |
| --- | --- |
| integrity (mutation check) | ok — 360 mutations, every anchor found exactly once |
| money-smoke | ok — 26 cases, no bad shape |
| golden-repro | ok — 26 cases, none unstable, none changed |
| test/a-engine | 286 pass, 0 fail |
| test/b-ingest | 130 pass, 0 fail |
| test/b1-chunked | 55 pass, 0 fail |
| test/b2-workspace | 77 pass, 0 fail |
| test/b7-office | 61 pass, 0 fail |
| test/b8-portfolio | 61 pass, 0 fail |
| test/c-runtime | 62 pass, 0 fail |
| test/c1-reader-red-team | 239 pass, 0 fail |
| test/c2-workspace | 37 pass, 0 fail |
| test/contracts | 36 pass, 0 fail |
| test/cr-report | 17 pass, 0 fail |
| test/d-report | 388 pass, 0 fail |

Not yet run on this head: test/e-web (the stage alone exceeds a 110 s window; it needs a longer window or a per-file split), f-safety, f2-verify, final-review, g-quality, h-contract-scc, h-deadlines, h-oversize, h-redteam, i-package, integration, n1-timeline, n2-packet, n3-client-report, ns-safety, office, oracle, p-verify, pickb-audit, pickb-audit-review, rn1-timeline, rv-inbox-contract, server, support, w1-real, w2-unread, w3-review, w3-source, and the v1 root files. f-safety was run separately on this head: 117 + 88 + 76 pass, 0 fail; test/server was run separately: 298 pass, 0 fail.

## Round 7 UX — gate on `3409ec5d` (the head that carries the 390px fixes)

Head `3409ec5d3e90acc589ae52356f8e62dfdc63b21a`, tree `d1223cd8e775929040377d4d8b622f9febf1e0d6`, rule pack `bf665d8f60443ecbbb0d2b6faabbf312cdc93e47`, clean tree.

Green on this head: integrity (360 mutations OK), money-smoke (26 cases), golden-repro (26 cases unchanged), test/a-engine 286, test/b-ingest 130, test/b1-chunked 55, test/b2-workspace 77, test/b7-office 61, test/b8-portfolio 61, and test/server 298 (run directly) — all 0 fail.

Still to run on this head: c-runtime, c1-reader-red-team, c2-workspace, contracts, cr-report, d-report, e-web (split per file; the whole stage exceeds a 110 s window), f-safety (run directly on this head), f2-verify, final-review, g-quality, h-contract-scc, h-deadlines, h-oversize, h-redteam, i-package, integration, n1-timeline, n2-packet, n3-client-report, ns-safety, office, oracle, p-verify, pickb-audit, pickb-audit-review, rn1-timeline, rv-inbox-contract, support, w1-real, w2-unread, w3-review, w3-source, and the v1 root files. The same dirs were green on `1ba6a2f9`, but `3409ec5d` changed src, so they must be re-run before the gate is called green.

## Round 7 UX — gate complete on `3409ec5d` (every suite run in windows)

Head `3409ec5d3e90acc589ae52356f8e62dfdc63b21a`, tree `d1223cd8e775929040377d4d8b622f9febf1e0d6`, rule pack `bf665d8f60443ecbbb0d2b6faabbf312cdc93e47`, clean tree. Every stage below was run on this head; nothing here is carried over from `1ba6a2f9`.

| stage | pass | fail | how it ran |
| --- | --- | --- | --- |
| integrity (`node tools/mutate.mjs --check`) | 360 anchors OK | 0 | one window |
| money-smoke | 26 cases, no bad shape | 0 | one window |
| golden-repro | 26 cases, none unstable, none changed | 0 | one window |
| test/a-engine | 286 | 0 | one window |
| test/b-ingest | 130 | 0 | one window |
| test/b1-chunked | 55 | 0 | one window |
| test/b2-workspace | 77 | 0 | one window |
| test/b7-office | 61 | 0 | one window |
| test/b8-portfolio | 61 | 0 | one window |
| test/c-runtime | 62 | 0 | one window |
| test/c1-reader-red-team | 239 | 0 | one window |
| test/c2-workspace | 37 | 0 | one window |
| test/contracts | 36 | 0 | one window |
| test/cr-report | 17 | 0 | one window |
| test/d-report | 388 | 0 | one window |
| test/e-web (33 files) | 102 | 0 | per file, four windows (15 + 28 + 18 + 41) |
| test/f-safety (24 files) | 281 | 0 | three windows (117 + 88 + 76) |
| test/f2-verify | 12 | 0 | one window |
| test/final-review | 86 | 0 | one window |
| test/g-quality (11 files) | 84 | 0 | per file: harness 4 + 31, property 2 + 1 + 1 + 2 + 7 + 19 + 2, e2e 9, fuzz 6 |
| test/h-contract-scc | 28 | 0 | one window |
| test/h-deadlines | 61 | 0 | one window |
| test/h-oversize | 44 | 0 | one window |
| test/h-redteam | 12 | 0 | one window |
| test/i-package | 40 | 0 | one window |
| test/integration | 36 | 0 | one window |
| test/n1-timeline | 28 | 0 | one window |
| test/n2-packet | 90 | 0 | one window |
| test/n3-client-report | 43 | 0 | one window |
| test/ns-safety | 55 | 0 | one window |
| test/office | 250 | 0 | one window |
| test/oracle | 20 | 0 | one window |
| test/p-verify | 36 | 0 | one window |
| test/pickb-audit | 26 | 0 | one window |
| test/pickb-audit-review | 24 | 0 | one window |
| test/rn1-timeline | 63 | 0 | one window |
| test/rv-inbox-contract | 57 | 0 | one window |
| test/server | 298 | 0 | one window (includes matrix.test.js: every route x every template role x two organizations) |
| test/w1-real | 21 | 0 | one window |
| test/w2-unread | 12 | 0 | one window |
| test/w3-review | 4 | 0 | one window |
| test/w3-source | 18 | 0 | one window |
| v1 root files | 80 | 0 | one window |

`test/support` is not a stage: it holds `crash-preload.mjs` and no test file, so `node --test` given an empty file list discovers the whole repository instead. That is a gate quirk, not a test result, and it is why a window that asked for `support` ran for its full length and reported helper scripts as if they were tests. Nothing in this table rests on that window.

The matrix the round 7 security review asks about is `test/server/matrix.test.js`, inside the server suite above. "Mutation on the final head" is `node tools/mutate.mjs --check` (the gate's integrity stage), which is what every earlier round's table records; a full execution of all 360 mutations is not part of the gate and takes longer than a run window.
