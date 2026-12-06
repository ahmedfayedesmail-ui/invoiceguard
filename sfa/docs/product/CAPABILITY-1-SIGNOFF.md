# Capability 1 sign-off

Capability 1 is accepted only when this table is complete. Twenty properties, twenty rows, and no row may read "not applicable": a property with nowhere to be exercised inside the shell counts as a failure. That is why the shell includes the ledger side before capability 3 fills it.

Two columns to fill for every row, and both are evidence rather than intent:

- **Where it is exercised**: the screen and the exact element in the shipped product, not in the prototype.
- **How it was observed**: the command or the screenshot that shows it, at the viewport it was observed at. A screenshot path, or the test name and what it asserts.

| # | Property | Where it is exercised in the shell | How it was observed |
| --- | --- | --- | --- |
| 1 | Breadcrumb | | |
| 2 | Footer total under its column | | |
| 3 | Per-row judgement, including a person's | | |
| 4 | Pairing of two compared things | | |
| 5 | Difference as a column, with a route to its rows | | |
| 6 | Filter row with a live count | | |
| 7 | Per-column filtering | | |
| 8 | Saved views as a list | | |
| 9 | Split-screen detail | | |
| 10 | Visible, clickable references | | |
| 11 | Navigation that holds twelve screens | | |
| 12 | Figure over label, typographically | | |
| 13 | Area carries importance | | |
| 14 | One persistent input | | |
| 15 | Frame-level provenance and actions | | |
| 16 | Export that states its scope | | |
| 17 | Segmented progress with counts | | |
| 18 | Density with one entry point | | |
| 19 | No decoration on a working surface | | |
| 20 | One unit per column | | |

## The two tests that decide arguments

1. Delete every explanatory sentence from the screen. If it still makes sense, it passes.
2. Every automated judgement is visible per item, not summarised in prose.

## Visual QA, explicitly

- Read at 100% on a 1440 viewport, and at tablet and mobile widths. Anything carrying a number has a 12px floor.
- Empty, loading and error states observed, not assumed.
- Keyboard: every control reachable, focus visible, the row you are on identifiable.
- Contrast measured, not judged by eye, for text and for the semantic colours used for status.

## Where the review stands

`docs/product/DESIGN-FOUNDATION-REVIEW.md` records the first pass against these properties, from the two prototype screenshots. It accepts the foundation with seven changes. The rows above stay empty until the product itself wears the foundation and each property has been seen working in it.
