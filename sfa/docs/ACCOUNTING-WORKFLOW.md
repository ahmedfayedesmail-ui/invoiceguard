# Accounting-office workflow (design spec)

Status: design only, team 3, round 4. Nothing here is built. `sfa/src` is untouched. Everything below is a proposal until the integration lead accepts it; where it conflicts with `SECURITY.md` or `ARCHITECTURE-V2.md` the conflict is named in section 2 and left as a decision, not resolved by this document.

Evidence class of every number in this file: **design** or **synthetic simulation**. No real office, seller or file was used and no time saving is claimed (see section 9 and `ACCOUNTING-TASK-SCRIPT.md`).

## 1. Who this is for and what they do

An accounting office (gestoria, asesoria) that manages 20 to 200 Amazon seller clients. Per client and per settlement period the office wants to know: which fee findings are arithmetic on the client's own rows (claimable), which need a person's decision (needs review), which are estimates that need a loaded table. Then it wants to work the biggest items first, across all clients, show a reviewer what was decided and why, and hand the client or Amazon a package that someone else can check.

What the tool does not become: it does not tell the office that Amazon owes money, it does not file anything, and it does not hold client data anywhere but the user's own machine.

## 2. Hard constraint: storage, and the conflict it creates

The page runs in the browser, offline, with CSP `connect-src 'none'`, so nothing leaves the machine. But `SECURITY.md` T2 and test S2.2 currently say: no localStorage, sessionStorage, cookie, IndexedDB, Cache or service worker, results live in memory. A multi-client office cannot re-load 50 clients every morning. So storage needs a decision. Three modes, in order of preference:

| Mode | What | Fits T2 / S2.2 as written | Cost |
|---|---|---|---|
| **A. Workspace file (default, proposed)** | The office saves a `.sfaws` file (a store-only ZIP, reusing `report/zip.js`) with the browser's normal download, and re-opens it with a file picker. The page itself keeps nothing between sessions. | Yes, unchanged. | Office must keep the file and save after changes. Unsaved-changes banner and a "last saved" line are mandatory. |
| **B. Write-back handle (optional add-on)** | Chromium's File System Access API lets the page re-save to the same file after the user picks it once. No network, no browser-managed store. | Needs a security review: it is not in T2's list, but it is persistent write access. Off unless the reviewer accepts it. | Chromium only. Fallback is mode A. |
| **C. IndexedDB (not proposed)** | Silent local persistence. | **No.** Would require amending T2 and S2.2 and a new threat row (shared profile, disk residue). | Convenience only. Recommend not doing it. |

Rule for all modes: the workspace file is client confidential data. The page states that at save time, offers no cloud or share control, and the file name is never read for logic (matches the existing "never the file name" rule in detection).

A workspace file is not encrypted in this design. Encryption needs a passphrase scheme (Web Crypto is available offline) and is listed as an open decision (section 10), not assumed.

### 2.1 Workspace file layout (store-only ZIP, lazy)

```
MANIFEST.json                 format 'sfa-workspace.v1', tool version, rulePack versions index, created, savedAt, per-entry SHA-256
workspace.json                office label, settings, client index (id, label, latest period, money-by-state summary per currency)
clients/<cid>/client.json     client label, currencies seen, notes, status override
clients/<cid>/periods/<pid>.json   period summary + AuditReport snapshot (findings with refs, health, totals)
clients/<cid>/excerpts/<pid>.json  cited source lines only, verbatim, keyed by (fileSha256,line)
clients/<cid>/decisions.jsonl      append-only decision events (section 4.4)
clients/<cid>/signoffs.jsonl       sign-off events (section 4.6)
log.jsonl                     workspace-level hash-chained audit log (section 4.7)
```

Why a ZIP of small entries: opening a workspace reads only `MANIFEST.json`, `workspace.json` and the client index, so 200 clients open without parsing 200 reports. A client's entries are read on first open of that client. This is the only way to keep the page inside its declared limits (100 MB per audit input; the workspace has its own limit below).

