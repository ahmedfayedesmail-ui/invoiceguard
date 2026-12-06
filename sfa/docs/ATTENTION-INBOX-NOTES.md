# Attention Inbox: notes

Branch `local/attention-inbox`, from `local/sfa-round5-wave` at 5cf7eed. Synthetic data only. Validation level: **Synthetic Technical** (code and UI behaviour on made-up items). No Financial Logic, Commercial Readiness or Real-world claim is made. It is a prototype: not complete, not integrated into office.html.

Pain records answered (named in the code comments and tests, not in the UI): R1#2 (one list across all clients and periods), R2#7 narrowed (an issue that comes back is not lost), R3#1 and R3#2 (a case keeps its state, reason and notes), R4#1 (frequency "each session during close": an inference, nothing here measures it).

## What it is
- `src/office/case-state.js`: append-only case events (`ask_client`, `resolve`, `accept_as_is`, `reopen`, `note`), the derived state new / asked_client / resolved / accepted_as_is, recurrence, bulk ask-client, status file export/import. Fixed field set, none of them money or a claim state.
- `src/office/attention-items.js`: item validation (fail closed, rejected items are listed with a reason), the adapter from F1 check cards (PROPOSED shape sfa-settlement-check.v1), the adapter from gate findings of a portfolio workspace.
- `src/office/attention-inbox.js`: the list. Order: evidence class, then confidence, then client, period, issue id. Amount is not in the sort key.
- `web/office/attention-{view,screen,page,demo}.js`, `attention.html`: the screen and a demo host.

## Decisions to check (architect)
1. **Case identity.** A decision belongs to one occurrence (client, issue, period). An occurrence with no decision of its own, whose issue was decided in another period, comes back as new with the earlier decision attached ("came back in a later period"). Same period, changed evidence fingerprint: comes back ("the evidence changed"). Same period, same evidence, another run: the decision stands. Deciding the new occurrence never moves the old one. `itemId` must therefore identify the issue across periods, not one file.
2. **F1 keying.** F1 asked for items keyed on (fileSha256, settlementId, check.id). That key changes every period, so nothing could ever recur. Check-card items are keyed on `check.id` (+ status) per client and period; several settlements of one period with the same check become one item that lists every source (fileSha256, settlementId). The F1 key is kept in `sources`.
3. **Amounts and confidence.** A check card carries counts and lines, no per-issue amount and no confidence. The adapter sets `amount: null` and `confidence: 'unknown'` and invents neither. Same for gate findings (the gate has no confidence). So with today's real inputs the "confidence" step of the order is flat. F1 or the gate would need to publish a confidence field for it to matter. The demo carries hand-made items with confidence to show the screen.
4. **Age.** Only days the person typed (asked on, follow-up) are shown; "N days ago" is count-up text from a typed day and an `asOf` the host passes. No typed day: "No date recorded". `checkedOn` (the day the check ran) is a plain date, never an age. No overdue, no countdown, no urgency field anywhere (test scans the result for them).
5. **Evidence class `not_checked`.** Added to the four the brief names, for files that could not be read and checks that say "not checked". It has no amount and is counted apart.
6. **Reasons.** A reason is required for ask client, resolve, accept as is and reopen (it is the record of why). `by` is a typed label, not a login.
7. **Bulk.** Only "ask client" is bulk, and only on items whose case is new. Bulk accept or resolve is not offered: one reason covering many items is a weak record.
8. **Status file.** `sfa-inbox-status.v1`: one JSON text with a hash over the events and content-addressed event ids. It detects damage and edited events. It does not detect a consistent rewrite (no signing key). Import merges by event id (union, time order); the whole file is refused on any problem. It is separate from the `.sfaws` workspace file; persist.js, decisions.js, queue.js and portfolio-queue.js are untouched. Folding the events into the workspace file is the workspace owner's call.
9. **Gate floor.** Added `test/attention` (minPass 70, maxTodo 0); the contracts test requires a floor per test directory.

