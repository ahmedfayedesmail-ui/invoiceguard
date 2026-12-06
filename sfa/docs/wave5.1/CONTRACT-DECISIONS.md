# Process lens: decisions where the contract was silent

Two questions the independent validator flagged, decided here with reasoning. Both are rules of the contract now, not engine accidents.

## 1. Does a case reach "Received" without an observed receipt?

**Decision: no.** A stage is a count of cases that reached it through an observed event. A case whose only event is a reopen has a reopen and nothing else; the lens will not infer that it was once received, because the receipt never appears in the data. The validator's reference counts it as received (15 vs the engine's 14 in the main scenario). The reference is being generous about a step it cannot see; the engine's rule is the stricter, more honest one for a page whose whole promise is that it shows what happened rather than what probably happened.

**Consequence, recorded:** the gold run keeps this as its single disagreement (stage received, engine 14, reference 15). It is not averaged and the engine is not changed to match. If the validator's reading is preferred later, the change is one line and this note is the record of why it was not taken.

## 2. Is a reopen with an empty reason a step?

**Decision: yes, it is a real event and it is counted, and it is shown as having no reason.** The schema says a reopen must carry a reason, so a strict reader would treat the event as invalid and skip it. The validator's reference does exactly that. Two reasons to keep counting it:

- The client's Phase 1 requirement for A3-L3, as written in the Wave 5.1 mandate, is to handle events that cannot be fully read *without inflating case counts or hiding unexplained data*. That instruction comes from the mandate itself, not from any file. Dropping a reopen because its reason is empty is hiding an event that did happen: the case came back.
- The existing adversarial test ADV-L8 requires a reasonless reopen to be surfaced with an empty reason rather than dropped, and it is a protection worth keeping: a silent drop is how a case looks like it never came back.

**Consequence, recorded:** the engine reports 3 reopens in the main scenario where the reference allows 1 or 2. The difference is this case plus the reopen-only case above. The page shows the reopen with an explicit empty reason, and `limits` says how many reopenings are counted but not listed.

## The five contract-silent points, settled

1. **C10, unusable ask time:** the ask is skipped, the case exists through its resolve, and no wait is computed. Reference and engine agree.
2. **C13, reopen without a decision:** counted as a reopen and reported; it is not decided and not an open wait. Reference accepts either reading if it is reported.
3. **C14, reopen with an empty reason:** counted and shown with no reason (decision 2 above). This is the one place the engine deliberately differs from the strict reading.
4. **Unknown actions and notes in `skipped`:** they are not in `skipped`. They are counted in `unrecognized` with their action names and named in `couldNotCompute`, so a reader can see them and their count without them inflating a single stage.
5. **Replays in `skipped`:** replays are not skipped. They are counted separately and reported in `limits` as "N repeated (identical) events were counted once", because a replay is a duplicate of something that did happen, not something unreadable.

# The refusal log: uncapped, and two tests retired for it

The store kept at most 10 distinct refusals in detail and at most 3 per actor, folding the rest into one `refusal-flood` summary entry. Round 2's adversarial tests A2-S3 and A2-S4 demanded that bound, so that a hostile loop could not grow the log.

The independent auth design review ranks the opposite risk third of twenty-two: the refusal log drops refusals. Both cannot hold at once, and the newer finding wins on the user's own terms. A refusal nobody can read is a refusal nobody can answer for, and a cap on distinct refusals means whoever is refused first can silence whoever is refused later. In a page whose promise is that it shows what happened, a log that answers "someone was refused, count unknown" is the same failure as an unsafe total rounded to a safe one.

**Decision:** every distinct refusal keeps its own entry with its actor, action, rule and reason. An immediate identical repeat (same actor, client, action, rule, reason as the entry before it) is still one entry carrying a count and the last time it happened, so a loop of one refusal cannot grow the log without bound. Two different refusals are always two entries.

**Retired, with reasons and replacements:**

- **A2-S3** (bounded log under an alternating flood) - retired. Replacement **A2-S3R** asserts the honest behaviour: a user refused on two clients produces refusal entries naming both, all attributed to that user, chain intact.
- **A2-S4** (bounded log when the claimed user id varies) - retired. Replacement **A2-S4R** asserts that a refusal naming an unknown actor is recorded under that actor, not relabelled or merged.

