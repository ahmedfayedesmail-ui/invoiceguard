# Rules: what the code does

**Every sentence in this file describes code that runs today.** Each constant is cited to the file and line that owns it, and the table under "Constants and where they live" is read by a contract (`RU-12`) that opens each cited line and checks the constant is defined there with that value, so a citation here cannot drift away from the code. What is designed and not built is in `RULES-UNBUILT.md`: that file is not repeated here, and no surface may print it.

The implementation is `web/app/model/finding.js`. Its tests are `test/contracts/finding.test.js` (`FD-*`, `FG-*`). The registry a surface renders from is `web/app/model/rules.js`, and it imports its numbers from the engine rather than typing them (`rules.js:4`). Where this file and the code disagree, the code is the behaviour and this file is the defect.

`src/process/analysis.js` is an older implementation of the median rule with a different reference: it pools every wait of one precision (`src/process/analysis.js:56-57`). Nothing on the client path imports it; the mutation harnesses do (`tools/mutations/analysis.mjs`, `tools/mutations/mixed.mjs`). This file describes the client path.

**Corrections.** Three paragraphs of the earlier version of this file described behaviour the code does not have, and they are marked where they appear: the order of events inside one moment is a convention, not file order; and a connection is not discarded when one case's wait cannot be measured; and the usual wait between steps was changed in code to the arithmetic median (see "Correction landed" below).

## What counts as a case

A **case** is one case id in the event log. Its events are ordered by timestamp, ascending. **Correction: two events of one case with the same timestamp do not keep the order they appear in the file.** The order inside one moment is unknown to the data, so a convention decides it: resource, then activity name, then row position (`src/process/variants.js:9-14`, `ORDER_CONVENTION`). The convention is exported for display; this document does not claim every consuming surface prints it.

## What counts as a wait on a connection

A **connection** is an ordered pair of activities (A, B). A case **takes** the connection when two of its events are adjacent in its ordered events, the earlier one activity A and the later one activity B. The **wait** on that connection for that case is the difference of the two timestamps in milliseconds.

A case that takes a connection more than once contributes each of those waits to the usual wait of that connection; the case rows on the finding keep the largest wait that case contributed (`finding.js:154-156`).

A wait of **zero is not a short wait**: the two events are at the same moment, so there is no wait to measure (`finding.js:157-161`). A case whose wait cannot be established is **not measurable**: it is counted, named with its reason, and never treated as zero (`finding.js:159-162`).

**Correction: a connection is not dropped because one of its cases cannot be measured.** The graph includes every adjacent-event timestamp difference, including zero, when the connection has one precision. Mixed-precision or merged connections suppress the whole wait. The finding separately lists cases with no recorded wait or a zero wait as not measurable; this does not remove zero from the graph median (`finding.js:159-162`).

## The usual wait of a connection

The graph median includes zero timestamp differences (`web/app/model/process-graph.js:82-86,150`). Sort ascending; an odd count takes the middle value; an even count takes the arithmetic mean of the two middle ones, rounded to the nearest millisecond, halves up (`finding.js:43`, `medianOf`). It is computed over the waits that took that connection only, never over the whole log, the other connections, or a sample drawn from the graph.

## The usual wait between steps

The median, by the definition above, of the usual waits of the **drawn** connections in the process that have a measured wait, are not rework, and touch no merged node (`finding.js:145-147`; the merged node is `__other`).

**Correction landed:** the earlier code selected the upper middle for even connection counts. It now uses `medianOf`, the same arithmetic median definition used for step waits. Compared with d1ba099 on five samples: no findings gained or lost; two printed multiples change, procure-to-pay 6.9 to 7.0 and accounts-payable 8.2 to 8.3. All thirteen peer fixture results are unchanged apart from runtime. The four-connection contract distinguishes the definitions explicitly.

## Rule 1, the usual-wait rule

A connection is a finding when its usual wait is at least **3 times** the usual wait between steps: `slowFactor` defaults to `DEFAULT_MULTIPLE` (`finding.js:139`) and `DEFAULT_MULTIPLE` is 3 (`finding.js:25`). This rule finds a step that is slow for everyone who takes it. It is not a minority detector: a set of cases smaller than about half of the cases at a step does not move that step's median, so this rule cannot see it.

The finding carries the connection, the usual wait of the connection and the base it was compared against, every case that took the connection (`finding.js:156`), up to five slowest case waits as evidence (`finding.js:150-151`), and the cases at that connection whose wait cannot be measured, with the reason (`finding.js:159-162`).