Raw settlement files are **not** stored in the workspace by default. A snapshot keeps the audit result, the file SHA-256, byte size and line count, and the cited lines verbatim (the excerpts). Consequence, stated plainly: a package built from a workspace is **excerpt-grade** (every cited line present verbatim and hash-linked to the original file), not **full-grade** (whole files). A full-grade package needs the office to re-drop the original files; the page checks their SHA-256 against the snapshot and refuses a mismatch. This depends on the report layer accepting an excerpt-backed `SourceBook`; that dependency is open (section 10).

Declared workspace limit (to be set by measurement, not asserted here): target 200 clients, 12 periods retained in full per client, workspace file at or under 50 MB. Size model: `bytes ≈ Σ over (client, period) of (snapshot + excerpts)`. Retention rule: periods older than the last 3 keep summary and decisions only, with an explicit "snapshot pruned" marker; their findings can no longer be compared line by line. The size model and the limit are measured by the benchmark in `ACCOUNTING-TASK-SCRIPT.md` section 6 before being declared.

## 3. Information architecture

Top-level screens: Clients (home), Queue, Client (tabs: Overview, Findings, Compare, Evidence, Log), Import, Workspace (save, open, settings). Left nav shows: Clients, Queue, Import, Workspace, and a persistent footer "Local only. Nothing is uploaded. Saved: <time or NOT SAVED>".

## 4. Data model

All amounts are integer minor units plus an ISO currency. Currencies are never summed. Every record is plain JSON (structured-clone safe).

### 4.1 Workspace
`{ id, format:'sfa-workspace.v1', label, createdAt, savedAt, toolVersion, settings:{ defaultCurrency?, sortLane, retentionPeriods:3 }, clientIds[] }`

### 4.2 Client and Period
`Client { id (stable random, never derived from a name), label, currencies[], tags[], notes, officeStatus:'active'|'paused'|'archived' }`
`Period { id, clientId, label ('2026-10' or 'Q3 2026'), settlementIds[], inputs:[{fileSha256, bytes, lines, role}], auditRunId, packVersions:[{id, reviewedOn, expiresOn}], ruleVersion }`
A client has a stable id. The page never auto-assigns an uploaded file to a client from its name or contents: the office picks the client (the settlement format carries no reliable seller identity; any such inference would be a guess). A file whose SHA-256 is already in the workspace is flagged "already imported for <client>/<period>", not silently merged.

### 4.3 AuditRun and FindingRecord
`AuditRun { id, clientId, periodId, ranAt, toolVersion, ruleVersion, report:{AuditReport schemaVersion 2 snapshot}, totalsByCurrency, reliable }`
`ruleVersion` = `toolVersion` + a hash of the ordered rule list and, for D9, the loaded pack ids with `reviewedOn`. Two runs with the same inputs and the same `ruleVersion` must give the same report (existing determinism invariant); a different `ruleVersion` is shown on every comparison so a change in a finding can be told apart from a change in the rules.

`FindingRecord` is a view over an `AuditReport` finding, never a copy with its own money:
`{ findingKey, clientId, periodId, runId, rule, sku, currency, money, claimState, reasons[], refs[], refsTotal, formula, doesNotProve, evidenceClass, disposition (derived from latest decision) }`
- `claimState` is whatever the gate wrote. The office layer never sets or changes it, and no decision turns an estimate or a held item into claimable money.
- `findingKey` is the cross-period identity: `sha256(rule | marketplace | currency | sku | normalised discriminator)`, where the discriminator is rule-specific (for example for a level-change rule, the new level; for a listing-only rule, empty). It is needed for comparison and carry-over of decisions. Which discriminators are stable enough is **unverified**: it must be validated on the synthetic multi-period corpus (a finding that "moves" because its first day moved would show as removed plus added). Until validated, comparison labels such pairs "possible same item" rather than "changed" (section 4.5).

