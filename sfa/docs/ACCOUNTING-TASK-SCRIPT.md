# Accounting workflow: simulated task-time study, script spec

Companion to `ACCOUNTING-WORKFLOW.md`. Script: `sfa/tools/study/task-study.mjs` (run `node tools/study/task-study.mjs`; writes `docs/ACCOUNTING-STUDY-RESULTS.md`). Deterministic, seeded, synthetic, offline, no dependencies.

## 1. What this study is and is not

It counts **user actions** (steps, clicks, keystroke events, typed entries, reads) that a scripted, error-free actor needs for three tasks, in three arms. The counts come from executing each arm's procedure against a seeded synthetic dataset and checking that the arm reaches the ground-truth answer; an arm whose answer is wrong fails the run (exit 1).

It is **not** time, not users, not an accuracy result and not market evidence. No sentence in any report may say "saves X minutes" or "X% faster". Allowed: "in the scripted model, arm P needs N clicks and arm B1 needs M clicks for task T at 50 clients."

## 2. Arms

| Arm | Meaning | Why it is fair or unfair |
|---|---|---|
| **B1** | Today: the single-client tool (one page run per client, no storage) exports a findings CSV per client; the office consolidates in a spreadsheet by hand (open, copy, paste, filter, sort, lookup formulas). | The real current alternative, but a patient manual procedure. |
| **B2** | Same inputs, but a spreadsheet power user (Power Query "From Folder" combine, merge with a decisions table). | Added so the baseline is not a strawman: bulk consolidation costs a fixed number of clicks. |
| **P** | The designed workspace (`ACCOUNTING-WORKFLOW.md` section 5), as a model of its screens. | Not a built UI. Counts are what the design requires; they become measured only with the `ui` driver (section 7). |

## 3. Counting rules (so counts are not guessed)

- Every primitive is recorded as one event by the script: `click` (one pointer click or tap, including dropdown option picks), `key` (one shortcut chord such as ctrl+c), `type` (one text entry into one field, regardless of length), `read` (the actor looks at a result; 0 effort units but counted so tasks with a reading step are visible).
- A **file dialog** counts as 3 clicks (open dialog, pick, confirm). A **save dialog** counts as 2 clicks after the triggering click.
- A **step** is one labelled intent group in the procedure (for example "filter and sort"). Steps are only a readability measure; clicks are the primary figure.
- Fill-down of a formula is 2 clicks; a three-condition filter is `filter menu, clear all, value(s), ok`.
- The actor never mistakes, never searches for a control, never waits. This makes counts lower bounds for every arm. A real person would produce more events, and the ratio is not known.
- Defaults of arm P are counted as zero clicks only where `ACCOUNTING-WORKFLOW.md` declares them (queue default sort and filter; compare default is the latest two periods). Changing a default adds the real clicks (T3 does, because it asks for two non-latest periods).

## 4. Tasks (scripted)

All dataset values are synthetic and seeded (seed 7): N clients (20, 50, 100, 200), 6 periods per client, 3 to 32 findings per client, 3 source files per client-period, 20% chance a finding is absent in a period, 55% claimable / 20% needs review / 25% estimate, 70% open and 30% dismissed, EUR only (a mixed-currency variant is listed in section 8).

**T0 setup (arm P only, reported separately).** Create a workspace and add N clients (type label, choose 3 files, run). B1 and B2 have no equivalent because their per-client CSV step exists already outside the study. The script reports T0 so no reader can mistake P's T1 to T3 for the whole cost. T0 is paid again for every new period, per client, which is an unmodelled cost on **both** sides (B1 also runs the single-client tool once per client and period). Neither is counted in T1.

**T1 Find the three biggest open items across N clients.** "Open item" = latest-period finding with disposition `open` and state `claimable` or `needs_review`; estimates and dismissed items excluded. Ranked by `money` descending, ties by client id then finding key. Ground truth is computed from the dataset directly. B1: consolidate N CSVs (per file open, copy, paste, add client column), add a disposition lookup, filter state and disposition, sort, read. B2: folder combine, filter, merge decisions, filter, sort, load, read. P: open workspace, click Queue, read.

