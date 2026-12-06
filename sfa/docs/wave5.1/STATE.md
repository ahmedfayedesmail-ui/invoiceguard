# Wave 5.1 working state (for continuity)

Head at the start of the wave: c11eec3f. Mandate: Enterprise Integration and Product Integrity, Phases 1-9, one consolidated report at the end.

## Done and committed
- Phase 1: the three gate failures resolved (see PHASE1-GATE-FAILURES.md). Session-required store with an explicit local mode, unrecognized-event reporting in the process lens, A2-S2 retired with replacement A2-S2R.

## Gold dataset run (Phase 4 first pass)
- Comparator: tools/gold-compare.mjs. On head 68256e7a: 44 fields agree, 1 differs, 1 not comparable. See GOLD-RUN.md. The disagreement (stage received 14 vs 15) and the C14 empty-reason reopen are open decisions, recorded not averaged.

## Inputs in hand
- Independent gold dataset + reference answers from the process validator: /downloads/gold-dataset-61e11d81.json, /downloads/gold-reference-eab63508.json, /downloads/gold-note-95dd567c.md. Not yet run against the lens. Reference answers are the oracle; disagreements get recorded, never averaged. Five contract-silent points (C10, C13, C14, unknown/note in skipped, replays in skipped) must be decided, written into the contract, and logged.
- Independent auth design review: /downloads/invoiceguard-w5.1-auth-design-review-eac9b612.md, 22 ranked risks (R1-R22) and 20 test families to write first, plus /downloads/auth-review-repro-89570560.mjs.

## Gate coverage on head 059b5c58 (this run)
Verified green on this head, file by file, 20 directories and 1,285 tests:
office 250, f-safety 279, e-web 102, final-review 86, server 84, g-quality 84, rn1-timeline 63, ns-safety 55, h-oversize 44, n3-client-report 43, p-verify 36, integration 36, pickb-audit-review 24, w1-real 21, oracle 20, w3-source 18, h-redteam 12, w2-unread 12, f2-verify 12, w3-review 4.
Gate-only stages on the same head, clean tree: integrity OK (342 mutations, every anchor found exactly once, every replacement differs, every mutated file parses), money-smoke 26 cases with no bad shape, golden-repro 26 cases with nothing unstable, changed or missing.
The 20 remaining directories were green on head bc1b9b97 (2,193 tests) and are re-run in full at final verification, because store.js, permissions.js and the f-safety helpers changed since.

## Gate coverage (head bc1b9b97, earlier)
Verified green: office 247, a-engine 286, attention 126, b-ingest 130, b1-chunked 55, b2-workspace 77, b7-office 61, b8-portfolio 61, c-runtime 62, c1-reader-red-team 239, c2-workspace 37, contracts 36, cr-report 17, d-report 388, h-contract-scc 28, h-deadlines 61, i-package 40, n1-timeline 28, n2-packet 86, pickb-audit 26, rv-inbox-contract 57, server 55. That is 22 of 42 directories, 2,193 passing tests.
Still to run on this head: e-web, f-safety, f2-verify, final-review, g-quality, h-oversize, h-redteam, integration, n3-client-report, ns-safety, oracle, p-verify, pickb-audit-review, rn1-timeline, w1-real, w2-unread, w3-review, w3-source, v1-root (and the three gate-only stages: integrity, money-smoke, golden-repro).
A timeout in tools/gate-fast.mjs prints FAIL with a null count. That is a timeout, not a test failure: d-report and c1-reader-red-team both showed FAIL at a 50-second limit and both pass green when given 105 seconds. Never read a timed-out row as a failing suite.

## Phase 2 built so far (test-first, 36 tests green)
- src/server/sessions.js - 32-byte tokens, hash-only storage, absolute and idle expiry, immediate revocation, duplicate-cookie refusal. 10 tests.
- src/server/registry.js - opaque userKey identity minted per user, orgFor(session) as the only source of an organization object, assertOrg failing closed. 6 tests. Plus evaluateOrg() in permissions.js: organization-scope actions have their own decision function instead of inventing a client id.
- src/server/audit.js - one entry per event, hash chain, HMAC head record, verify() refuses truncation, edit and reorder. 7 tests.
- src/server/authz.js - 21-route table with action and scope enforced at import time, default deny, session-only identity, uniform 404 for unauthorized and nonexistent clients, one audit entry per refusal. 10 tests.
- src/server/store-facade.js + graph test - the server cannot import the office store directly and every facade write demands a session-derived auth context. 3 tests.

## Phase 2 built so far, continued (49 server tests green)
- src/server/credentials.js - scrypt with per-user salt, constant-time compare, a dummy verify so an unknown user costs the same as a wrong password, and a throttle that delays instead of locking out.
- src/server/login.js - login mints a new session bound to the resolved user and organization; unknown user, wrong password and an ambiguous display name all return one identical answer; logout revokes only the presented session; no password or token reaches the audit log.
- src/server/http.js wired to async authz handlers; test/server/e2e.test.js drives the real socket: page load, login, an authorized read, a 404 for a client with no grant, logout, 401 after.

## Phase 2 built so far, continued (55 server tests green)
- src/server/storage.js - data directory created 0700 and a loose one tightened or refused, symlinked directory refused, atomic write (temp, fsync, rename) at 0600, corrupt files refused, one writer at a time through a lock file.
- src/server/bootstrap.mjs - a CLI command, never an HTTP route: creates the organization and one owner, prints a one-time password to the terminal only, stores only its scrypt hash, writes registry/credentials/audit atomically, and refuses a second run.
- registry and credential stores serialise to JSON and reload without trusting anything the shape does not require.

## Rate limiting (head 31d93541)
src/server/ratelimit.js: per-actor fixed window, wired into authz.js before the engine and before any store access. A flood gets 429 with retryAfterMs, one audit entry per window per actor carries the suppressed count, and a rate-limited request never reaches the engine or the refusal log. A limiter can only refuse. 6 tests plus P-8/P-9 through the route table; test/server is 92 passing.