## Rule 2, the separation rule

This rule is the narrow one. It finds a step whose cases split into two groups with a real gap between them. It is not the main detector of slow groups: it compares the lowest slow case with the highest normal case, and on real, heavy-tailed data the highest normal case sits a long way out. Its role is extreme modes only, and the interface must not present it as the normal path.

**Scope.** One step: one from-activity to one to-activity, in one process, **pooled across every variant that passes through the step** (`finding.js:172-173`; `stepWaits` at `finding.js:51-95`). There is no per-variant form; that design is in `RULES-UNBUILT.md`.

1. **A case's wait on a step** is the difference between the first occurrence of each activity in that case, only when the first to-activity is later than the first from-activity. It does not search later repeats of the to-activity if its first occurrence is earlier. One case contributes at most one wait per step. A case with no from-activity, no following to-activity, or a wait that cannot be computed at the precision of the data is **not measurable**: it is counted, with its reason, and reported separately. It is never treated as zero, never enters the sorted list the boundary is computed from, and never disappears (`finding.js:199`).

2. **The gates, in the order the code applies them** (`finding.js:189-192`):
   - a step where more cases are not measurable than are measurable says so and computes no boundary at all (`mostly-not-measurable`, `finding.js:189`);
   - below `MIN_BODY + MIN_ABOVE` (**8**) there is no finding, and the step says the data is too thin, printing n and the not-measurable count (`too-thin`, `finding.js:190`);
   - otherwise the candidate scan runs; a scan that passes nothing is `no-separation` (`finding.js:192`).

3. **Sort** the measurable waits ascending. A candidate split is a boundary between two consecutive waits. A candidate requires at least **5** waits at or below the boundary (`MIN_BODY`) and at least **3** above it (`MIN_ABOVE`) (`finding.js:35-36`, scan at `finding.js:107`).

4. **A candidate passes** when both hold:
   - separation: the lowest wait above the boundary is at least **G** times the highest wait at or below it;
   - materiality: the lowest wait above the boundary is at least **k** times the median of the waits at or below it.

   `G = 3` and `k = 2` (`SEPARATION_G` at `finding.js:33`, `SEPARATION_K` at `finding.js:34`, test at `finding.js:110-112`). G was chosen **by control, not by taste**: on logs with nothing planted, across lognormal spread 0.8, 1.0 and 1.2, at 240, 1,000 and 10,000 cases, five steps a run and five seeds, G = 3 produced no group in any run, while G = 2 produced a false group in 9 of 90 control rows, always at the top two waits of the tail. Zero observed in that sweep is an upper bound on the false rate, not a guarantee, and the sweep itself is not in this repository, so the figure is not printed here. k is provisional until the recall numbers land.

5. **When more than one candidate passes**, take the one with the largest separation ratio, then the larger count above the boundary, then the lower boundary (`finding.js:115`). The finding states that one group was found and gives the counts of any other passing candidate (`finding.js:117`).

6. **The reference median is always the median of the waits at or below the boundary**, never the median of all cases (`finding.js:108-109`). A reference that includes the group being tested moves with it and goes blind as the group grows: measured, the whole-population form loses recall from about 10% share at 1,000 cases and 20% at 240. The test `FG-15` builds a group large enough to move the population median and shows the finding still fires.

7. **The finding carries**: cases above the boundary and the share of measurable cases, the waiting total above the boundary, the boundary value, the highest wait below it, the median below it, the separation ratio, the materiality ratio, the other passing candidates, the count not measurable with its reasons, the money across the cases above the boundary, the confidence with its margin, the method note, and its evidence locators (case id plus the position of the event in that case) (`finding.js:193-221`).

8. **The population is one object on the finding**: the measurable n, the excluded count, and each excluded case with its reason, with the sentence built from that object and not recomposed by a surface (`finding.js:200-204`).

9. **Confidence is graded by the margin as well as the count.** Never high when fewer than 5 cases sit above the boundary (`finding.js:298`); never high when the separation is under **10** times the threshold (`CONFIDENCE_MARGIN` at `finding.js:41`, applied at `finding.js:300`). The margin is printed with the finding.

10. **The method note is generated from the constants**, not typed out (`finding.js:341`), and states the test, G, k, the floors and the control statement in plain words.

11. **The finding emits one sentence naming both groups and the boundary**: "N cases at this step waited X or longer, while M others waited Y or less." The sentence comes from the registry (`web/app/model/sentences.js`) and is built from the finding's own values (`rules.js:13-18`). The finding requires at least one evidence locator; its sentence is built after that gate.

