# Wave 5.1 final report (head 1037bdd4: code head 85159f6e plus test/doc commits)

Mutation run on the final head: 363 run, 359 caught, 4 survived (2 equivalent, 2 page-code and killed by a browser test, reported apart from the headline), 0 timeout. See MUTATION-RUN.md. Final gate: GATE-RUN.md.


Status: skeleton. Round 6 (security and UX) is running on the bundle from d5f589a5. Sections marked DRAFT are waiting on those reports. Nothing here is a claim until the section says what proves it.

## 1. What this wave set out to do

The mandate: Enterprise Integration and Product Integrity, Phases 1-9, one integrated team, complete one item then verify it then move to the next, real authentication, an actual admin experience, adversarial rounds, and full verification with exact head, tree, inventory and a mutation run on the final head. One consolidated report at the end.

## 2. What is built

Two surfaces that do not pretend to be one product (SURFACES.md):
- the static page: one person, one file, nothing stored, nothing sent;
- the local server: accounts, roles and grants per organization and per client, invitations, decisions with a reason and a name, an audit log, and an admin UI a person can actually use.

New in this wave and visible to a person: sign-in, invitations with a shareable link and a redeem page, a People page that shows who is waiting to join and can take an invitation back, a Teams page that can give a team a client, a Roles page, a Clients page with findings, decisions and the decisions already recorded.

## 3. Verification record

- Gate run on d5f589a5: every suite green, numbers per suite in GATE-RUN.md. Headline: server 249, office 250, f-safety 281, e-web 102, g-quality 131, d-report 388, c1-reader-red-team 239, a-engine 286; total across suites is in GATE-RUN.md rather than summed here, because a sum invites the reader to treat unlike tests as equal.
- Mutation: 360 anchors OK on d5f589a5, run from a clone of the bundle.
- Bundles, each verified by cloning and running the server suite from the clone:
  - sfa-r5-96161f31.bundle (round 5 review)
  - sfa-r5h-03b4f921.bundle, sha256 aa2f0670...c6a3 (round 5 HIGH fixed)
  - sfa-r5b-43aa50c2.bundle, sha256 ff8b6092...5496
  - sfa-w51-30e1a0af.bundle, sha256 cad0de50...a740
  - sfa-w51-d5f589a5.bundle, sha256 72029817...9cb8 (round 6 reviews this one)

## 4. Reality levels

Three levels, and a row is only at the first level if a test would fail without the thing it claims.

| surface | proven | needs review | unknown |
| --- | --- | --- | --- |
| static page sends nothing | no send or storage primitive in any file it loads, a content policy that blocks the routes, and a real-browser canary (test/f-safety/browser-egress.ui.test.js, S2.1) that fires fourteen probes at a second origin and requires zero hits | - | - |
| server authentication | sign-in, sessions, CSRF, per-route rate limits, and every route x every template role x two organizations (999f0a9d) | round 6 security | behaviour against a real multi-user deployment, which is not built |
| invitations | name rules, one live invitation per name, list without token, revoke by short id, redeem refusals write nothing | round 6 security | - |
| persistence | torn-journal tests, failed-commit cleanup with a sequence fence, markers that refuse a deleted state file and a deleted decision file, signed state | round 6 security | anything past the local single-process model: two servers on one directory is refused, not supported |
| audit log | hash chain, per-organization view, refusal entries for attributed refusals | round 6 security | anonymous unattributed refusals are in the server log only, by decision |
| admin UI | each page renders for a role that holds the action and refuses with a sentence otherwise; People, Teams, Roles, Clients, decisions | round 6 UX | keyboard and screen-reader behaviour beyond what the pages assert |
| claims engine | property tests over random scenarios, fuzz, gold comparison with disagreements recorded not averaged | the two gold disagreements (stage received 14 vs 15; the C14 empty-reason reopen) | whether the rule pack matches a real authority, which is not in this repository |
| team readiness | - | - | not claimed at any level: this is one local server for one organization's data, and nothing here is a hosted multi-tenant service |

## 5. Retired tests

Retirement is a skip with the reason in the skip text, never a deletion, and every retirement names its replacement.

| test | where | why retired | replacement |
| --- | --- | --- | --- |
| A2-S2 | test/office/adv2-store.test.js | its premise contradicts A2-P6 | A2-S2R, same file |
| A2-S3 | test/office/adv2-store.test.js | the refusal log is uncapped by decision, so a bounded-log test asserts a behaviour the product does not have | A2-S3R, which asserts a refusal on two clients names both, all attributed, chain intact |
| A2-S4 | test/office/adv2-store.test.js | same | A2-S4R, which asserts a refusal naming an unknown actor is recorded under that actor |

## 6. Findings closed