## Phase 3 done (head after 87a3da6f)
The admin experience: /login (plain form, double-submit cookie for login CSRF, one uniform wrong-password answer), and server-rendered pages for the organization, people, roles, teams, clients, invitations, grants and the audit log, with sign-out. Authorization is not re-implemented: every page and post goes through authz.handle on the matching API route, so one permission decision and one audit trail. A page whose API answer is a refusal renders the same uniform not-found page, so the admin surface cannot enumerate clients or users. CSRF token bound to the session on every post; every value escaped; an invitation token is shown once and never logged; CSP is form-action 'self' with default-src 'none' and no inline script.

Visual check through a real Chrome (tools/admin-shot.mjs writes /downloads/admin*-org/users/audit.png): header, nav, org name with its ampersand escaped, client count, the people table with roles, the grant form and the audit table with its head sequence all render correctly.

One finding from that check, fixed: Chrome sends the literal `Origin: null` on a same-origin form post from these pages (confirmed with a probe page, not assumed). The admin form branch now accepts `null` and an absent Origin and refuses a real different origin; the session-bound CSRF token is the control, since a cross-origin page cannot read it. E-2 covers absent, `null`, wrong and token-less posts.

## How the app starts (npm start)
`npm start` runs src/server/serve.mjs: it loads the data directory, refuses to start if the registry, the credentials or the audit log is missing or does not verify, loads the office store from data/office-entries.json when present, and serves the app plus the admin pages on 127.0.0.1:8787. The first run is `node src/server/bootstrap.mjs --dir /tmp/sfa-data --org "Your practice"` (the bootstrap refuses a data directory inside the repository), which prints a one-time password to the terminal.

The audit head's HMAC key lives in data/audit.key (0600, written once at bootstrap, never inside the log), so the head record is checkable on every start; a missing key refuses the start. The CSRF key is per start, which is right for a token that only has to hold within one run. serve.test.js: bootstrap then start answers /login 200, /admin 401 and /api/clients 401; a truncated audit log refuses with a reason; an empty directory says how to bootstrap.

## Phase 5 started: the client page (head after f119e165)
/admin/clients/<id> shows what the last check found for that client and takes a decision from the same page. Authorization is the API's: the page calls GET /api/clients/<id> (view, client scope) and the decision posts to /api/clients/<id>/decisions (create, client scope), so a refusal is the same uniform not-found page. Amounts are shown exactly as the engine recorded them and a finding with no amount says "no amount": nothing is rounded to zero and no state is rewritten. A client with no check shows "No check has been run" rather than an empty table that could read as "nothing to report". serve.mjs reads check results from data/reports.json.

Checked in a real browser (tools/admin-shot.mjs, /downloads/admin15-client.png): three findings with their states and amounts, the decision form, and "no amount" on the unknown one.

## Phase 6, first adversarial round on the server surface (head after 7453a0d2)
Eight attacks written as tests (test/server/adv-server.test.js); three were real and are fixed:
1. Sign-out was a GET, so any page could end a session with an image tag. It is now a POST with the session's CSRF token, and the nav renders a small form.
2. A rate-limited admin page rendered as a uniform not-found page and wrote a permission refusal for every page load, so a flood grew the refusal log once per request through the page layer. It now renders a 429 page and writes no refusal; the limiter's own window entry is the record.
3. Every refused admin page wrote two refusal entries: one from authz with the actor and rule, one from the page layer with no identity. The page layer no longer records; one refusal is one entry.
The five that held: a client id with a quote, a slash, a CRLF or a traversal never reaches a page or a redirect header; two session cookies are not a session; a token in a query string or an Authorization header is not a session; prototype keys in a form body are refused; a hostile client name is escaped; an invitation token is not a session or a CSRF token.

## Phase 6, import/export adversarial (head after 50ee43d6)
An import is also a way to roll the record back: an older entry set can be internally valid, correctly chained, and still delete decisions made after it. That is now refused with the count ("this import would remove N recorded decision(s)"), recorded as import_refused with rule rollback, and every successful import records the counts before and after. IE-7/IE-8.

## Next after Phase 3
The admin experience: org, users, teams, roles, grants, invitations, audit view, all through the API that exists now.

Constraint to design against, from the safety suites rather than taste: no file the browser loads may contain a send primitive (S1.2), so the admin pages cannot use fetch/XHR from web/. They are served by the loopback server and act through ordinary form posts to same-origin routes, with the server rendering the result. That keeps the static pages' "sends nothing" guarantee intact and puts every mutation behind the same session cookie and route table the API already uses. The static office page stays as it is; the admin experience is a server-served surface. Then Phase 4 (the lens against the gold dataset with the five contract-silent points already decided), Phase 5 (integrated UX), Phase 6 (fresh adversarial round), Phase 7 (full verification and mutation on the final head), Phase 8 (honesty levels), then the consolidated report.

## f-safety inventory split (head 059b5c58)
The loopback server is Node code the page never loads, and S1.2 (no send/storage/eval primitive) and S6.2 (relative imports only) were scanning it, so they failed on node:crypto as soon as the server existed. helpers.js now exports browserFiles() (web/, src/, gen/ minus src/server/) and both tests scan that; new S6.2b fails if any browser file imports anything under src/server or a page references server code. The guarantee is unchanged for what the browser loads, and the server cannot leak into the page silently.

## Gate runner
- tools/gate-fast.mjs runs each test directory with a per-directory timeout and writes one log per directory. Verified on contracts (36/0), office (247/0), c2-workspace (37/0), cr-report (17/0). Concurrency defaults to 1: at concurrency 8 the contracts suite reported 2 false failures, so the runner must not be used with parallel files.
- The new test/server directory is now in tools/gate-floor.json (minPass 55), and the office floor was raised from 115 to 247 to match what the suite actually contains.

## Phase 2 built so far, continued (65 server tests green)
- src/server/admin.js - guarded administration: the actor is the session's userKey, every function checks the actor's own organization authority, custom roles are bounded by their creator (subset of actions, lower rank, no assign or self_approve unless held), the last organization owner cannot be revoked, and every change or refusal writes exactly one audit entry.
- src/server/store-service.js - the single writer: read, authorize, mutate, persist and swap inside one queued section with no await in it, so parallel writes cannot lose an entry, a revocation that lands first is seen, and a refusal is persisted instead of thrown away.