### 4.4 Decision (office disposition, an overlay)
`Decision { id, clientId, findingKey, runId, at, by (free-text label), action:'accept'|'dismiss'|'defer'|'note'|'mark_filed_outside', reason (required for dismiss and defer), sourceRows: refs[] at decision time, ruleVersion, supersedes? }`
- Append-only. A change is a new event that supersedes the earlier one; nothing is edited or deleted.
- `disposition` shown in the UI = action of the latest non-superseded decision: `open` (none), `accepted`, `dismissed`, `deferred`, `filed_outside`.
- `accept` means "the office reviewed this and will include it in the client's package", **not** "Amazon will pay". `mark_filed_outside` is the office saying it filed elsewhere; the tool cannot verify it and labels it "reported by office".
- A decision is bound to the run it was made on. When a new run of the same period changes the finding (different money, state or refs), the decision is shown as **stale** and the item returns to the queue as open-with-history; a decision never silently carries onto changed numbers.
- `by` is a typed label. There is no login. See section 8.

### 4.5 Comparison (computed, not stored)
`compare(clientId, periodA, periodB) -> { added[], removed[], changed[], unchanged[], possibleSame[], ruleVersionChanged:boolean, packChanged:boolean, currencyChanges[] }`
- Join on `findingKey` within a currency.
- `changed` = same key, different `money` or `claimState` or `refsTotal`; each row shows both values and, for state moves, the gate reason that moved it. Money deltas per currency, never mixed.
- If `ruleVersion` differs the page shows a banner: differences may come from the rules, not the client's data.
- Items matched only by weaker criteria (same rule and SKU, different discriminator) go to `possibleSame`, never counted as changed.
- A period whose snapshot was pruned compares at summary level only, and says so.
- An `unreliable_file` or `unverified_file` period compared with a clean one shows the hold first: totals are not comparable.

### 4.6 SignOff
`SignOff { id, clientId, periodId, at, state:'draft'|'ready_for_review'|'changes_requested'|'signed_off'|'invalidated', preparedBy, reviewedBy, runId, ruleVersion, snapshotHash (SHA-256 over the period snapshot plus the decisions in force), checklist:[{id, ok, text}], note }`
State machine:
```
draft -> ready_for_review            preparer, only if the checklist has no blocker
ready_for_review -> signed_off       reviewer, snapshotHash recomputed and equal
ready_for_review -> changes_requested reviewer, note required
changes_requested -> draft
signed_off -> invalidated            automatic when snapshotHash would differ: a new run, a decision after sign-off, a pack or rule version change
invalidated -> draft
```
Checklist blockers (sign-off cannot be requested): any finding in the package still `open` and claimable or needs-review; any period state `unreliable_file` or `unverified_file`; any needs-review finding without a decision; any claim state that a gate hold (`claimHold`) still blocks and that was not marked deferred; expired rule pack used by a finding in the package. Warnings (do not block): estimates present (reminder they are outside the figure), pruned earlier periods.
`preparedBy` and `reviewedBy` are labels. The page warns when they are equal strings; it cannot make them different people. This is a four-eyes *prompt*, not a control (section 8).

### 4.7 AuditLog
Workspace-level append-only JSONL. Each entry:
`{ seq, at, actor (label), event:'import'|'run'|'decision'|'signoff'|'export'|'open'|'save'|'prune', clientId?, periodId?, findingKey?, runId?, ruleVersion, sourceRefs?:[{fileSha256,line}], detail, prevHash, hash }` with `hash = sha256(prevHash | canonical JSON of the entry without hash)`.
Each decision entry carries the source rows the decision relied on and the rule version, so "why was this accepted" is answerable from the log alone. Truth of the claim: the chain detects accidental damage and out-of-order edits. It does not stop someone who rewrites the whole chain (no signing key, no trusted time source). The page says "tamper-evident against accidents, not tamper-proof". `at` is the machine clock and is shown as such.
Log retention: never pruned. Size is tiny relative to snapshots (est. a few hundred bytes per entry; to be measured).