| round | finding | fix |
| --- | --- | --- |
| 5 | HIGH: a failed commit left committed journal entries that replayed over newer state | 03b4f921, failed-commit cleanup plus a sequence fence in replay |
| 5 | MEDIUM: a deleted state.json started silently empty | 3a401be4, layout.json marker, refuses |
| 5 | MEDIUM: a deleted office decision file started silently empty | fa916b2b, record marker, refuses |
| 5 | LOW 1: the committed state carried no integrity check | 086e34da, signed state; limit stated in CONTRACT-DECISIONS.md |
| 5 | LOW 2/3: unbounded client name and code; `__proto__` accepted as a role id | 6a7384aa |
| 5 | LOW 4: invitation scope read as a string | e3e8a6df |
| 5 | LOW 5: a tracked lock file under sfa/data | 899fefa6 |
| 5 | coverage: no cross-organization test, role matrix too small | 999f0a9d, every route x every template role x two organizations |
| 3 | UX 6: an invitation name accepted spaces and punctuation, two live invitations per name, no list, no revoke | b3f01643, c58cd178 |
| 3 | UX 11: no way to give a team a client from the product | c58cd178 |
| - | two failures found only by re-running suites no gate run listed: the gate floor had no entry for test/support; the shipped-source guard rejected the server's own node:http import | floor entry, and the guard narrowed to allow node:http and node:fs under src/server/ only, stated in GATE-RUN.md |

## 7. Limits stated plainly

- The signed state detects accidental corruption and partial edits. The key sits beside the data, so it does not stop someone who holds the data directory. It is never called tamper-proof.
- The audit chain detects an edit but cannot prevent one; the registry and the credential store carry no integrity protection.
- Anonymous refusals are in the server log only, and no organization's audit page shows them.
- Import and export are unreachable by design in this wave.
- Single-user local state is never described as team-ready.

## 8. Round 6 findings

Two independent reviews ran against the round 5 head. Both reports are in the record: `UX-ROUND6-REPORT-09836927.md` (4 HIGH, 9 MEDIUM, 11 LOW) and `sfa-round6-security-review-b32c5492.md` (no CRITICAL, no HIGH; 6 MEDIUM, 5 LOW, plus three notes it did not rate).

### Security, round 6

| finding | what it was | what happened |
|---|---|---|
| M1 | a change that was rolled back stayed in the audit log as a success | fixed: the audit entry is written in the same commit unit as the change, so a rollback takes both (`c2f8c836`) |
| M2 | unauthenticated requests grew the audit log without bound | fixed: anonymous refusals are summarised once per window per source, and a refused request is not committed (`c2f8c836`) |
| M3 | a crash during a commit could leave a marker that stopped the server starting, with nothing corrupted | fixed: an empty or torn commit marker is discarded on start instead of blocking it (`c7edd259`) |
| M4 | a decision could be persisted with no audit entry | fixed: the decision, the office mirror and the audit entry are one commit (`291820be`) |
| M5 | integrity checks on committed state could be bypassed by removing the check | fixed in four parts: an unsigned state is refused, the marker is HMAC-signed, removals leave tombstones, and the audit head carries a sequence anchor that a deletion cannot satisfy (`c2f8c836`, `291820be`, `0c8ec733`). The limit is unchanged and stated: the key sits beside the data, so this detects corruption and partial edits, not someone who holds the directory |
| M6 | a normal admin request answered 500 | fixed: the refusal answers 400 with its rule (`c7edd259`) |
| L1 | an empty or garbage `server.lock` blocked start for good | fixed (`c7edd259`) |
| L2 | orphan `.commit` markers stayed after a crash | fixed (`c7edd259`) |
| L3 | an unvalidated `scope` was stored and echoed | fixed: the scope is normalised before it is stored (`c7edd259`) |
| L4 | inconsistent sign-in name rules between the two paths | fixed: one rule for both (`c7edd259`) |
| L5 | the sign-in throttle could lock one name from one source without checking the password | fixed: the throttle verifies the password first, so a correct password is not refused by a wrong one's history (`0c8ec733`) |

The three notes the reviewer did not rate are still open, and section 9 says so: a symlinked `state.json` is followed, there is no slow-body or connection cap, and a registry label can collide with a display name after a restart.

### UX, round 6

Every HIGH and MEDIUM is fixed, each with a test that failed first.

