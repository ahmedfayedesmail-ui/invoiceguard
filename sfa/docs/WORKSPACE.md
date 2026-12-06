# Workspace (.sfaws), Mode A build notes (B2)

Level: Synthetic Technical only. No real files, no financial-logic or commercial claim.
Numbers below were measured on the working tree at commit 2a282d9 (bench ran one commit earlier, same code), 1 CPU, node, synthetic 14-day files. Times are informational.

## What exists
- src/workspace/workspace.js: store-only ZIP with MANIFEST (per-entry SHA-256), client index, per-client period snapshots, verbatim excerpts, explicit retention markers.
- Open reads 2 entries (manifest, index). Clients load lazily, LRU of 3. Each entry is hash-checked when read.
- Limits: 200 clients, 50 MB, retention default 3, max 6 periods, 4096 zip entries.
- web/workspace.html + web/workspace/app.js: Clients, Queue, Client view (Add files / Findings / Periods), quick switch by name, multi-file import via the existing audit runner, unsaved banner, save/open/verify.
- src/report/zip.js: strict readZip (C2's 16 attacks pass).
- tools/b2: generator, bench, usability driver.

## Bench (open cost)
| shape | file | entries | open ms | entries read |
|---|---|---|---|---|
| 20x3 | 1.16 MB | | 9.9 | 2 |
| 200x3 | 11.8 MB | 1401 | 15.7 | 2 |
| 200x6 | 23.4 MB | 2601 | 28.4 | 2 |
Queue top 3: 0.4 ms (20), 1.9 ms (200x3). Verify-all 70 ms (200x3). Real 28-day files will be larger.

## Usability driver (perfect actor, machine time, no baseline arm)
50 and 100 clients gave identical counts: open file 3 clicks; queue top 3 = 1 click; quick switch by name = 11 key events, 0 clicks; earlier period = 1 select; add client + import 2 files = 5 clicks, 16 keys, 1 dialog (627 ms at 50, 575 ms at 100); save = 1 click; wrong file refused with reason = 6 clicks. 0 page errors. This is not a human study.

## Not done
- Not red-first for the workspace module (zip fix was).
- No decisions/sign-off/log, compare or evidence-package screens. No batch folder import. No excerpt-backed SourceBook.
- findingKey cross-period stability unvalidated.
- No encryption; Mode B/C not built.
- Retention orders by label, not true dates.
- 12-period target untested (max 6 retained).
- B1/B2/P comparison not run. No mobile, accessibility or visual review.
- Leaving mid-import lets the background run land later.
- test/contracts floor lacks entries for test/b2-workspace and test/c2-workspace (architect).