### 4.8 EvidencePackage (export)
A store-only ZIP built by the existing bundle machinery plus office files:
```
MANIFEST.txt                        existing: hashes of every file and every uploaded input
client-summary.md / .csv            money by state per currency, estimates separate, per-currency only
findings.csv                        accepted items: state, formula, rows, does-not-prove
evidence/<findingKey>.csv + case.txt  existing evidence-pack per finding, cited rows verbatim with roles
decisions.csv                       each decision: who (label), when, action, reason, source rows, rule version
signoff.txt                         sign-off record: states, labels, snapshotHash, ruleVersion, grade (excerpt or full)
audit-log-extract.jsonl             log entries for this client and period, with the chain hashes
README.txt                          what the package is, what it does not prove, how to re-check hashes
```
The package never includes: estimates in the claimable figure, notes marked private, other clients' data, the workspace file. Build is refused (existing `ExportIntegrityError` behaviour) if preflight finds a cited line missing or a state conflict. A package for a period whose sign-off is not `signed_off` is allowed but stamped **UNSIGNED DRAFT** on every file.

## 5. Screens as text

Legend: `[button]`, `(tab)`, `{dropdown}`, `▲▼` sort, `$$` money. Money is shown per currency; a currency switcher `{EUR | GBP | …}` selects which currency a column or sort applies to; there is never a "total" across currencies.

### S1 Clients (home)
```
Local only. Nothing is uploaded.                         Saved 14:02  [Save workspace]
Clients (52)   Search [______]   {All statuses}   {EUR}   [Add client]
 Client        Latest period  Claimable   Needs review  Estimate*   Open  Sign-off        Alerts
 ▼ C-014 Acme   2026-10        €12,480.10  €3,200.00     €900.00     9     ready_for_review  unreliable file (1)
   C-007 Bolt   2026-10        €8,011.40   €0.00         €0.00       4     signed_off
   C-031 Cato   2026-09        —           —             —           —     draft            held: no summary row
 * estimate is outside every figure to its left and is never added to them.
Sort: any money column or Open. Default: Claimable descending within the selected currency.
Rows with held periods show the hold, not a number of zero.
```
Per-client status chip is the worst state present in the latest period, in order: `unreliable_file`, `unverified_file`, needs review pending, claimable pending, clean, signed_off.

### S2 Queue (all clients, one list)
```
Queue   {EUR}   Lane: (Claimable & needs review) (Estimates) (Held)    Disposition: {Open}   Client {All}  Rule {All}   [Clear filters]
 #  Value       State         Client   Period   Rule  Reason (one sentence)                           Evidence       Decision
 1  €9,120.00   claimable     C-014    2026-10  D4    "Fee rose from level 2 to level 3 on 41 orders"  41 rows  [view]  [Accept ▾]
 2  €7,400.00   needs review  C-022    2026-10  D2    "Same fee posted twice; one line may be a reversal" 12 rows [view]  [Accept ▾]
Sorted by Value descending inside the lane. Keyboard: j/k move, Enter opens S3, a accept, d dismiss, f defer.
Lane Estimates is separate and sorted separately, with the banner: "Estimates need a table you loaded. They are not money we can point to in the client's files."
Lane Held lists items blocked by a held file; no Value column, shows the hold reason.
Footer: "Showing 1-50 of 212 open items in EUR. Items in other currencies: GBP 14 (switch currency)."
```
Value is only ever the gate's `money` for `claimable` and `needs_review`; the Estimate lane shows `extraMoney` in a different column style; a finding with no money (listing only) has no Value and sorts last. Ties break by client id, then finding key (deterministic order, so scripts and tests can assert it).

### S3 Finding detail
```
C-014 Acme  2026-10  D4  claimable  €9,120.00 EUR            [Prev] [Next in queue]
Reason:  Fee rose from level 2 to level 3 on 41 orders after 2026-10-03.
Formula: 41 orders × (€4.20 − €3.70) ... (existing finding.formula, unchanged)
Does not prove: that Amazon owes this money; that the level change was an error.
Rows (41 of 41) verbatim  file S-2026-10.tsv  sha256 ab12…   [Copy rows] [Download rows]
  line 1204 | order … | amount … | ...      role: cited
  line 880  | order … | amount … | ...      role: baseline
Rule version 0.3.1+9f2c   Packs used: none
Decision history: 2026-11-30 11:20  "J. Perez"  deferred  "waiting for client invoice"   (stale: no)
[Accept] [Dismiss…] [Defer…] [Add note]
```