| finding | what it was | what happened |
|---|---|---|
| H1 | the first-run instruction told a person to run `npm start` and that failed | fixed: the data dir defaults to `~/.sfa/data`, the exact command is printed, and a data dir inside the repo is refused (`7c58a948`) |
| H2 | a client page said "run the check first" and nothing in the app could run one | fixed as a bounded demo: the engine runs on a file the server generates itself, labelled synthetic above the counts, with nothing written into the client record (`d2e2a1b2`) |
| H3 | a custom role showed the wrong name, could not be selected, and a zero-power role was allowed | fixed (`5bee353f`) |
| H4 | recording a decision never showed the confirmation | fixed: the redirect keeps the whole finding key (`5bee353f`) |
| M1 | the audit log's header and result labels were misleading, and every bounced page view filled the log | fixed on both sides: the real newest number, one label table, "Refused" for a refused change, and a refused page view recorded once per session (`5bee353f`, `23d6534a`) |
| M2 | Teams "Give a client" gave no feedback and needed a typed code | fixed: a select of the clients not yet in the team, a saved banner, and a reason on refusal (`5bee353f`) |
| M3 | inviting a name that already had an account handed out a dead link | fixed: refused at creation, pointing at Give someone a role (`7c58a948`) |
| M4 | wrong or vague error text on the invitation and role forms | fixed: one message per cause, naming the field (`7c58a948`) |
| M5 | Take back had no confirmation, no message, and identical button names | fixed: a per-row accessible name, a confirmation step and a status banner (`5bee353f`) |
| M6 | the time was shown in two zones on neighbouring pages | fixed (`5bee353f`) |
| M7 | the bootstrap said "change it after the first sign-in" and there was no way to | fixed: `/admin/password` and `POST /api/session/password` in the route matrix, which needs the current password and signs out every session (`7c58a948`) |
| M8 | the nav showed pages a role could not open | fixed (`5bee353f`) |
| M9 | the decision form was hard to use correctly | fixed (`5bee353f`) |

Of the eleven LOWs, L1, L2, L3, L5 and L9 are fixed (`2d5e9037`). L4, L6, L7, L8, L10 and L11 are open, and section 9 says what each one is.

## 9. What is not claimed

- **The check has never read a real seller's file.** The only run inside the app is the synthetic demo: a file the server generates itself. It shows the engine runs end to end; it is not evidence that a real Amazon export parses, and nothing here says it is ready for one.
- **The signed state is not tamper-proof.** It detects accidental corruption and partial edits. The key sits beside the data.
- **The audit chain detects an edit; it cannot prevent one.** The registry and the credential store carry no integrity protection.
- **Anonymous refusals are in the server log only.** No organization's audit page shows them.
- **A symlinked `state.json` is followed.** Not fixed, and not rated by the reviewer either.
- **There is no slow-body or connection cap.** A client that sends a body slowly holds a connection for as long as it likes. Not fixed.
- **A registry label can collide with a display name after a restart.** Not fixed.
- **Import and export are unreachable by design** in this wave.
- **Single-user local state is never team-ready.** One server, one data directory, one machine.
- **Round 6 UX:** L4 (the lock-out sentence) and L6 (the 404 page) are fixed in round 7. L8 and L11 stay as they are: the invitation redeem page cannot say who a link is for without a pre-session lookup, and the remaining points are wording judgments. L7 is the open owner decision below.
- **Round 7 UX:** the HIGH (the root address served the old prototype and invited a real file) and every MEDIUM and LOW the reviewer raised are fixed except M8's second half, which is answered rather than built: the role builder now says which powers no page offers yet (Delete, Import) instead of pretending they work.
- **Two test directories have not been run in a single window on this head.** `test/g-quality/property` and `test/g-quality/fuzz` were run file by file instead, and their counts are in GATE-RUN.md. `node tools/gate.mjs` prints its summary line only after its last stage, so a full run has never finished inside one window; the per-directory table is the evidence, not the gate's own output.

## 9a. Open owner decisions

These are yours to make. Nothing below is a defect I can fix without you deciding something.

1. **The product's name.** The admin area says InvoiceGuard; the engine still calls itself "Settlement Fee Auditor" in report headers and in calendar-file text, and that is client-visible output. Round 7's instruction was not to rename the engine yet, so nothing in the admin product says a name that conflicts, and the rename itself is left to you. Renaming touches the report schema, the golden files and every stored report, so it is a decision with a cost, not a wording change.
2. **The repository's git history.** Nothing in this snapshot carries prior history. It is one commit, and no personal data, secrets or customer data are in it.

## 10. What changes for you, in one paragraph

There are now two ways to use this, and they promise different things. The page you open from a file or a plain web address still works alone: it reads your file in your own browser, keeps nothing and sends nothing anywhere, and it has no team behind it. The server you start on your own machine is the other one: it has sign-in, roles, invitations, decisions with a name and a reason, and a record that outlives a browser tab, and it promises only that your data stays on that machine and is never sent anywhere by this code. If you want nothing kept, use the page. If you want a record and other people, use the server, and know that the record keeps who did what.