## Phase 2 built so far, continued (71 server tests green)
- src/server/invites.js - 32-byte tokens stored only as hashes, 24h expiry, single use consumed atomically, role and organization fixed at creation, the inviter's authority re-checked at redemption, and one identical answer for unknown, expired, revoked and used tokens.

## Attribution rule for the docs
- The Wave 5.1 mandate (the client's own message) is the authority for requirements. The independent auth review is reviewer advice: useful, adopted where I agree, and labelled as a recommendation rather than as a client instruction. Where a reviewer recommendation is declined, the reason goes in the report.

## Phase 2 plan, shaped by the review
1. R1 session identity: session holds {userKey, orgId}; one session-keyed orgFor(); engine takes orgId from the session, never from the request.
2. R2 structural split: server imports only a facade whose write functions require auth as the first argument; the no-auth functions move to a local module the server never imports; import-graph test enforces it.
3. R3 one entry per refusal (reverses the Wave 5 round-3 collapse; record why), rate limit before the log.
4. R4 head record with HMAC, drop resealLast, refuse to start on truncation.
5. R5 import is permission-gated and never trusts uploaded log/decisions/sign-offs; export is permission-gated per client.
6. R6-R18: data dir 0700/0600 with atomic writes and a lock file, bootstrap as a CLI command not an endpoint, Host and Origin allowlists, login throttling with scrypt, session lifecycle, single-writer critical section with authorization inside it, guarded admin functions and custom-role limits, uniform 404 for unauthorized and nonexistent clients, cross-client filtering before aggregation, static allowlist, strict request parsing.
7. Write the review's 20 test families first, then implement to green.

## Phases 3-9
3 Admin experience over the authenticated API (users, invites, teams, clients, assignments, custom roles, permission edits, revocations, activity log), tested with two users and two organizations.
4 Process lens validation against the gold dataset, then the intelligence additions the mandate allows (variant comparison, performance, history, bottlenecks, conformance only with a trusted reference model).
5 Integrated UX: one navigation and consistent states across dashboard, lens, settlement check, attention inbox, reports, client/org/user/permission management; desktop and mobile screenshots.
6 Fresh adversarial rounds on auth, sessions, tenants, exports, approval bypass, revocation, concurrency, audit integrity.
7 Full verification: exact head and tree, complete inventory, retirements with justifications, mutation on the final head, security, performance, visual, reproducible commands, verified bundle.
8 Levels per component: Built / Integrated / Tested / Security Verified / User Validated / Commercially Validated, never mixed.
9 Execution rules: local only, no push/merge/deploy/main/PR #7, no real data, no external contact, no paid services.

## Gate status on the Phase 1 head
Verified green: office 247/0, b7-office 61/0, b8-portfolio 61/0, n2-packet 86/0, pickb-audit 26/0, a-engine 286/0, attention 126/0, b-ingest 130/0, b1-chunked 55/0, contracts 36/0.
Not yet run on this head: b2-workspace, c-runtime, c1-reader-red-team, c2-workspace, cr-report, d-report, e-web, f-safety, f2-verify, final-review, g-quality, h-contract-scc, h-deadlines, h-oversize, h-redteam, i-package, integration, n1-timeline, n3-client-report, ns-safety, oracle, p-verify, pickb-audit-review, rn1-timeline, rv-inbox-contract, w1-real, w2-unread, w3-review, w3-source, v1-root.
They must be run before any claim of a green gate; several take more than 90 seconds each and need their own run window.

## Where the wave stands (updated at head 5e72b0bc)

Closed and verified: Phases 1, 2, 3, 4 and the first adversarial round of 6.
Phase 5's server half is done (client page at `/admin/clients/<id>`); its static half is now written down in SURFACES.md rather than built, because the static page must keep making no request of any kind.

Code is frozen at **51902741** for independent review. Everything after it is documentation only (REVIEW-HANDOFF, PHASE7-PLAN, SURFACES): `git diff --stat 51902741..HEAD` shows three docs and no source. The reviewers' bundle is `/downloads/tip-pvr-freeze.bundle`, sha256 `8ea95d847e489fa9dac2b02acd01fe63f17570ab7a9957846c829d84ea167bc3`.

Spawned by the parent at 20:15: security reviewer `agent-01M8YHWHR8F2PPF2PX75NYWZHC`, UX/accessibility reviewer `agent-01M8YHWK1FNEYEJVCZ0BMNDYE0`, plus the original auth reviewer re-attacking its 22 risks.

Rule while they work: no server code changes. Fixes land only against a reviewer's finding, each with a test that fails first, and each fix gets its own commit so the reviewer can see exactly what moved.

Next, in order: fix incoming findings; finish the store and audit-chain adversarial round; Phase 7 on the final head (inventory, retirements, mutation, bundle); Phase 8 levels per component; the one consolidated report.

## Fix round after the three reviews (head 682cb48e)

Every fix below has a test that failed before it and passes after, one commit each. Server suite 154/0 (floor 127 at the freeze).

Fixed, in the order the parent set:
1. crash and lock: a malformed form body, a duplicate sign-in name, a duplicate client code, an engine refusal and any handler throw now answer 4xx/500 and the server answers the next request; a stale lock whose pid is gone is taken over. (d26d018b, 07200e34, cd70df06)
2. persistence: registry, credentials, invites and audit are written after every change, atomically, and a failed write fails the request and restores memory; the office store's persist no longer swallows its error. (f545b3ea)
3. limiter before anything that writes: every route including the pre-session ones, keyed by session or by source; anonymous route refusals are summarised per window; scrypt runs off the event loop. (5a5fe49c)
4. missing routes and wiring: /api/org/grants exists; /api/invites/redeem exists and is pre-session; users.add returns a one-time token so an added person can sign in; the handlers get the reports accessor instead of `() => null`; the decision form posts the engine's finding key and the page shows who decided what. (e9327d52, 3ad08f13, 3bdfec5a)
5. org scope: a client code is unique across the server while the store is keyed by client id alone; a custom role may only carry actions its creator holds at organization scope; sign-in is not blocked by a name spray or by another organization using the same name. (5a8e543f, ea6104eb)

Still open, with the honest reason:
- the office store and the reports map are still keyed by client id alone. The uniqueness rule closes the way in today; partitioning per organization is the real fix and is not done.
- import/export still replaces the whole shared store and has no HTTP route, so it is unreachable.
- the office log inside office-entries.json has no head record, so its last line can be dropped consistently (server audit does have one).
- the static product pages are served without a session. That is a decision to state, not a bug to hide: they are the local single-person tool and send nothing.
- UX medium and low findings (mobile table scroll, jargon, focus style, skip link, success banners on every form, textarea for a reason) are not done.
- the full f-safety gate and the office suite have not been re-run on this head; both must pass before any claim, and the run that made these fixes ended first.

## Resume here (head b4652bd6, server suite 155/0)

Done this round: the whole fix list from the three reviews except the items below, plus the per-organization store partition (72f09983), the import/export contract decision (5511f9b2), the office-log-head contract decision (9e6304f3), and the first UX pass (b4652bd6).

Next, in order:
1. UX batch two: success banners after add client / team / role (redirect with a query flag and render it), form values kept on a refusal, plain labels for client code / team code / person (a select of people instead of a raw user key), and the organization start state ("Add your first client" when there are none). One commit, tests first.
2. Gates in their own windows: `node --test test/f-safety/*.test.js` (24 files, over two minutes: split by file), `node --test test/office/*.test.js`, then `node tools/gate.mjs --out /tmp/final-gate`. Nothing above "tested on the server suite" may be claimed until these pass.
3. Bundle for the head with sha256, then tell the parent so the fresh round can start.
4. Then Phase 7 (inventory, retirements, mutation on the final head), Phase 8 levels, and the one consolidated report.

Still open and stated: office log tail not anchored (CONTRACT-DECISIONS), import/export unreachable by design (CONTRACT-DECISIONS), the static pages outside the auth model (SURFACES.md), and the UX items in step 1.

## Resume point (head cdf532ff)

UX batch two is done. Gates are recorded in GATE-RUN.md: 37 suites green plus server 159, office 250, f-safety 281. Not finished: test/e-web files 25-37 (live-page rendering), and the gate's own summary line has not been produced on this head.

Next wake, in order:
1. `node --test test/e-web/*.test.js` in small groups for files 25-37 until each group finishes; add the counts to GATE-RUN.md.
2. `node tools/gate.mjs --out /tmp/final-gate` if it fits a window; if not, record that the per-suite runs are the evidence and the summary line is absent.
3. `git bundle create /downloads/tip-pvr-<head>.bundle --all`, sha256 it, verify by cloning into a temp directory and running the server suite from the clone, then tell the parent the head and the hash.
4. Then Phase 7 (inventory, retirements, mutation on the final head), Phase 8 levels, and the one consolidated report.

## Frozen for the fresh round (head fee5cbe0)

Bundle `/downloads/tip-pvr-fixround.bundle`, sha256 `433ae23bf71b52d1cf221de6ee46415720f80bbc979181d02c4003b08810cfb4`, verified by cloning and running the server suite from the clone (159/0).

Gates: see GATE-RUN.md. All suites green except that the gate's own summary line was never produced (written down as a gap, not a pass).

Rule while the reviewers work: no server code changes. Fixes land only against a finding, one commit each, test that fails first. After the round: Phase 7 (inventory, retirements, mutation on the final head), Phase 8 levels, the one consolidated report.

## Round 2 fix round closed at c7e57ba1 (security round 2 + UX round 2)

Fixed and verified, each with a test that failed first where one could be written:
- Security H1 (audit read filtered to the reader's organization), M2 (client code unique only inside its organization), M3 (a name
  used in another organization no longer blocks an invitation), M4 (one-time tokens for an existing person survive a restart),
  M5 (a refused grant leaves no orphan user), L6 (domain refusals answer 4xx with their rule, logged as request_refused),
  L7 (the client grant route checks assign on that client and forces the client scope), L8 (an anonymous source has one budget per
  route), L9 (the writer lock records the writer's start time, so a reused pid or a zombie is stale), L10 (documented limit).
- UX round 2 items 1-20 except 19 (praise, no change needed): the invitation page, restricted-user landing and nav, the recorded
  banner, the decisions table and the Decision column, hidden forms with a sentence, refusal causes with the typed values kept, the
  create-role form, plain words for keys and roles and events, amount precision and the reason for no amount, the sign-in name kept
  on a wrong password, the signed-out message and the deep-link return, an HTML 404 for a mistyped address, table regions and touch
  targets, unique field ids, and `<main>` plus 44px buttons on the office and methodology pages.

Suites on the final head: server 184, office 250, f-safety 281, e-web 102, all 0 fail. Bundle: /downloads/tip-pvr-fixround.bundle.

Next: the parent's fresh independent round 3 on a bundle of this head, then whatever it finds.

## Round 4 security (in progress)

Head `c40c3e12`. Report: `/downloads/sfa-r4-report-73c6bcfd.md`, exploits `/downloads/sfa-r4-exploits-55aef275.tgz`.

Done: C1 (`da0b6486`), H2/H3 (`e4b71e17`, repro `97c1d2e0`), H1 part (`8d511bbc`), M6 (`aa4237ef`), the commit unit with journal
(`297ce889`), one commit per operation plus the kill matrix as a test (`551df319`), M1 (`95086ce7`), M3 (`720358a5`), M2 and M4
(`ec31e860`), M5 invitations strictness (`c40c3e12`). Server suite 220/0. Kill matrix (adapted to the new design): 16 kill points,
0 restart failures, 0 divergences; KM-1 runs six of them with the suite.

Closed after the block above (head ecd8c0a1, server suite 236/0, mutation integrity 360 OK):

- M5 rest (`consistency.test.js`, `src/server/consistency.js`): startup refuses a registry whose people were removed, an emptied
  credentials file, an organization with no organization owner, a grant naming a person or role that does not exist, and a credential
  for a person the registry does not hold. Every organization's decision record is read at start, so a corrupt one names its file
  instead of answering 500 on first request. A person with no password and no live invitation is reported at start and does not stop
  the server, because the app is where they are re-invited.
- L1 (`7a1a4b08`): the store-import check walks every .js/.mjs under src/server, every import shape, and resolves paths; serve.mjs
  builds its store through the facade (newStore). G-1b proves the scanner catches .mjs, double quotes, subdirectories and import().
- L2 (`d2020c28`): per-request state in the page layer through AsyncLocalStorage.
- L3 (`3543c586`): readBodyCapped stops reading at the limit; 413 goes out while the body is still open.
- L4 (`d96efceb`): sessions are swept on mint, at most once a minute.
- L5 (`5cdacb9a`): a filesystem write failure answers 503 storage_unavailable and the minted session is revoked; POST
  /api/org/invites/revoke exists.
- L6 (`ecd8c0a1`): the sign-in CSRF token must be one this server issued and still remembers, so another local app cannot plant it.

UX round 3 closed since the bundle (head 892cc8e2, server suite 239/0, g-quality journeys 9/0):
- 14 (`777033c4`): a banner is shown only when the record holds what the address says (decision for that finding key, client, team,
  person).
- 10, 15, 16, 17, 18, 19 (`e8ebb86c`): header says who is signed in with which roles; the current nav item has a visible style; admin
  times are local and name the zone; amounts keep every digit the record has and are grouped (two places kept where the record has at
  most two); th scope and table captions; taller link targets; a not-found page for a signed-in person keeps the nav and says "Not
  available for your role, or it does not exist". UX-PRESENT-1 fails on the previous head.
- 9 (`892cc8e2`): a refused sign-in says why in words (wrong name or password, or too many attempts).

Round 5 security (bundle 96161f31, report read): HIGH fixed at `03b4f921`. A commit whose state write failed left its journal
entry and marker on disk; a later commit succeeded and the next start replayed the leftover entry over the newer state, so an
acknowledged 201 write was lost. The commit now removes its own journal files on failure, and the committed state carries its
sequence so replay applies an entry only when it is newer than the state on disk (integrity is checked before that fence, so a
damaged entry still refuses the start). J-6 fails on the previous head with the reviewer's symptom. J-3/J-4/SV-JOURNAL fixtures used
made-up low sequences and now derive theirs from the state's own.

Still open:

0. Round 5 closed on this head: MEDIUM 1 (deleted state.json), MEDIUM 2 (deleted decision record) and LOWs 2-5 (client name
   bound, role id charset and reserved words, invitation scope shape, untracked lock file) are fixed with tests that failed first.
   The reviewer's coverage gap is closed by `test/server/matrix.test.js` (every route, every template role, two organizations with
   different client ids). LOW 1 (state.json has no integrity check) is NOT done: it is a persistence change and the parent asked to be
   told before one, so it waits on their word.
   Round 5 MEDIUM 1 fixed at the commit after this one: a deleted state.json now stops the start and names the file (the layout
   marker `layout.json`, written by the first successful commit, is what distinguishes "never committed" from "deleted"). MEDIUM 2
   is next and needs the same shape for a per-organization decision file: a marker written with the first office commit, and a refusal
   when the marker is there and the file is not. Round 5 LOWs (report `/downloads/sfa-r5-security-report-b737819b.md`): a deleted state.json or office-entries file
   starts silently empty (needs a marker and a refusal); the five LOWs; and the coverage the reviewer names as missing - cross-org
   tests with two organizations, the full role matrix on every route, the decisions/findings routes, and a mid-commit kill fuzz.
   Then UX items 6 and 11, GATE-RUN, a fresh bundle, and round 6 with that coverage in the brief.

1. UX round-3 items 6 and 11, which need a route or an API rather than presentation: pending invitations listed on the People page with
   a revoke button (the revoke route exists now, the listing does not), duplicate pending invitations for one name accepted, a
   sign-in name with a space and punctuation accepted, and teams having no way to add clients or people.
2. GATE-RUN refresh, fresh bundle for round 5. Note /downloads was cleared by a sandbox restart: the round-3 bundle and the reviewer
   reports are gone, so the fresh bundle is the only artefact and it must be produced in the same run that reports it.


## Wave 5.1 close state, head f734a663 (2026-12-04)

Round 5 findings closed, each with a test that failed first except where noted: HIGH (03b4f921 failed-commit cleanup + sequence fence), MEDIUM 1 (3a401be4 layout marker), MEDIUM 2 (fa916b2b office record marker), LOW 2/3 (6a7384aa bounds + role id charset), LOW 4 (e3e8a6df invite scope shape), LOW 5 (899fefa6 untracked lock file, data/ ignored), LOW 1 (086e34da: the committed state is signed with a key stored beside the data, limit stated in CONTRACT-DECISIONS.md, not tamper-proof). Coverage gap closed by 999f0a9d (matrix: every route x every template role x two organizations).

Round 3 UX 6 and UX 11 are in: b3f01643 (invitation names, one live invitation per name, list and revoke by short id, two new routes) and c58cd178 (People page "Waiting to join" with Take back, Teams page "Give a client"). The invites server test is a guard, not a failing-first proof; the admin UI test failed first.

Gate run on this head: every suite green. server 249, office 250, a-engine 286, attention 126, b-ingest 130, b1-chunked 55, b2-workspace 77, b7-office 61, b8-portfolio 61, c-runtime 62, c1-reader-red-team 239, c2-workspace 37, contracts 36, cr-report 17, d-report 388, e-web 102, f-safety 281, f2-verify 12, final-review 86, g-quality 131 (property 25, fuzz 6, harness+e2e 44, plus the rest), h-contract-scc 28, h-deadlines 61, h-oversize 44, h-redteam 12, i-package 40, integration 36, n1-timeline 28, n2-packet 90, n3-client-report 43, ns-safety 55, oracle 20, p-verify 36, pickb-audit 26, pickb-audit-review 24, rn1-timeline 63, rv-inbox-contract 57, w1-real 21, w2-unread 12, w3-review 4, w3-source 18, loose top-level files 80. Mutation 360 anchors OK. Numbers per suite are in GATE-RUN.md.

Two pre-existing failures were found by re-running suites that no gate run had listed, both fixed in this head: test/contracts floor (test/support unlisted since 551df319) and test/adversarial.test.js shipped-source guard failing on src/server/http.js since da0b6486 (the guard now allows node:http and node:fs under src/server/ only; narrowing stated in GATE-RUN.md).

Next: round 6 security review and a UX round on the bundle from f734a663. Mutation and gate numbers to be re-run on whatever head comes out of round 6. Final consolidated report only after a round with no critical/high, or with remaining findings honestly listed.

## Round 6 UX, batch 5 (`7c58a948`)

Done, each with a test: H1 (bootstrap data dir defaults to ~/.sfa/data, refuses a dir inside the repo; SV-R6-H1), UX M3 (invitation refused for a name that already has an account; R6-UX-M3), UX M4 (unknown client code refused on the invite form and the grant form; R6-UX-M4, A-R6-UX-M4), UX M7 (POST /api/session/password in the authz matrix + /admin/password page with a nav link; P-R6-M7, UXR6-M7). AU-8 narrowed because every admin page now links to Change password: it asserts no password field or generated password instead of the absence of the word.

Server suite 278 pass / 0 fail. f-safety 281 pass / 0 fail (run in three windows; the whole directory exceeds 110 s).

## Round 6 UX, batch 6

`23d6534a`: authz half of UX M1. A refused GET page view with a valid session is recorded once per session per page, repeats counted and not written; a refused change is still one row each. Z-10 now proves the change half, Z-R6-M1 both halves.
`2d5e9037`: view LOWs L1 (gap under a form and under a table), L2 (caption kept for screen readers, taken out of the layout; sideways hint only under 700px), L3 (empty Teams and Clients tables say so; the organization page no longer repeats the word Organization), L5 (one link colour, visited included), L9 (what rank does). Test UXR6-L.

View LOWs left, with reasons: L6 (the 404 header needs checking against the pre-session path), L7 (the engine calls itself Settlement Fee Auditor in report headers and calendar files: renaming changes client-visible output and mutation anchors, an owner decision), L8 (the redeem page needs a pre-session invitation lookup route), L10 and L11 are wording judgments left as they are.

## Still open in round 6

- H2 bounded synthetic "Run the check" on the in-repo synthetic file (authz route + api handler + client button + office write path + matrix row). Must be labelled a synthetic demo run; no real-file readiness claim.
- Authz half of UX M1: a bounced page view must not be logged as a refusal.
- Pure-view LOWs: L1 spacing, L2 captions/scroll hint, L3 empty states, L5 link colours, L6 404 header, L7 naming, L8 redeem page who-it-is-for, L9 rank explanation.
- Then: full gate in <=110 s windows, matrix, `node tools/mutate.mjs --check` on the final head, bundle + sha256, FINAL-REPORT sections 8-10.
- Not done, stated plainly: symlinked state.json note, slow-body/connection cap, registry label vs display-name collision (all "also noted, not rated" in the security report).

## H2 plan (next run), grounded pieces already checked

Goal: a bounded "Run the check" on a synthetic file, in the app, labelled as a synthetic demo run. No real-file readiness claim anywhere.

Pieces that exist:
- `gen/generate.js` exports `generate(opts)` and returns synthetic settlement + Fee Preview files plus its own fault ledger. It imports nothing from `src/`.
- Engine entry is `runAudit` from `src/engine.js` (re-exported by `src/index.js`); parsing is `parseSettlement` / `parseFeePreview` from `src/parse.js`.
- Office write path: the office modules under `src/office/` (the same store the office reminders already use); find the recording function the reminders use and go through it rather than writing files directly.
- Routes live in `src/server/authz.js` ROUTES, handlers in `src/server/api.js`, pages in `src/server/admin-ui.js`.

Steps:
1. Route `POST /api/clients/:clientId/run-check`, action `create`, scope `client`, id `run-check`, plus its row in the matrix test (the matrix test fails first when a route has no row).
2. Handler: fixed synthetic options (a seeded generate call, small: 2 SKUs, 14 days), parse, runAudit, record through the office store, answer a bounded summary (`synthetic: true`, counts, the label sentence).
3. Client page button that posts it, and a result block that says "Synthetic demo run: these files were generated by the app, not a seller's own export."
4. Tests: route row, handler run (counts non-zero, `synthetic: true`), page button present, and that no answer anywhere says or implies real-file readiness.

## Round 6 close

H2 done at `d2e2a1b2`: bounded synthetic "Run the check" on the no-check client page, route `demo.run` in the matrix, label above the counts, nothing written into the client record. Gate run recorded suite by suite in GATE-RUN.md on `d2e2a1b2`; mutation 360 anchors OK; bundle `sfa-w51-061b55e5.bundle` verified by cloning (282 server tests, 360 anchors).

Owed, not claimed: `test/g-quality/property` and `test/g-quality/fuzz` (each over a 110 s window), the gate tool's own summary line, and the round 6 security report's "also noted" three (symlinked state.json note, slow-body/connection cap, registry label vs display-name collision). Round 6 view LOWs still open: L6, L7 (owner decision), L8, L10, L11.

## Round 7 plan (UX report read; code changes held until the security round 7 report arrives)

The UX round 7 report (`sfa-r7-ux-report-c4c64c5e.md`) is on head `da673384`: 1 HIGH, 8 MEDIUM, 11 LOW. Nothing below is started; the parent holds code changes until the security report lands, then both rounds are fixed together.

H1 root address serves the old prototype: `/` must lead to the admin product (sign-in) and the prototype moves to its own path, so no real seller file is invited. Test: GET `/` answers a redirect to `/login` (or a landing page with a sign-in link) and no file input.
M1 nav per page action, not one organization-wide view (`users.list`/`roles.list`/`teams.list`/`audit.read` need manage). Test: an org-scoped accountant sees Organization and Clients only.
M2 the start sentence on Organization follows `may(session,'manage')`.
M3 one line under the invitation link: it only works on the computer the app runs on.
M4 at 390px, findings and pending invitations stack as blocks; the scroll hint moves above the table.
M5 compact header under 700px, Sign out beside Change password.
M6 the first start of a new installation prints the neutral sentence, not "restore from a backup": the restore wording only when committed state existed before.
M7 the "Taken back" banner only when the record no longer holds that invitation.
M8 role builder either surfaces sign-off and export on the client page or labels the unused powers as not used yet (sign-off and export routes exist).
LOWs: L1 plain names for role_created, demo_run, bootstrap; L2 one role wording everywhere; L3 the password-changed page renders without a session; L4 a team's Clients column shows the name; L5 the button on its own line on desktop; L6 plurals and technical details moved to a small line; L7 the organization page does not repeat its own name; L8 the audit count line; L9 `main a` padding 10px; L10 focus the name field on a refused sign-in; L11 the stale bootstrap command in this file's history line.

Also mine: round 6 L4 (the lock-out sentence) and L6 (the 404 page header and its skip link).

L7 decision from the parent: do not rename the engine now; make sure no client-visible output in the admin product names a conflicting product; record it as an open owner decision in the report.

## Round 7 UX — progress (batch 1 and 2 committed)

- `d020a216` batch 1: H1 root address leads to the admin product and the prototype no longer invites a real file; M1 the nav follows the role; M2 the start sentence follows the role; M3 the invitation says where it works; L3, L7 no client-visible engine name in the admin product.
- `ec62e537` batch 2: M6 fresh-install console line; M7 the "Taken back" banner needs an id that could be an invitation and is gone; L1 plain event names; L4 team Clients column shows names; L5 submit on its own line; L8 one count sentence; L9 44px primary action; L10 focus on the name field; round 6 L4 lock-out sentence; round 6 L6 not-found page.
- `59c6ff40` re-anchors S-11 after the second refusal path in admin.js.
- Verified at `59c6ff40`: server suite 294 pass / 0 fail; f-safety 117 + 88 + 76 pass / 0 fail (three windows); `node tools/mutate.mjs --check` 360 OK.
- Round 7 UX batch 3: M4 (stacked rows under 480px with the column name on every cell, hint above the table), M5 (compact header under 700px), L2 (one role wording everywhere), L6 (plurals, Technical details line), L11 (this file's bootstrap command). Still open: M8 (surface or label the unused client powers). L7 stays an open owner decision in FINAL-REPORT.

## Round 7 UX — closed

Batches 1-3 (`d020a216`, `ec62e537`, `1ba6a2f9`, `3409ec5d`) close the round 7 UX report except the owner decision on the engine's name (FINAL-REPORT 9a). The gate ran every suite in windows on `3409ec5d` and the whole table is in GATE-RUN.md; integrity, money-smoke, golden-repro and the server suite were re-run on the final head `f72be0d7`, which differs from `3409ec5d` by documentation only. Bundle `sfa-w51-f72be0d7.bundle`, sha256 `87d3b7cd94b72b1463959a186376a16d71de40bc91947ba38f1a993a24c7e228`.

## Round 8 UX — progress (head 3746dd15)

Fixed, each with a test that fails without it:
- H2 `71648d98`: the served pages (`/index.html`, `/workspace.html`, `/methodology.html`, the four `/office` pages) name the product InvoiceGuard in titles and headings. The engine's name inside report headers is untouched (owner decision). Test `test/e-web/product-name.test.js`.
- M3 + M1 `ca223f24`: a checkbox no longer inherits the 240px text-field width and sits beside its word in a bordered fieldset; the Roles note no longer promises a sign-off button that no page has.
- M4 `70c4c185`: the Give-someone-a-role dropdown used `r.name ?? plainRole(r.id)` and the roles API returns the id as the name for built-ins, so it offered `org_admin`. It uses the shared labeller now.
- M6 + L6 + L4 `aaffa07b`: a second invitation says the person already has one waiting instead of blaming the form; the sideways-scroll hint is hidden under 480px where rows stack; table cells and links wrap anywhere so a long reason cannot widen the page.
- L5 + L11 `955a3ce5`: giving a role and creating a role both say so; "Add a person" is a button-shaped link.
- L2 + L3 + L8 `3746dd15`: the start sentence is one link; the client code has one label on the form and after a refusal; the create-team form has a heading.

Still open in round 8: H1 (a local import step for a report file, labelled local and never sent anywhere, with tests, and the demo result shown as a list instead of a count that disappears on reload), M2 (the audit log does not say what was acted on: person, client, finding), M5 (finding rows show machine ids and rule codes D1/D4 with no description; show the title sentence, plain names for every rule, keep the id as technical details), and the remaining LOWs L1 (nav wraps with a blank line at 390px), L7 (a heading and a table caption repeat the same words), L9 (the 404 page served outside /admin is unstyled and has no header), L10 (the audit intro sentence is hard for a non-technical reader).

Mutation run: `tools/mutate-scoped.mjs` with `MUT_COPY=$HOME/mutroot/sfa` and `MUT_STATE=$HOME/mut-state2.json`. The copy needs the repo around it (`$HOME/mutroot/{src,docs,gen,tools}` symlinked, `node_modules` symlinked) or eight test files go red on unmutated code and drop out of the kill set. Baseline was 132 of 387 files green, only `test/b-ingest/vidr-parity.test.js` red. Run it on the head that ships, not on 84bb2eaa.

## Round 8 security — done (head fbca9dbf onward)

L1 sign-in `next` line break; L4 per-org numbering with no `prev`; L5 invitation rank at the scope it is for; L6 team codes follow the client rule; L7 a lost decision mirror is survivable and the refusal needs a marker with no copy anywhere; L2 a refused change is recorded once a minute per session, route and rule (this reverses the round-7 rule, named in the commit); L3 a hard request deadline and a per-source connection cap; CONTRACT-DECISIONS states that stripping `lastSeq` is enough to roll back; the `/src/server` path block compares in one case. Tests R8-L1, R8-L4, R8-L5, R8-L6, R8-L7, R8-L3, and Z-10 / Z-R6-M1 / Z-R7-F4 / R5-MED-2 changed with the intended behaviour changes, all named in their commits. Audit retention (a cap or rotation) is still open.

## Round 8 UX — what is left

H1 is the only open MEDIUM-or-above item. The plan, so the next run starts clean:

1. `src/server/http.js`: the admin UI gets the raw body for `multipart/form-data` (a size-capped buffer, the same cap the JSON path uses). A small parser returns `{ filename, text }` for the first file part; it refuses anything that is not one file part and refuses a part over the cap.
2. `src/server/admin-ui.js`: on a client page with no check, a form with `<input type="file" name="report" accept="application/json">`, `enctype="multipart/form-data"`, posting to `/admin/clients/:id/import`. The page says in one sentence that the file stays on this computer and is never sent anywhere. After a successful import, the findings table is what the person sees, and the demo result is shown as a list of findings, not a count that disappears on reload.
3. `src/server/serve.mjs`: the import writes the client's report into the same `reports.json` the server already reads, through the single writer, with an audit entry `report_imported`. This is the one place where the round-8 brief's "do not touch persistence" and H1 meet: the import is a persistence write, so it goes through the same commit path as a decision, not a second one.
4. Tests: a file that is not JSON is refused with a plain sentence; a valid report shows its findings and survives a restart; the page never claims the file was sent anywhere; the size cap refuses an oversize part.

The CSP is `default-src 'none'`, so there is no script on the page: the upload is a plain form post and the file is read on the server, which is also why the multipart path is needed rather than a FileReader.

## Round 8 close-out progress (2026-12-04)

- UX H1: report import form, route, importer and an end-to-end serve test (`f08f502c`, `05c44298`); the demo result is now a list of up to ten findings with plain rule and state wording, so it survives a reload (`5c4041a5`).
- UX LOWs: L1 header on one row (nav links were 64px tall from min-height on a content box, Sign out sat 9px low from form button margin), L7 first People table heading, L9 styled not-found page, L10 audit intro that no longer claims "with no gaps" (`0e374f48`). Verified in screenshots at 390px and 1280px (`/downloads/r8-low-m3-*.png`).
- Security L2 retention: live log capped at 5,000 entries, older ones appended to `audit-archive.jsonl`, head commits to `base` (this commit). Three mutations added (2201-2203); 363 anchors.
- Still open: the full gate in windows, the 363-mutation RUN on the final head, bundle + sha256, FINAL-REPORT/GATE-RUN updates.

### Gate progress on 85159f6e (2026-12-04, windows of <=110 s)

Green: integrity (363 anchors), money-smoke (26 cases), golden-repro (26 cases, nothing changed or unstable), test/server (324 pass, 0 fail), test/a-engine (286), test/b-ingest (130), test/c-runtime (62), test/d-report (388).

Not finished in this run: test/e-web and test/f-safety each take longer than one 110 s window as a directory (e-web exceeded 116 s in a single invocation; f-safety exceeded 112 s through the gate). They must be run per file, one file per window, with the counts summed: `for f in test/e-web/*.test.js; do node --test --no-warnings $f; done`. Nothing in this run suggested a failure; the directories simply did not finish, and a partial run is not a pass.

Still to do on the final head: the rest of the directories (attention, b1-chunked, b2-workspace, b7-office, b8-portfolio, c1-reader-red-team, c2-workspace, contracts, cr-report, f2-verify, final-review, g-quality (slow, per file), h-contract-scc, h-deadlines, h-oversize, h-redteam, i-package, integration, n1-timeline, n2-packet, n3-client-report, ns-safety, office, oracle, p-verify, pickb-audit, pickb-audit-review, rn1-timeline, rv-inbox-contract, w1-real, w2-unread, w3-review, w3-source, and the root *.test.js files), then the 363-mutation RUN in chunks, then the bundle and sha256.

### Gate windows on 85159f6e, continued (2026-12-04, 9:00-9:27)

Run per file or per directory in windows of at most ~100 s, nothing else in the sandbox at the same time. Every finished stage is green; 1,752 tests passed with 0 failures across the 108 units below. A unit is recorded only when its counts line was written, so a timeout is "not run", never a pass.

Green, exact counts: integrity 363 anchors; money-smoke 26; golden-repro 26; test/server 324; a-engine 286; b-ingest 130; c-runtime 62; d-report 388; e-web 35 of 36 files (all pass; ux-fixes.test.js exceeds one window on its own); f-safety 22 of 26 files (all pass; refusal-surface.ui.test.js exceeds one window); office, integration 36, contracts 36, oracle 20, ns-safety 55, i-package 40, w1-real 21, w2-unread 12, w3-review 4, w3-source 18, b7-office 61, b8-portfolio 61, h-redteam 12, n1-timeline 28, n3-client-report 43, pickb-audit 26, pickb-audit-review 24, rv-inbox-contract 57, p-verify 36; all nine root test files (adversarial 13, d2-d3 2, eval 4, hardening 16, regression 13, round3 10, round4 7, scenarios 13, ui 2).

Not yet run, no failure known: e-web/ux-fixes.test.js, f-safety/refusal-surface.ui.test.js, rn1-timeline, n2-packet, c1-reader-red-team, b1-chunked, b2-workspace, g-quality (slow directory, run per file as the gate does).

### Mutation run on the final head a97b4fa2 (2026-12-04, started 10:07)

Harness: `MUT_STATE=$HOME/mut-state3.json MUT_COPY=$HOME/mutroot/root/sfa node tools/mutate-scoped.mjs baseline|run <budgetSec>|report`.

The copy had to be rebuilt twice before it was trustworthy:
1. The old copy (`$HOME/mutroot/sfa`, made at 07:11) was a stale snapshot from before the H1 and LOW commits, and a stale copy silently runs the mutation against old code.
2. A plain `cp` of `sfa/` has no `.git`, and two f-safety tests (`no-personal-names`, `no-real-names`) shell out to git, so they were red on the unmutated copy and would have been dropped from the kill set. The copy is now a real worktree: `git -C ~/ig2 worktree add --detach $HOME/mutroot/root HEAD`, with `$HOME/mutroot/root/sfa/node_modules` symlinked to the real one and `MUT_COPY=$HOME/mutroot/root/sfa`. Both name tests pass in it (4 and 2 tests).

Baseline on that copy: 388/388 test files run, red: none. Every file is in the kill set; nothing is excluded for being red (the three manifest/browser exclusions inside the runner still apply and are listed by `report`).

Run started: first window caught 1 of 363, 0 survived, 362 still open. The rate is about one mutation a minute, because a surviving mutation costs a run of every non-browser test file, so the full run is a multi-hour job that continues across windows from `$HOME/mut-state3.json`. Resume with the same command; `report` prints caught / survived / weak / timeout and the ids.

Note for the final report: the head a97b4fa2 differs from 85159f6e (the head the gate table was produced on) only in this file, so the code under mutation is the code the gate measured; the gate stages that read code (integrity, smoke, golden, server) were re-run on 85159f6e and the rest of the table is per-file on the same code.