**The limit that remains, stated:** alternating many *different* refusals grows the log by one entry each. Volume is controlled before the log, by rate limiting at the request layer, never by merging two different refusals into one. That limiter now exists (src/server/ratelimit.js, wired into authz.js before the engine): a flood gets 429, and a rate-limited request never reaches the store or the refusal log.

Round 4 corrected the sentence above: it claimed "one audit entry per window per actor carrying how many attempts it suppressed", and
that was not true. The limiter refuses only after its own budget, so the first probes of a window left no entry at all, and the count
was written once and never updated. The behaviour now matches the sentence: the first refusal in a window per source is recorded, later
ones are counted, and the count is written into the next window's entry as `suppressed`.

## Import and export are the single-user tool's, and unreachable from the server

Decision: the server does not expose import or export over HTTP in Wave 5.1. `src/server/import-export.js` exists, is gated on the `import` action and refuses to shorten the record, but no route in the route table reaches it, and it replaces the whole office store of whatever organization it is given.

Why not wire it now:
- the store is one per organization since this round, so a correct route would have to import into that organization's partition only, drop or mark the imported actors, and refuse a file whose paths name clients the organization does not hold. Doing that badly is worse than not doing it: the reviewer's reproduction showed an import from one organization wiping another's decisions and carrying a foreign user key into the log.
- the single-user static page is where import and export belong today, and there they are honest: one person, one file, nothing shared.

What this means for a claim: the server is a team surface for recording decisions and reading what a check found. It is not a way to move a record between installations. That sentence belongs in the report's "what this does not do" list, not buried.

Revisit when: import is wired behind the `import` action, scoped to the session's own organization, with a test that a file from another organization is refused and that an import cannot remove a decision the organization already had.

## The office log has a chain and no head, and that is stated rather than half-fixed

A security reviewer dropped the last decision line and its log line from `office-entries.json` and the file loaded cleanly: the office log is hash-chained, so an edited or reordered line is caught, but a chain cannot see its own tail being cut off.

Decision for this wave: state it, do not pretend it is covered. The server's own audit log has a head record signed with a key that lives outside the log, and that head is now rewritten after every change; the office log inside `office-entries.json` does not have one. So:
- deleting a decision from the middle of the office log is detected (the chain breaks);
- deleting the last decision and its log line together is not detected by the file alone.

Why not fix it in this wave: the honest fix is to anchor the office log's head in the server audit head, so the two files have to agree. That means every store write appends an audit entry carrying the office log's count and last hash, and the server refuses to start when the file and the audit log disagree. It is a real change to the write path and to startup, it needs its own tests (write, kill, drop the tail, refuse to start), and doing it in the last minutes of a fix round is how a half-verified guarantee gets shipped. It is the first item of the next round.

What the report must say: the server's audit trail is head-anchored; the office record's log is chained but not tail-anchored. A person who wants the stronger guarantee should know which file they are relying on.

## The registry and the credential store carry no integrity protection (accepted limit, round 2 L10)

`data/registry.json` and `data/credentials.json` are plain files in the data directory, written 0600 inside a 0700 directory. They
are not signed and carry no MAC, so anything that can write to that directory can add an organization owner or replace a password
hash without the server noticing. This is the same class of limit as the audit chain: the audit log detects an edit but cannot stop
one, and the hash chain is not anchored outside the process.

The boundary this accepts: an attacker with write access to the data directory already runs as the same local user as the server,
and at that point the server, its memory and its signing key are also theirs. Protecting the files would need a key the server does
not hold, which means a user-supplied passphrase or an external key store; neither is in this wave.

What the server does do: the files are written atomically (temp file, then rename), the directory is refused if it is a symlink or
too permissive, a file that does not parse is refused rather than replaced, and a startup with a missing or unverifiable registry,
credentials file or audit log fails loudly instead of bootstrapping a fresh one over the old data.

## Anonymous security events have no organization view (round 3 M3, 2026-12-03)

A refused request that names no organization (a wrong path, a rate limit on an anonymous caller, a sign-in failure for a name that
does not exist) is recorded in the audit file with actor `anonymous`. No organization's audit page shows it. That is a limit, not a
bug: the event carries nothing that ties it to one organization, and showing it to every organization would leak another
organization's activity and timing. The server log records it (`event: security`), which is where an operator sees it.

