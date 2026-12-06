# Design foundation review, first pass

Reviewed from the two screenshots supplied (Executive overview, Process explorer) against `docs/product/CAPABILITY-1-ACCEPTANCE.md`. The prototype archive has not arrived yet, so this covers what the pictures show and nothing about the code.

Verdict: **accept the foundation, with the changes below.** It is the first artefact in this project that reads as an enterprise product rather than a page of cards. The rail, the breadcrumb, the figure-over-label contrast, the segmented state bar with counts, the wait matrix with a median column, the decision queue, the ranked longest waits, the variants list and the entry-point card naming the bottleneck are all properties from the list, implemented rather than described.

## Changes required before it is ported

1. **KPI blocks are equal width.** Contradicts property 13. Invoices at risk and First-pass acceptance are not the same kind of fact as Overdue corrections, and equal width says they are. Size by what the reader must see first.
2. **Sparklines have no baseline and no target.** Decoration, and a trend with no reference is the shape the money rules forbid. Either draw the target and the period start, or delete them. The Acceptance and volume chart already does it correctly with its 85% target line; use that as the pattern.
3. **Every change figure needs its comparison named.** "4.7d, -17.6%", "64.3%, +11.1%", "8 overdue, oldest 8.5d past rejection" - against what window, and against which earlier period? A delta without its baseline is a number a reader cannot check, which is the one thing the count rule exists to prevent.
4. **"22% of open value" has no denominator on screen.** The open value total is nowhere. Property 6.
5. **Edge labels are ambiguous where edges converge.** At VAT check three edges leave the node (grey, orange, dashed red) and the labels 1.3h and 1.6d float between them with no visible attachment. Where two edges run close, the label must sit on its own edge or the edge must be selectable to read it.
6. **The rework line crosses the "held: VAT unverified" node card.** It reads as a rendering fault rather than a loop. Route it around, and give it its own label; 13.2h sits at the bottom of the loop with nothing saying what it times.
7. **Anything carrying a number gets a 12px floor at 100%.** At true CSS scale the heat-matrix cells and node figures are comfortable; the edge labels and the "81 cases · p90 3.9d" annotations are around 10-11px and are the risk. Legibility is a property, not an impression, and this is the explicit visual QA check the parent asked for.

## Property-by-property

| # | Property | Verdict |
| --- | --- | --- |
| 1 | Breadcrumb | Pass: "Monitor > Executive overview", "Analyze > Process explorer", both clickable-looking. |
| 2 | Footer total | Not exercised by these two screens. Check on a money table before accepting. |
| 3 | Per-row judgement | Pass in the decision queue (reason and amount per row); the corrections table needs the same when it lands. |
| 4 | Pairing | Not shown. Needed on the reconciliation surface. |
| 5 | Difference as a column, with a route to rows | Not shown on these screens; the Unidentified Difference tile failure is what to avoid. |
| 6 | Filter row with a live count | Pass on the explorer: "549 cases" and "1,200 in workspace" beside the filters. Missing on the overview (change 4). |
| 7 | Per-column filtering | Not visible. The wait matrix would benefit; check in the archive. |
| 8 | Saved views | Not visible. |
| 9 | Split-screen detail | Pass in principle: the graph summary and longest waits sit beside the canvas rather than replacing it. |
| 10 | Visible, clickable references | Partly: invoice numbers in the decision queue are visible. Confirm they open the invoice. |
| 11 | Navigation for twelve screens | Pass: thirteen entries, grouped Monitor / Analyze / Act / Records / Control / Admin, current item marked, collapse control. |
| 12 | Figure over label | Pass, strongly: €48k over INVOICES AT RISK, 4.7d over MEDIAN CYCLE TIME. |
| 13 | Area carries importance | Fail as shipped (change 1). |
| 14 | One persistent input | Pass: "Find a case, client or invoice" in the frame. |
| 15 | Frame-level provenance and actions | Pass: Synthetic data - 1,200 cases badge, "As of 6 Dec 2026, 07:40 EET", Export evidence, Open action queue. |
| 16 | Export states its scope | Not yet checkable; "Export evidence" needs to say what it will contain. |
| 17 | Segmented progress with counts | Pass: 468 76%, 40 7%, 21 3%, 5 1%, 55 9%, 25 4%. |
| 18 | Density with an entry point | Pass: the "Where to look" card names Upload to Validation as the slowest step and outlines the node in the graph. This is the best thing on either screen. |
| 19 | No decoration on a working surface | Pass, except the sparklines (change 2). |
| 20 | One unit per column | Pass: EUR stated once in the header line, amounts carry no repeated symbol in the queue. |

## Numbers checked against each other

- Cases by state: 468 + 40 + 21 + 5 + 55 + 25 = 614, and 468/614 = 76%, both as stated.
- Invoices at risk: correction open €39k + VAT hold €9k = €48k, and 21 + 5 = 26 cases, both as stated.
- Variants top five: 316 + 86 + 64 + 41 + 41 = 548 of 549, stated as 5 of 8 and 85% of cases. Consistent.
- Stage counts fall 549 -> 547 -> 547 -> 532 -> 495, and the explorer says 549 of 1,200 cases. Consistent.

No figure on either screen contradicted another. That is the first time today I have been able to write that sentence about a screenshot.

## What I could not check

The archive has not arrived, so: tokens, contrast ratios, states, motion, focus and keyboard behaviour, the permission matrix, component licences, responsive behaviour at tablet and mobile, and whether the small type holds at 1440 without scaling. Those are phase C and G checks and they need the real build, not a picture.
