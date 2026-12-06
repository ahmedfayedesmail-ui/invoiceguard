# Capability 1 acceptance: platform foundation and design system

The test for every screen in this capability, and for every screen built after it: **delete every explanatory sentence from the page. If it still makes sense, it passes. If it does not, the structure is doing too little and the prose is doing the work.**

The second test: **every automated judgement is visible per item, not summarised in prose.** A reader must be able to audit the system's reasoning row by row, or step by step and transition by transition, without opening anything else.

## What the shell must be able to do, taken from products that do it

Each line names the product it came from and the screen that shows it. These are acceptance criteria, not suggestions.

1. **Breadcrumb.** The frame shows where the current view sits and takes the reader back in one click. (Stripe: Reports > Balance summary > Activity breakdown.)
2. **Footer total.** A figure that sums a column sits at the foot of that column, under the rows that contributed to it, never in a card above them. (Stripe: gross 1,899.61, fees 0.63, net 1,898.98.)
3. **Per-row judgement.** Every row carries the system's decision and its reason in a column of its own, including the case where a person made it. (Xero: Method - Rule, Match, Memory, Prediction, and Manual, the last in grey with no icon, which is how a reader knows a human did it. BlackLine: Status - not prepared, system certified, prepared.)
4. **Pairing.** Two things being compared are shown side by side, so the reader compares rather than reads that they agree. (Xero: statement line beside the matched transaction.)
5. **Difference as a column.** An unexplained difference sits on the row it belongs to, next to the balance it departs from, and the reader can get from it to the rows behind it. (BlackLine: GL Balance 412,515.45 beside Unidentified (121,550.00). Its own home dashboard breaks the second half of this rule: an Unidentified Difference tile reading 1.93B USD with no route from the tile to the rows behind it.)
6. **Filter row with a live count.** Filters sit in one row with the count of what is currently on screen, and the count changes with them. (Stripe: 211 entries. BlackLine: 259. Xero: 120 statement lines.)
7. **Per-column filtering.** Every column header can filter its own column without leaving the view. (BlackLine.)
8. **Saved views.** Saved filter states are a visible list the reader can pick from, not a dropdown they must remember. (BlackLine: Default Filters.)
9. **Split-screen detail.** Detail opens beside the list and never replaces it, so the reader does not lose their place. (SAP Fiori, documented behaviour of Manage Journal Entries and Display Line Items in General Ledger.)
10. **Visible, clickable references.** The reference that ties two records together is a thing on the screen, not a sentence. (SAP: document flow, related entries sharing the original reference document.)
11. **Navigation that holds twelve screens.** A left rail with icons and labels, the current item marked, without eating horizontal space. (Power BI, BlackLine.)
12. **Typographic contrast between a figure and its label.** They are different objects on the page, not the same text at two sizes. (Power BI: "Average of Sales" small, 169,609.07 at about four times the size.)
13. **Area carries importance - our rule, not theirs.** Blocks should be sized by what matters rather than equally. None of the reference products does this: Power BI's four chart tiles sit on a near-equal grid and only the Average of Sales tile is smaller, so importance is not carried by area there. This is a place to go beyond them, not a pattern to copy, and it is stated as our principle rather than attributed to a source that does not show it.
14. **One persistent input.** A question or filter box that stays at the top of a working view. (Power BI: "Ask a question about your data".)
15. **Frame-level provenance and actions.** Where the data came from and what can be done with it live in the frame: name, context, share, export, comment. (Power BI.)
16. **Export that states its scope.** An export carries everything matching the current filters, not just the visible page, and says so. (Stripe documentation.)
17. **Segmented progress with counts.** A state breakdown shows count and share for each state, not one percentage. (BlackLine: 50% 619 not prepared, 42% 520 auto-certified.)
18. **Density.** Twenty or more rows of real information visible at once on a desktop viewport, with one obvious place to look first. (All four products; BlackLine is the density reference and also the warning: density without an entry point is a wall.)
19. **No decoration on a working surface.** No gradient bubbles, no mascot names, no ornament that competes with the data. (Xero's "reconciled by JAX" is the example to avoid.)
20. **One unit per column.** The currency or unit belongs in the header, not repeated in every cell. (Stripe repeats it; do not.)

## Transcription note

Three figures in this list were read wrong from the screenshots in earlier drafts and are corrected here rather than silently: Xero's auto-reconciled count is 96 of 120 (first written as 98); BlackLine's unidentified difference is (121,550.00), negative (first written as 121,560.00); and BlackLine's GL balance is 412,515.45 (first written as 412,525.45, the digit read as a 2 where the image shows a 1). All three were transcribed by eye instead of being copied from the pixels with the image open, which is how the error happened; the screenshots are the source and can be re-read.

One property was also attributed wrongly and is now stated as ours: area carrying importance is not visible in the Power BI dashboard, whose chart tiles sit on a near-equal grid. The principle stands on its own and no longer borrows a source that does not support it.

## What this capability must not ship

- A screen whose meaning depends on a sentence of explanation.
- A row whose judgement cannot be seen on the row.
- A figure separated from the rows that produced it.
- A drill that loses the reader's place.
- A filter that redraws the page instead of the view.
- A layout where every element has equal visual weight.

## Sources

Stripe: docs.stripe.com/reports/activity-breakdown, /payout-reconciliation, /balance.
Xero: xero.com/us/accounting-software/bank-reconciliation.
BlackLine: blackline.com/products/financial-close/account-reconciliations, and a walkthrough whose screenshots are of the product (docsie.io/tutorials/blackline/prepare-an-account-reconciliation).
Power BI: learn.microsoft.com/en-us/power-bi/fundamentals/service-get-started.
SAP: help.sap.com app page for Display Line Items in General Ledger (F2217) and SAP's community walkthrough of Manage Journal Entries. Documentation only: community.sap.com returned 403 and docs.celonis.com 401, so no SAP screen was observed.

Screenshots from these sources are held with the teardown report of 6 December 2026.