A system-level security view does not exist. Building one is a new surface with its own permission question, not a fix to this one.
A sign-in failure for a name that *does* exist is attributable, so it does carry the organizations that own that name and those
organizations' audit pages show it.

## Persistence is one commit unit (round 4 H1/H4, decided 2026-12-03)

**The problem.** One administrative change is four separate writes today: `registry.json`, `credentials.json`, `invites.json` and an
`audit.json` entry, each its own temporary file and rename, plus a per-organization `office-entries.<org>.json`. A hard kill between
any two of them leaves the files disagreeing: the round-4 reviewer's 48-point kill matrix found 27 points where the audit trail
claims an effect the state does not have, or the state has an effect nobody was told about, and `users.add` is two writes, so a kill
between them leaves a user who holds a sign-in name, has no credential and no token, and cannot be added again.

**The decision.** State and its audit entry are written as one commit.

- One state file per data directory, `state.json`, holding registry, credentials, invitations and the audit log with its head
  record. It is written by one temporary file, one fsync and one rename. The office store stays per organization (the partition is a
  security property) and its file is named in the same commit as a digest, so a reader can tell whether the store matches the state.
- The commit is a journal, not a bare file: `.journal/` receives `<seq>.json` (the new state), fsynced, then a commit marker
  `<seq>.commit`, fsynced, then the state file is renamed into place and the journal entry cleared. Startup replays: an entry with no
  marker is discarded (the change did not happen and the audit entry for it was never visible), an entry with a marker is applied
  before the server answers anything. A journal that cannot be replayed refuses the start with the file name and the reason; it is
  never silently dropped.
- The audit entry for a change is inside the committed state, so the audit trail can never claim an effect the state does not have,
  and the chain head is inside the same commit, so the head record and the entries cannot disagree.
- `users.add` becomes one guarded operation: the user, the credential placeholder and the invitation are one commit.
- Every write keeps the round-3 properties: the temporary name is unique, a failure unlinks it, the directory is fsynced, and a
  failed write leaves memory exactly as it was (deep-copied snapshot).

**Acceptance.** The reviewer's 48-point kill matrix runs as a test, and a replay test feeds a torn journal at every byte boundary:
every cut either replays to the old state or the new state, never a mix, and never a start that says nothing.

## The committed state is signed, and that is not tamper-proof (round 5 LOW 1, 2026-12-04)

`state.json` carries an HMAC-SHA256 signature computed with the audit key, and a start whose signature does not match refuses
with `STATE_SIGNATURE` instead of loading the file. What this buys: an accidental corruption, a half-written file or a partial edit
is caught at the next start rather than served. What it does not buy: the key is stored beside the data (`audit.key`, 0600), so
anyone who holds the data directory holds the key and can produce a state that verifies. This is a consistency check, not
tamper-proofing, and it is not a defence against someone with access to the data directory. A state written before this change has
no signature; it is read as before and signed by its next commit.


## The audit log joins the commit unit, and anonymous refusals are counted (round 6 M1/M2, 2026-12-04)

A change and its audit entries are one commit. Before this, the audit log was outside the snapshot a failed change restores, so an
operation that was rolled back (a write refused by the filesystem) still left `user_added: ok` and `login: ok` entries in memory,
and the next successful write committed them. The log now claims only effects that exist.

An anonymous refusal (no session, no name to answer to) is not a state change, so it does not commit the state, and repeats of the same
refusal on the same route within a minute are counted rather than appended. Two thousand unauthenticated requests used to add about
2,300 entries and grow the shared state file to 1.16 MB, slowing every write for every organization; now they add at most one entry
per route per minute and no commit at all. An attributed refusal is unchanged: one entry each, never collapsed.

What this does not buy: the log still has no retention policy of its own. Its growth is now bounded by real administrative activity
rather than by anonymous traffic, and that is the limit stated here rather than a claim that it cannot grow.


## The committed sequence lives beside the key, and a throttled name still lets its owner in (round 6 M5d/L5, 2026-12-04)

`audit.key` now carries `lastSeq`, the newest sequence this installation has committed. It is read at start: a `state.json` older than
that is refused (an older state was put back), and the replay fence uses the newer of the state file's sequence and this one, so a
leftover journal entry cannot walk the state backwards after such a swap. The limit is unchanged and stated plainly: the key file sits
beside the data, so someone who rewrites every file and the key together is not detected. This catches an accidental or partial
restore, not an attacker with the whole directory.