**T2 Prepare one client's evidence package.** The client has K open items in the latest period; every one needs a decision, then sign-off and a package. Ground truth: the package records K decisions and a sign-off. B1/B2: re-load the client's files into the single-client tool, run, download the bundle, record K decisions in a spreadsheet, type a reviewer sign-off, place the workbook next to the bundle. P: open workspace, open client Evidence tab, decide K items (2 clicks each), request review, sign off, build package. The outputs are **not equal**: P's package carries a hash-chained log and a state-machine sign-off; B's carries a typed spreadsheet. The count compares effort, not quality, and the study table must say so beside the number.

**T3 Compare two periods for one client.** Periods 2 and 5 of 6 (not the defaults). Ground truth: stable-key diff (added, removed, changed by money or state). B1/B2: open both CSVs, paste both into one sheet, three formula columns, three filters, read. P: open workspace, open client Compare, change both period selectors, read.

## 5. Output

`ACCOUNTING-STUDY-RESULTS.md` has one row per (clients, task, arm): steps, clicks, keys, typed, reads, and whether the arm's answer matched ground truth. Reading rules for the table:

- Scaling: B1 T1 grows linearly with N by construction (the per-client loop is in the script). That is a property of the procedure, not a discovery.
- P's T1 and T3 answers are computed by the same ground-truth function the check uses, so for P the "matches" column checks nothing about the product. It only becomes a check when the `ui` driver reads the answer from the rendered screen.
- T2 has K equal in all arms by definition, so "matches" is a sanity check on the script only.

## 6. Measurements to be produced by script (not guessed)

Not implemented yet; each is a script with a relative, non-flaky assertion:
1. `gen-workspace.mjs`: seeded synthetic workspace (N clients, P periods, findings per client from the same generator family as `gen/`) in the section 2.1 layout. Output size per (client, period); fits the size model.
2. `bench-workspace.mjs`: open-time ratio 200 vs 20 clients, queue-build ratio, peak heap with LRU of 3 clients.
3. `verify-log.mjs`: chain verification and tamper cases (flip a byte, delete an entry, reorder): must report the first bad `seq`.
4. `stale-decision.test`: re-run a period with changed numbers; a previous decision must show stale.
5. Metamorphic: reorder clients, rename client labels, shuffle row order inside periods: queue order (by value then ids) and compare result must not change except for the client label text.

## 7. `ui` driver (specified, not implemented)

Drive the built page with puppeteer (already a dev dependency), perform the same procedure for arm P, and count real input events from a recorder injected by the test harness (not shipped code). Required for any statement stronger than "the design needs". It also reads the answer from the DOM, so the check against ground truth becomes real. Arms B1 and B2 stay modelled (a spreadsheet is not ours to drive), and the document must say so.

## 8. Variants to run before quoting anything

- Mixed currency (EUR 70% / GBP 30%): T1 must be answered per currency; the P queue has a currency switcher (one extra click when the first currency is not the one asked for).
- Clients with held periods (10%): T1 must skip them in B and P alike; checks that P shows holds instead of zero.
- Non-default decisions: 40% of open items already decided (reduces K in T2).
- Different baseline authors: have two other agents write B1 independently from the task text only and compare counts. A big spread means the baseline is arbitrary and the ratio should not be quoted.

## 9. Known weaknesses of this study (read before using any number)

1. The actor is perfect and instant; real work includes mistakes and searching.
2. B1 and B2 were written by the design author. Section 8's independent baselines are the check, and they have not been done.
3. P is a model. Its low click counts are promises of the design, not results.
4. Recurring per-period cost (T0 per client) is not folded into T1 to T3 for either side.
5. T2's comparison is effort only. If the design's package is worth more or less than a typed spreadsheet, the count says nothing about it.
6. No real office, no real files, no real tasks. Validation levels 3 and 4 are untouched.
