# Attention Inbox contract tests (independent review, RV1)

Written BEFORE the builder's code existed. They know only the contract points, not the builder's API.
The single seam is `adapter.builder.js` (default export: an object, all methods may be sync or async).
Until it exists every test fails red (`ADAPTER_MISSING`). Set `INBOX_ADAPTER=/abs/path.js` to use another adapter.

Canonical vocabulary used by the tests (the adapter maps the builder's names onto it):
- states: `open`, `resolved`, `accepted-as-is`
- kind of confidence: `confirmed: true|false` (false = needs review)
- amounts: decimal STRINGS (`"1234.50"`) with a currency code, or `null` amount for items with no amount

Adapter methods:
- `makeResult({key, client, period, currency, amount, confirmed, dueDate?, dueSource?, runId?})` -> one Feature 1 check-result in the shape F1 publishes (so intake is fed F1's real shape, built via F1's own publisher where it has one). `key` = stable issue identity.
- `newInbox({now})`
- `ingest(inbox, results[], {now})`
- `list(inbox)` -> `[{id, key, client, period, state, reason|null, currency|null, amount|null, confirmed, dueDate|null, dueSource|null, history:[{state, reason, at}]}]` (ALL items incl. resolved)
- `transition(inbox, id, state, {reason, now})` rejects/throws on contract violation and leaves state unchanged
- `setUserDate(inbox, id, isoDate, {now})` -> user-set date (counts as a sourced date)
- `saveToWorkspace(inbox)` -> bytes/string of a workspace file containing the inbox; `loadFromWorkspace(bytes)` -> inbox
- `exportStatus(inbox)` -> string; `importStatus(inbox, text)` -> inbox (restores states onto items already known; rejects bad files atomically, nothing applied)
- `summary(inbox)` -> `{confirmed:number, needsReview:number, byCurrency:{CUR:{confirmed:"dec", needsReview:"dec"}}, nothingNeedsYou:boolean}`; must not contain any cross-currency total field
- `order(inbox)` -> ids of items that need attention, in display order
- `renderText(inbox)` -> all user-visible text of the inbox view as one string
- optional `ui`: `{ open(inbox,{width}) -> {page, close()} , ... }` used by `inbox.ui.test.js`

Interpretation calls (flagged, contract wording is ambiguous): dated items (sourced/user-set date only) sort ascending before undated ones; an item with a date but no `dueSource` is treated as undated.
Run: `cd sfa && node --test --test-force-exit test/rv-inbox-contract/*.test.js`
