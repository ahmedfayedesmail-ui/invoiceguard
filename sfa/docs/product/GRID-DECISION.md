# The grid: what we use, why, and what it may never do

Decided 2026-12-06. The rule that decides it, from the owner: a money total is computed by our engine from integer minor
units with our refusal semantics, and the grid only displays the value it is given. A library's own aggregate function is
never used on a money column. A wrong total must always be our bug, because that is the only state in which we can promise
anything.

## Choice: TanStack Table (MIT, headless)

- Licence: MIT. No AGPL anywhere in a shipped bundle: this product runs in the person's browser, so the code is distributed
  to their machine, and network copyleft on distributed code with no legal entity is a risk we do not take.
- Headless: it renders nothing, so every number on screen is printed by our one formatter. There is no library aggregation
  to mistake for ours, and no vendor table to fight when the design changes.
- Free: sorting, filtering, grouping, expansion, column sizing, all in the MIT core.
- No telemetry. (IBM Carbon was disqualified for enabling IBM telemetry by default in its styles package; the same test
  applies to any candidate.)

## Fallback: Tabulator (MIT)

If the keyboard contract, virtualisation and the 100k-row row model cost more time than we have, Tabulator is the fallback:
MIT, grouping and export included, no telemetry. The same rule applies unchanged - it never aggregates a money column, and a
group subtotal comes from our engine.

## Rejected, with the reason

- **AG Grid** - grouping, pivot, aggregation, Excel export and the server-side row model are Enterprise at 999 USD per
  developer, and the EULA counts every developer who touches the interface. No budget, no legal entity.
- **Perspective** (Apache-2.0) - an analytics viewer that owns the data model and aggregates in WebAssembly. Excellent, and
  wrong here: it would put the arithmetic, and therefore the refusal semantics, inside a library.
- **IBM Carbon** (Apache-2.0) - its npm styles package enables IBM telemetry by default. Disqualified against the promise
  that nothing leaves the person's machine.

## State today

Installed: `@tanstack/table-core` 8.21.3, loaded through an import map in `web/app/index.html` (no bundler). The component
is `web/app/components/grid.js`: it sorts, groups by a supplied key and prints a subtotal the caller computes.

**Not wired yet.** The first wiring attempt threw `Cannot read properties of undefined (reading 'left')` inside the
library's header-group walk while rendering the records table, and the data page was reverted to its working table rather
than left broken. That error is the next thing to fix before any screen depends on this component.