### S4 Client > Overview and Findings
Overview: per period row (money by state per currency, holds, sign-off state, rule version), plus a bar of open count by lane. Findings tab: same table as S2 limited to the client with all dispositions available.

### S5 Compare
```
C-014 Acme   Compare {2026-08 ▾} with {2026-10 ▾}   (default: the two latest periods)
Rule version: both 0.3.1+9f2c     Packs unchanged.
Money by state (EUR)           2026-08     2026-10    change
 Claimable                     €10,100.00  €12,480.10  +€2,380.10
 Needs review                  €3,200.00   €3,200.00   €0.00
 Estimate*                     €400.00     €900.00     +€500.00
Added (6)  Removed (3)  Changed (5)  Unchanged (30)  Possible same item (2)
 Added     D4 SKU-77  €1,200.00 claimable  [open item]
 Changed   D2 SKU-12  €500.00 needs review -> €500.00 claimable   reason moved: "summary row now readable"
Removed items show their last decision. A removed item with decision "accepted" is flagged: "accepted but no longer appears".
```

### S6 Evidence (client) and sign-off
```
C-014 Acme  Period 2026-10   Sign-off: draft
Checklist
  [x] No finding in the package is still open
  [ ] 2 needs-review items have no decision            [go to items]
  [x] All files reconcile
  [!] Estimates present (3): reminder, they are outside the figure
Package grade: excerpt (original files not loaded)   [Load original files for a full package]
Prepared by [J. Perez____]  [Request review]
Reviewer [M. Lopez____]   [Sign off] [Request changes…]
[Build package]  (stamps UNSIGNED DRAFT unless signed off)
```

### S7 Log
Filterable by client, period, event, actor label; each row expands to its source rows and rule version; `[Verify chain]` recomputes the hashes and reports the first broken seq; `[Export extract]`.

### S8 Import
```
Add periods   Client {C-014 Acme ▾}  Period label [2026-10]
Drop files or [Choose files]   (or [Choose folder] for a batch: one sub-folder per client, you confirm each mapping below)
 file            detected as        status
 S-2026-10.tsv   settlement_v2      certain   ok    already imported? no
 x.csv           unknown            needs human review   (not run)
Batch queue: 14 clients, audits run one at a time in a worker, [Cancel]  progress per client
Limits: 100 MB per audit, 500k rows (declared limit). Over the limit: refused before reading, with the reason.
```
Folder names are suggestions the office confirms in a table. They never assign a client by themselves.

### S9 Workspace
`[Save workspace]` (shows size and "last saved"), `[Open workspace]`, `[Verify workspace]` (re-hash every entry against MANIFEST), settings (default currency, retention periods, label), and the statement: "This file contains your clients' data. It is not encrypted. Keep it as you keep client files."

### Cross-screen rules
1. Every money figure carries its state label in text, not only colour.
2. Every screen that totals anything shows the estimate separately with its asterisk line.
3. A held period never shows zero.
4. A decision is one click plus an optional reason; dismiss and defer require a reason.
5. Unsaved changes: the footer shows NOT SAVED in text, and leaving the page raises the browser's own "unsaved changes" prompt.
6. All text from files passes the existing sanitizer; client labels, notes and reasons typed by the office pass it too and are rendered via `textContent`.

## 6. Scale and performance (design targets, not results)