## What it does not prove
- Nothing about real accountants, real files or real time saved. "Each session during close" (R4#1) is an inference. Willingness to pay is inference.
- The F1 adapter reads the fields of F1's final shape as relayed (schema, status, fileSha256, settlementId, checks[], findings.{claimable,needsReview,estimate,other}, cannotTell). It was NOT run against F1's real module output (not in this tree); the test fixtures are mine, shaped from the relayed description and F1's patch text. Not read yet: fileLevel.linesNotRead, categories (per-category amounts are not per-issue, so they stay out of items), snapshot.checks and checkRollup from the workspace.
- The order is a reading order. It is not a statement about who owes money, and "confirmed" means arithmetic on the client's own rows, nothing more.
- Single user, this browser session. Not team-ready, not multi-staff, no assignment, no sharing.

## Done after the prototype note above (integrator)
- The page opens a real `.sfaws` workspace file (`web/office/attention-workspace.js`): every client and stored period, full check cards from the period snapshots (the client index keeps only the compact roll-up, which the adapter refuses), and findings from the stored reports. Pruned periods and unreadable entries are listed with a reason. The synthetic sample stays available, labelled, and the header always names the current source. Switching the source starts the case list fresh; a person's own record moves only through the status file they save and open.
- Linked from the client workspace page header (`web/workspace.html`).

## Done after the prototype note above (integrator, wave 2)
- The workspace page hosts the inbox on the workspace it holds in memory (`worldFromOpenWorkspace`, the exact same world the file path builds — pinned by WS-OPEN-7), and the status-save offer now sits beside Save workspace: `#ws-save-status` appears only while the bridge is dirty and saves through the bridge (`exportStatus` + `markExported`, never a claim the file reached disk). After a workspace file is opened, the page offers "Open paired status file (optional)"; a refused file changes nothing. Replacing the workspace (New or Open) with unsaved status changes warns once and only the second choice discards.
- The cross-period re-post scan flows into the inbox (`itemsFromRepost`, source `repost_scan`): every client's possible duplicates appear as estimate-only items that name the period labels, with the exact repeated amount in the item's own title only. The amount field is always null so no inbox total can pick the figure up (REPOST_NOTE holds); ambiguous matches carry no figure of any kind; periods the scan cannot compare (retention-pruned, legacy, edited) are listed with their reason; a scan failure is listed and never takes the inbox down. An overdue/urgency flag was considered and rejected: this module bans urgency machinery by design, and the person's own follow-up dates stay display-only.

## Not done
- Not added as a tab to office.html (stand-alone `attention.html`, like portfolio.html; the workspace page links to it from the hosted inbox).
- Status events are not stored in the `.sfaws` workspace file; the two files are paired by the user's choice.
- No adapter from the month-close or fee-timeline lanes.
- Bulk is ask-client only.

## Workspace host interface (architect follow-up)

`createStatusBridge({events, onChange})` in `web/office/attention-status.js` owns a validated, in-memory copy of single-user case events. Methods:
- `isDirty()`: true if an event is not in the last acknowledged export or an imported file.
- `exportStatus()`: JSON string, no download side effect and does not clear dirty.
- `importStatus(bytes)`: JSON string or UTF-8 Uint8Array, validates atomically, merges, returns `{added, duplicates}`. It never erases local changes.
- `setEvents(events)` / `getEvents()`: validated replacement / defensive copy. Call setEvents after each inbox action.
- `markExported(text)`: acknowledge the exact export after handing it to the browser's download flow, not proof that it reached disk.
- `onChange({isDirty, events})`: callback when events or dirty state change. Refresh the screen and update the save offer there.

The workspace modules were not edited. Integrator hook (10 lines; host provides the named UI elements, `download`, and `refreshInbox`):

```js
const inbox = createStatusBridge({ events, onChange: ({isDirty}) => { saveStatus.hidden = !isDirty; refreshInbox(inbox.getEvents()); } });
saveStatus.textContent = 'Save status file'; // place beside Save workspace
saveStatus.onclick = () => {
  const text = inbox.exportStatus(); download('sfa-inbox-status.json', text); inbox.markExported(text);
};
workspaceSaved = () => { saveStatus.hidden = !inbox.isDirty(); }; // offer, do not force or silently export
workspaceReopened = () => { openStatus.hidden = false; }; // label: Open paired status file (optional)
openStatus.onchange = async () => {
  try { const file = openStatus.files[0]; if (file) { inbox.importStatus(new Uint8Array(await file.arrayBuffer())); refreshInbox(inbox.getEvents()); } } catch (err) { showStatusError(err); }
};
```

The two files are paired by the user's choice, not an automatic file association. No team state, workspace embedding or storage is added. The host must call `inbox.setEvents(nextEvents)` after recording a case action. The inbox empty state explains that triage states and notes live in the status file, not the workspace.

## Wave 5: Amazon-invoicer watch (2026-12-03)

Source: seller-problem corpus v1.0 (docs/research/seller-problems.json; snippet-only sources, so entries are signals, not proof). SP-040 (VCS invoices with a wrong address, Amazon acknowledged, unfixed) is the class; SP-014's residual gap is the mechanism ("nothing tells the seller an outage is happening until they pull a report").

- New item source `amazon_invoicer` (src/office/amazon-invoicer.js + itemsFromAmazonInvoicer). A VIDR file can now join a period import; the watch reads only Amazon's own report.
- What raises an item: `InvoiceRejected` (Amazon's own status, reason quoted verbatim), and a wait (`InvoicePending`/`InvoiceProcessing`) that persists into a later imported period (same shipment key in two reports; no clock, no deadline wording, nothing called overdue).
- What never happens: no amount (nothing to claim from Amazon's document), never a seller error, unrecognised statuses counted as not checked, one shipment = one item.
- What cannot be told is stated openly (CANNOT_TELL_ADDRESS): the VIDR holds no printed-invoice content, so a wrong address ON Amazon's own invoice cannot be checked from it. SP-040's address mismatch needs the invoice PDF, which no flow ingests today.