Sign-in throttling now verifies the password before answering 429. While a name is throttled a wrong password is still answered 429 and
a correct one signs in and clears that source-and-name pair. Before this, one local process (everything on loopback shares one source)
could keep a person out by guessing a few times a minute, and their correct password got the same refusal.

## "Has this installation ever committed" is one rule, not one file (round 7 F1/F2, 2026-12-04)

Decision: an installation counts as having committed before if **any** of these is present, and a missing, unsigned or older state then refuses the start:

- `layout.json`, the marker the first successful commit writes;
- a committed sequence in `audit.key` (`lastSeq`), which every commit updates;
- any of the four bootstrap files replaced by a tombstone.

Why: the first rule was "the layout marker exists". The marker sits in the same directory as the state, so whoever can strip the signature from `state.json` can also delete the marker, and the stripped state was then read as if it came from a build that never signed anything. The same held one step further out: deleting the state, the marker and the tombstones started the server on the bootstrap files, although `audit.key` still recorded the last change it had committed. Both are now the same question, answered from the most durable evidence rather than the most convenient file.

The pre-signing migration path is unchanged and narrow: a data directory that has never committed under this build (no `lastSeq`, no tombstone, no marker) may still hold an unsigned `state.json` from an older build, and that one is read and signed on its next commit. Once any proof exists, an unsigned state is a state whose signature was removed.

**Stated limit, unchanged and now explicit:** this detects accidents, corruption and partial edits. An actor who holds the data directory and deletes `audit.key` as well removes the last proof, and the server cannot tell that installation from a new one. Preventing that needs the key (or a monotonic counter) outside the directory, which this wave does not do. It is never called tamper-proof.

**The bar is lower than deleting the key, and the round-8 review measured it.** Deleting `audit.key` is not the minimum an attacker needs: `lastSeq` lives inside that file, so removing that one line, or putting back an older `audit.key` with no `lastSeq`, is enough to roll the installation back to an older `state.json`, or to re-sign an edited one with the key that sits beside it. The combinations the review checked and the server refused are listed in the gate notes; the ones it did not refuse are these, and they are the stated limit rather than a gap to be closed with another file: a key stored next to the data cannot prove anything about someone who can edit both. What would change it is a key, or a monotonic counter, kept outside the data directory, which this wave does not do.

## One scope normaliser, and it refuses rather than widens (round 7 F3/F6, 2026-12-04)

Decision: every path that takes a scope from a request (invitations, grants, adding a person) calls one function, `normaliseScope` in `src/server/scope.js`. A scope is `{level:'org'}` or `{level:'client', id:<code>}` and nothing else. Anything else is refused with the rule `bad-scope`; nothing is widened to the organization.

Why: the invitation path already refused a malformed scope, while the grants and users routes passed it through a function whose fallback was `{level:'org'}`. `{"level":"client"}` with no id therefore answered 201 as an organization-wide grant on two routes and 400 on the third. A fallback that grants more than was asked for is the wrong shape of mistake for a permission model.

A team code that is a prototype key (`__proto__`, `constructor`, `prototype`) is refused like any other bad code: an object keyed by it is not an ordinary key.

## The audit log keeps the newest 5,000 entries and archives the rest (round 8 security L2, 2026-12-04)

Decision: the live audit log is capped at 5,000 entries. When it passes the cap, the oldest entries are handed to `src/server/audit-archive.js`, which appends them to `audit-archive.jsonl` in the data directory, one JSON object per line, written 0600. The head record gains `base`, the number of entries that have left the front, and that number is inside the HMAC.

Why: the log had no retention, so any signed-in account could grow the shared state file without bound: the review measured about 0.5 KB per refused request, roughly 70 KB a minute from one session, and every commit rewrites that whole file for every organization. The deduplication of attributed refusals (round 8 security L2, first half) cuts the rate; the cap bounds the total.

What it does not change: nothing is deleted. The entries that leave the live log are in the archive file, appended and never rewritten, and the sequence numbers keep counting, so a reader can see that entry 4,012 came before entry 4,013 even after the front has moved. A log that lost one more entry from the front than `base` says is refused on load exactly as a log that lost entries from the end is, and a log whose archive cannot be written keeps every entry instead of dropping one. The stated limit is unchanged: an actor who can edit the data directory and holds `audit.key` can re-sign whatever they like.