| Target | Value | How it will be checked |
|---|---|---|
| Clients | 20 to 200 | synthetic workspace generator (script spec section 6) |
| Open workspace with 200 clients | reads only index entries; first paint independent of total snapshot size | bench, relative: time(200) vs time(20) ratio asserted, no absolute wall-clock |
| Queue build over 200 clients | one pass over each client's open-item index (stored in `workspace.json` as a compact list), never over reports | bench |
| Memory | only the open client's snapshot is parsed; at most 3 clients' snapshots held (LRU) | bench |
| Audits in a batch | sequential in the existing worker, one input set at a time, 100 MB per audit | existing limits |
| Workspace file | at or under 50 MB at 200 clients and 12 periods, else pruning warns | size model, measured |

If any target fails on the synthetic workspace, the limit is lowered in the page and in this document, not hidden.

## 7. Honesty and safety rules specific to this layer

1. The office layer is an overlay. It never changes `claimState`, `money` or totals; it only adds dispositions, notes and sign-off.
2. The queue sorts by the gate's money only; estimates are in their own lane.
3. A decision does not assert correctness of the finding or that Amazon owes money. Package README says so.
4. Cross-period matching admits uncertainty (`possibleSame`) instead of guessing.
5. A stale decision (numbers changed under it) is visible, never carried over silently.
6. No client data is ever placed in a URL, title, console message or file name proposed by the page. Suggested download names are neutral (`sfa-package-C014-2026-10.zip` uses the opaque client id, not the label).
7. All new exports go through the existing sanitizer and formula-neutralizing CSV writer.

## 8. What this design cannot do (stated, not hidden)

- No identity. "By" fields are typed labels. A reviewer sign-off is a recorded click by someone who typed a name; it is not authentication or a legal signature.
- No tamper-proof log (section 4.7).
- No multi-user concurrency. Two people editing two copies of a workspace file produce two divergent files. v1 offers no merge; it offers "Import decisions from another workspace file" as an append-and-reconcile (listed in section 10) at most.
- No scheduled or background work. The tool does nothing unless the page is open.
- No automatic client matching, no seller identity check.
- Detection of "same finding across periods" is heuristic until validated.

## 9. Validation levels (kept separate)

| Level | What it is here | Status |
|---|---|---|
| 1 Unit/contract | data model validators, state machine, hash chain, compare join, queue order | not written |
| 2 Synthetic simulation | seeded multi-client, multi-period workspaces; the task-count study; size and memory benchmarks | study script exists (`tools/study/task-study.mjs`); workspace generator and benches not written |
| 3 Real-file / real-office | an actual office doing actual work | **not started, not claimed.** Needs authorised data and consenting users. |
| 4 Commercial | will an office pay or switch | **no evidence of any kind.** |

Statements this spec allows itself: "the design lets an office do task X in N actions in a scripted model". Statements it forbids: any minutes saved, any percentage saved, any "offices prefer".

## 10. Open decisions and dependencies (for the integration lead)

1. Storage mode: confirm mode A as default; decide whether mode B is allowed; reject C unless the owner amends `SECURITY.md` T2 and S2.2.
2. Encryption of the workspace file (passphrase, Web Crypto, lost-passphrase = lost data): yes or no.
3. Excerpt-backed `SourceBook` in `report/sources.js` so a package can be built from excerpts (grade "excerpt").
4. Cross-period `findingKey` discriminators per rule D1 to D9, validated on a multi-period synthetic corpus before any compare feature ships.
5. A `ruleVersion` field on `AuditReport` (hash of rule list and packs) if not already present.
6. Whether queue-level `Value` for `needs_review` should rank alongside `claimable` (proposed: yes, one lane, state label visible) or in a lane of its own.
7. Workspace limit and retention default, set from the benchmark.
8. Import of another office member's decisions (merge): out of v1 unless wanted.

## 11. Build order if accepted

1. Workspace file format + MANIFEST + verify (level 1 tests, hash round trip, corrupted-entry refusal).
2. Audit log + chain verify.
3. FindingRecord overlay and decisions, with stale detection.
4. Clients list and Queue (reads the compact open-item index).
5. Compare (after decision 4 above).
6. Sign-off state machine and package assembly.
7. Import batching.
8. The synthetic workspace generator and benchmarks, then the study's `--driver ui` mode.