## The tail, as an observation

The multiple-only tail stays on the step as an **observation**: the cases at or above **3** times the step's median (`OBSERVATION_MULTIPLE` at `finding.js:37`), with count, share, total, multiple and the step median (`finding.js:180-188`). It never enters the findings list, and the money it represents is counted. A tail is the shape of a distribution, not evidence that anything is wrong. The observation is computed for every step, before any gate (`finding.js:180`).

## An empty findings list is not a clean bill of health

The rules cannot see everything: the median rule needs about half the cases at a step to move, and the separation rule needs extreme modes. So an empty list must say what was checked and what the rules cannot see, in plain words, on the surface and in the Evidence File. A clean report that reads as a clean bill of health is a wrong answer even when every number in it is right. The recall figures behind that sentence are measurements from outside this repository; no number from them is printed here until the sweep is in it (`rules.js:29`).

## Rule 3, the rework rule

A **rework connection** is a connection from a step to a step the case had already passed. Detection is presence (`finding.js:238-261`). Exactly one case at one connection is a **case fact**, with the sentence "One case is not a pattern" (`finding.js:240-249`); **2 or more** cases at one connection are a finding (`GROUP_MIN_CASES` at `finding.js:23`, gate at `finding.js:251`). The event that made the case a repeat is the case's own event index, not a position inside a preview (`finding.js:228-237`).

## Two rules on one step

When the usual-wait rule and the separation rule both fire on the same connection, the product shows **one** finding, carrying the rule id `median+separation`, and keeps the separation finding's figures (`finding.js:263-273`). Two rules firing on one step are one problem, not two sentences that read as two problems. A surface maps that id back to the separation rule (`web/app/pages/findings.js:39`, `web/app/pages/process.js:290`).

## One group per step

The same group can leave a step by more than one route. Only the route carrying the larger waiting total is reported for that step (`finding.js:276-286`).

## Money

The money behind a finding is the sum of the transaction amounts of the cases it is about: for a group finding, every case above the boundary (`finding.js:213`), whether or not it is one of the cases cited as evidence. A case whose amount cannot be read makes the total not established, with the reason; it is never counted as zero. Amounts are integer minor units and are never added across currencies.

## Ranking

Findings are ordered by the total waiting of the cases they are about, largest first; ties are broken by the finding key, ascending, so the same log always produces the same order and the same ids (`finding.js:275`, `finding.js:343`). A group finding scores its group's total, a usual-wait finding its connection's total, and a step-only finding its step total.

## Constants and where they live

| constant | value | owner |
|---|---|---|
| `GROUP_MIN_CASES` | 2 | `web/app/model/finding.js:23` |
| `DEFAULT_MULTIPLE` | 3 | `web/app/model/finding.js:25` |
| `SEPARATION_G` | 3 | `web/app/model/finding.js:33` |
| `SEPARATION_K` | 2 | `web/app/model/finding.js:34` |
| `MIN_BODY` | 5 | `web/app/model/finding.js:35` |
| `MIN_ABOVE` | 3 | `web/app/model/finding.js:36` |
| `OBSERVATION_MULTIPLE` | 3 | `web/app/model/finding.js:37` |
| `CONFIDENCE_MARGIN` | 10 | `web/app/model/finding.js:41` |

`slowFactor` is the caller's multiple for the usual-wait rule and defaults to `DEFAULT_MULTIPLE` (`finding.js:139`).

## Conventions that are not measurements

`CONFIDENCE_MARGIN` = 10 (`finding.js:41`) is a **convention**: the separation rule reports low confidence whenever its observed separation is under ten times the threshold. Ten is a readable midpoint, not a measured boundary. The measurements we have are the control false rates at G = 3 and the recall curve, and neither of them produces a number for this. It is named here so that nobody later reads the constant as measured, and it is the first thing to replace when a margin sweep exists.

`MIN_ABOVE` = 3 (`finding.js:36`) is a **floor set by the owner**, not by a sweep: a group of two is not a group. It replaced 2 on 2026-12-06 with a before-and-after on the sample. No finding on the five sample processes changed (0 lost, 0 gained, 0 changed; the only two-separation step is in order-fulfilment and it does not carry a two-case group), and on the 13 peer fixtures 0 of 13 differed: found 10, wrong size 0, missed 1, extras 0 at both floors.
