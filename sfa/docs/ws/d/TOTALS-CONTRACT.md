# Totals contract (A emits the gate figures, D adds the filing facts under its own key)

Per currency, `report.totals.byCurrency.<CUR>` (gate, owned by A):

- `claimable`, `needsReview`, `estimate`: each `{ money, minor, count }`, `minor` an integer in minor units. D reads these and never writes into them.
- A plain number for `claimable` is also read (major units); `{ money, minor, count }` is the contract.

Per currency, `byCurrency.<CUR>.filing` in D's exports (report.json `totals`), owned by D. Derived from the findings, never from the gate:

- `ready`, `held`, `noRoute`, `pastWindow`: each `{ money, minor, count }`. Together they add to `claimable.minor` (tested). A part with count 0 is a stated zero. The whole `filing` key is absent when it could not be derived.
- `heldBy`: `{ <HELD_ code>: { money, minor, count } }`. Absent when nothing is held.
- `readyDeadlineUnconfirmed`: `{ count }`, how many of the `ready` findings are in a store with no confirmed deadline. Absent when 0.

`routeStatus` (finding field, findings.csv `route_status`): `loaded` | `not_found` | `unstated`, set in `view.js` with the filing axis from the same checklist call; the page prints it and does not infer it. `unstated` means we do not say (an unverified store, an unknown marketplace, or no money figure); `not_found` means the marketplace is known and no route was found.

Per finding (export view, report.json `findings[]`, findings.csv `filing_state` / `filing_blockers`):

- `filingState`: `ready` (a claim route is stated, nothing held, window not passed), `held` (route stated, a named HELD_ reason is open), `no_route_stated` (claimable money, no documented way to claim it found), `past_window` (the window the seller entered has passed), `not_claimable` (the engine did not mark it claimable).
- `filingBlockers`: `[{ code, text }]` for held, and also kept on `past_window` when a hold exists.
- `deadlineUnconfirmed: true`, only on a `ready` finding whose store has no confirmed deadline (ES, DE). The sentence to render beside the figure is the constant `READY_NO_DEADLINE` exported from `src/report/index.js`. The page renders that string verbatim; it does not build one from a date.
- `deadline` is the engine's own object (`date`, `windowPassed`, `basis`), the seller-entered window. `past_window` is set when `windowPassed` is true or `deadline.date` is before the day of `generatedAt` (no clock is read).

findings.csv total rows (the parts carry their figure in part_of_claimable, never total_claimable; an empty state has no row): `TOTAL_READY`, `TOTAL_HELD`, `TOTAL_NO_ROUTE`, `TOTAL_PAST_WINDOW`.

Never printed: a number labelled ready that includes held, no-route or past-window money. Missing is absent, never 0.00.
