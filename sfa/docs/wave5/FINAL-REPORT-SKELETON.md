# Wave 5 — Consolidated Final Report (skeleton, evidence placeholders)

Head this report will be frozen on: **NOT FROZEN** — `99bf7717` at the time of drafting; the head is frozen only after the second independent review reports. Every `[EVIDENCE: …]` placeholder must be replaced with a real path, command, SHA or count before this report is delivered. Anything that cannot be filled stays in section 13 as a limit, in plain words, not as a blank.

Rule for the whole document: Observed Facts, Derived Findings, Predictions and Recommendations are kept apart. Built, tested and commercially proven are never mixed.

## 1. Product Value Research

InvoiceGuard reads an Amazon settlement export and answers one question an accountant actually has at month end: **did Amazon
charge this client what it should have, and can I defend the answer line by line?** It is built for the people who carry that
question: the independent accountant, the firm reviewer, the finance manager and the seller who cannot read their own payout.

The value is not "a dashboard". It is a cited finding the user can put in front of a client, and a refusal to state any number
the data cannot support. Everything else in this wave serves that: the process lens shows where the work went, and the permission
engine is what would let a firm put it in front of staff and clients without handing everyone everything.

What this section may **not** claim: no value figure is measured. The evidence is behavioural research plus the product's own
test results. `[EVIDENCE: docs/wave5/PHASE1-BEHAVIORAL-AND-COMPETITIVE.md §5.1; PHASE7-VALUE-EVALUATION.md §7.3]`

## 2. Behavioral Research

Public-web evidence only; **no accountant was interviewed and nobody was contacted** (mandate Part 13). The notes carry a
confidence label per item and call vendor-sourced numbers vendor-sourced.

What the evidence says, in the order it matters: manual entry and reconciliation still eat the day for a large share of
accountants; accuracy and rework anxiety are widespread; cost, time, privacy and switching costs are the adoption barriers, with
losing historical data the strongest brake (42% of finance decision-makers, up from 23% a year earlier); explainability is a
purchase criterion, not a nicety (71% would reject an unexplainable system even at 99% accuracy - vendor research, directional);
and firms abandon silently through setup walls rather than cancelling.

Derived: the funnel should optimise time-to-first-real-answer, and local-first ownership answers both the switching fear and the
privacy concern at once. `[EVIDENCE: research/BEHAVIORAL-WORKING-NOTES.md R-B1..R-B12; PHASE1 §1-§2, §5.1]`

## 3. Competitive Intelligence

Two groups, both studied from public pages only.

**Settlement tools** (A2X, Link My Books): they solve settlement-to-journal mapping, priced by monthly order volume ($29-$1,599
and $20-$1,375 a month respectively, vendor pricing pages, HIGH confidence). The recurring complaint is cost at low volume. Neither
is an exception-resolution product: they map payouts cleanly and do not run a per-case, evidence-cited review of what is wrong,
who must act and what came back.

**Process mining** (Celonis, Signavio, UiPath, Apromore): enterprise-priced (aggregator benchmarks $30K-$2M a year, conflicting by
an order of magnitude, so treat the number as an order of magnitude only) and specialist-dependent. Oracle has no first-party
product (absence finding, HIGH). Their real cost is data extraction, which is exactly what we do not need for our own events.

**Fee-recovery services** are commission businesses (10-25% of recoveries) with documented trust problems: surprise minimums,
cancellation friction, commission kept when Amazon reverses. We deliberately do not chase that model.
`[EVIDENCE: research/F2-amazon-bookkeeping-competitors.md; research/F1-process-mining-platforms.md]`

## 4. Process Intelligence Architecture

The product already records the events a process engine needs: an append-only case log per client (new, asked_client,
resolved, accepted_as_is, reopen with reason, notes), a hash-chained office log of decisions and sign-offs, and stable case and
period identity. No event was invented for this wave and no new storage was added.

The engine is one pure module, `src/office/process-lens.js`. It reads those events and answers three questions in plain words:
which stages each case reached, how long the client took to come back, and what came back (reopens, with their reason). It reads
no clock (the caller supplies `generatedAt`), carries no money, and never states a number the data cannot support.

What it deliberately withholds: a median below five distinct cases with a finished wait; a stage count from events rather than
cases; a wait that a repeated ask or a replayed event would otherwise create; a date that does not exist on the calendar. Every
withheld or unreadable item is listed on the page under "what we could not compute", because silence about missing data is what
makes a dashboard untrustworthy.

What it does not do this wave: conformance against an expected model, root-cause analysis (association would be mistaken for
cause), simulation or what-if, and prediction. Each needs a validated model or a training base the product does not have.
`[EVIDENCE: PROCESS-INTELLIGENCE-ASSESSMENT.md §2.1-§2.3; 9 unit + 14 round-1 + 13 round-2 + 13 round-3 lens tests; 3 UI tests at 390 and 1280]`

## 5. Enterprise Permissions Architecture

Model: Organization -> Teams -> Users, with Clients in the organization assignable to teams. A user holds grants; a grant is a
role plus a scope (org, team or client) plus an optional deny list. Seven starting roles ship as templates, and a custom role is
just another set of actions, so nothing is hardcoded to a role name.

The evaluation rule is one function, used everywhere: default deny; a deny beats any allow in any scope that overlaps the target;
an org grant covers every client, a team grant covers its clients, a client grant covers that client; a record from another
organization or an unknown client is denied; approving your own work is denied unless a role explicitly carries self-approval.
Every decision returns `{ allowed, rule, reason }` so a refusal can be explained in words and recorded.

No escalation: granting and revoking require a named granter who holds `assign` at an overlapping scope and outranks the role;
nobody grants themselves; a restriction can be lifted only by the person who imposed it or by someone who outranks the rank they
held at the time; and the only way to create a grant without a named granter is the explicit `seedGrant` bootstrap function.

**What the report must say, in these words.** The engine had 6 high and 7 medium holes when it was first built. Three independent
review rounds then found 5 more highs and 10 mediums, then 3 more highs and 4 mediums. Every one was fixed at its cause and pinned
by a test that failed first, and the reviewers' own suites are in the tree unmodified. The engine was not sound when I first
called it green; it is sound now against everything three reviewers could find.

**And this.** `office-page.js` passes no `auth` and loads no organization, so the shipped page runs in single-user local mode. No
server, no session, no live auth path: nothing in production enforces these rules today. The engine is tested, not deployed.
`[EVIDENCE: PHASE3-PERMISSIONS-ARCHITECTURE.md; PHASE6 §6.2-§6.2c; permissions.test.js 17, adv 11, adv2 11, adv3 9]`

## 6. User Experience Design

Five principles, each traced to the behavioural evidence rather than to taste: one real cited result before any setup depth;
every number opens its evidence; plain accounting words, never mining jargon; say when there is not enough data; show nothing
that is not computed from the user's own data.

The wave adds one page, the process lens, and changes no page that already passes its contract tests. It is built mobile-first
(390 px) and checked at 1280. One sentence at the top says what the page shows and over which periods; then where the time went,
what came back, and what could not be computed. Every number links to the cases behind it. Empty and too-few-cases states carry
an action instead of a blank panel.

Two defects were found by looking at pixels rather than at the DOM, and fixed: the same fact stated twice in one panel, and a
number shown below the minimum case count. Plain local times appear in the UI; ISO strings stay in files.
`[EVIDENCE: PHASE4-UX-DESIGN.md §4.1-§4.5; process-lens-1280.png; process-lens-390.png]`

## 7. Features Implemented

**Feature 1 — Amazon-invoicer watch** (`90fe37a5`). Watches for the invoicer's own settlement rows so the audit starts from what
Amazon actually charged. Refuses to carry an amount on an item that has no verified settlement line.

**Feature 2 — process lens and its page** (`4067006b`, `16d5f0cf`). Computes, per case, where the time went, what came back and
what could not be computed. It refuses to show a median below five distinct cases with a finished wait, refuses to count a
repeated ask as a finished wait, and refuses to read a clock (the caller supplies `generatedAt`). Gate green on `16d5f0cf`:
43 stages, 3062 pass.

**Feature 3 — permission engine** (`d01be476`, then `99bf7717` and `0f34f50b` after two adversarial rounds). Deny-by-default
authorization over organizations, teams, clients and seven starting roles, with tenant isolation, escalation protection,
separation of duties and an audit trail of refusals. What it refuses to do: allow an action with no grant, allow a deny to be
outvoted, allow a user to grant themselves a role, allow an unnamed call to widen access, or allow a restriction to be lifted by
the person it restricts. Tests: 17 red-first cases plus 58 adversarial cases from two independent reviewers, kept unmodified.

## 8. Features Rejected and Why

- **Predictive process intelligence.** No honest training base, and a prediction a user acts on without a stated sufficiency floor
  is a trust risk. Rejected for this wave with the floor documented instead.
- **Simulation and what-if.** Requires a validated process model; a simulated number presented as an estimate is exactly the
  plausible-but-wrong output this product refuses.
- **Conformance checking against a generic "best practice" model.** An expected model that is not the firm's own would manufacture
  deviations. Designed, not built.
- **Root-cause analysis.** Correlation presented as cause is the fastest way to lose an accountant's trust. The lens shows
  association and says so; it never says "because".
- **Task mining of employees.** Legal exposure and a trust posture we do not want.
- **Celonis-class breadth.** Enterprise data landscapes and specialists our users do not have.
- **Commission-based recovery.** The model itself creates the trust failures documented in the competitor research.
- **A multi-tenant server and a roles UI.** Out of scope this wave and stated as such: the permission engine exists, the
  deployment does not. Claiming otherwise would be the single most misleading thing this report could do.
`[EVIDENCE: PROCESS-INTELLIGENCE-ASSESSMENT.md §2.2 verdict column; PHASE1 §4]`

## 9. Complete Test Results
- Full gate on the frozen head: 43 stages, pass/fail/todo, exact SHA and tree, chunked run paths.
- `[EVIDENCE: /tmp/g6-A..F, ledger §16.5 — re-run on the frozen head before delivery]`
- The independent reviewer's two rounds, including the 34 unmodified regression tests.
- Mutation testing: **incomplete on this head** — state exactly how many of the 342 completed, caught, survived; never present an older head's full pass as this head's.

## 10. Security Findings

Two independent reviews, both run on a bundle with no access to my reasoning, both found real holes.

- **Round 1** on `d01be476`: 6 high, 7 medium, 4 low. Highlights: the escalation check was skipped whenever `by` was falsy;
  any user could grant any role; grant ids were reused after a revoke; an organization with no id was accepted; separation of
  duties depended on grant order; `if (!auth) return store` skipped the permission check entirely; sign-off was an unguarded
  write path. `[EVIDENCE: PHASE6 §6.2]`
- **Round 2** on `99bf7717`: 5 high, 10 medium, 5 low. Highlights: the setup path was still reachable by accident through any
  options object without an exact lowercase `by` key; a deny on `assign` was bypassed by the granter check; a user could lift a
  restriction placed on themselves; stage counts counted events. `[EVIDENCE: PHASE6 §6.2b]`
- **Round 3** on `0f34f50b`: `[EVIDENCE: pending — reviewer agent-01M8XMGQHTHMXV2M0MY0YWN19Y]`
- Safety suites: f-safety 278, c1-reader-red-team 239, h-redteam 12, ns-safety 55, all green in the gate.

The honest sentence, and it goes in the report as written: **the permission engine had these holes at first, and each round of
review found more.** They were not reachable through the shipped page, because `office-page.js` passes no `auth` and loads no
organization - there is no server, no session and no auth path live, so the engine runs only in tests. That makes the holes a
latent risk for the day a server exists, not a live exposure today. Both statements belong together; neither excuses the other.

## 11. Performance Results

What is measured: the runtime budget tests (`test/c-runtime/budget.test.js`), the engine performance suite
(`test/c1-reader-red-team/engine-perf.test.js`), the oversize suite (44 tests over large inputs) and the perf-equivalence test
that the new lens path does not change existing numbers. The lens itself is a single linear pass over the events; the round-3
review's quadratic-scan finding was fixed and the shape is now one pass with per-case dedupe.

What is **not** measured, and must be said: no load test at production scale, no concurrency test, no measurement on a real
Amazon export of a full year, and no browser performance budget on a slow device. The numbers in this section are budgets that
hold on synthetic inputs of the sizes tested, not throughput claims.
`[EVIDENCE: test/c-runtime/budget.test.js; test/c1-reader-red-team/engine-perf.test.js; test/h-oversize 44 pass; test/c-runtime/perf-equivalence.test.js]`

## 12. Commercial Opportunities

All of this is **inference** from public research; no price, no willingness to pay and no retention figure has been tested with a
human, and nobody was contacted (mandate Part 13).

Who would pay: the independent accountant and the small firm, for recovered money they can defend line by line; the firm owner,
for review burden and clear ownership at close; the seller, for one number that matches the bank. What they buy on, per the
evidence: recovered money and explainability first, price second, with setup pain the top reason they abandon.

The position the evidence supports: evidence-first exception review at accountant prices (A2X and Link My Books price by monthly
order volume, $20-$1,600 a month, and their recurring complaint is cost at low volume), local-first ownership with no account and
no setup wall, a process lens computed from the user's own events with no integration project, and flat pricing without volume
cliffs. Those are hypotheses to test, not commitments; pricing is not decided in this wave.

The one claim that is not inference: a finding is traceable to its source rows, and no total is claimable without a covering Fee
Preview. `[EVIDENCE: PHASE1 §2-§3; PHASE7 §7.3]`

## 13. Remaining Risks

1. **No real data, no accountant.** Nothing here has been used on a real settlement export or by a real accountant. Every value
   claim is "tested, not proven".
2. **Permissions are tested, not deployed.** No server, no session, no org in the shipped page. A handler written as
   `auth: req.session?.auth` would turn a missing session into a full bypass; that rule belongs in the server's middleware.
3. **A stub case can appear in the case count.** A case whose only event carries an unrecognised action name still counts as a
   case (it reaches no stage, no wait and no median, and no longer inflates the undecided count). Fixing it fully would break the
   round-1 prototype-key test, so it is carried as a known risk.
4. **A2-S2 is retired.** Its premise (a user id `"acc "` beside `"acc"`) contradicts the look-alike refusal that the third reviewer
   agreed is right. The test stays in the tree, marked.
5. **Mutation coverage is incomplete on this head** (see §9). The only full pass is on an older head.
6. **No load or concurrency evidence.**
7. **Single-user local state.** The workspace is a file on one machine; it is not team-ready and must not be described as such.
8. **Accessibility** was checked by hand-written assertions and pixel inspection, not by an automated audit tool (none is
   installed here).

## 14. Evidence and Reproducible Verification

- The private InvoiceGuard repository (owner and URL deliberately not written here: this file is tracked and must not carry a personal identifier), branch `local/sfa-round5-wave`, base `5cf7eed0`, wave-4 rollback
  point `a3dda508` (verified present before any work started). All work local: nothing pushed, nothing merged, PR #7 untouched
  and still Draft.
- Frozen head and tree: `[EVIDENCE: fill from the final gate summary.json — head, tree, rulepack sha, node version, dirty=false]`
- Reproduce: `node tools/gate.mjs --only <chunk>` six times (a full pass outlives one run on this machine); `node tools/eval.mjs 300`;
  `node --test test/office/*.test.js`; `node --test test/office/adv-*.test.js test/office/adv2-*.test.js`.
- Bundles: `tip-pvr5.bundle` @ `d01be476`, `tip-pvr6.bundle` @ `99bf7717`, `tip-pvr7.bundle` @ `0f34f50b`, each verified with
  `git bundle verify` (complete history) and each with its sha256 recorded in the ledger.
- Ledger of every step, including the honest failures: `/tmp/round6-evidence-ledger.md` §15-§16.

## 15. Next Recommended Milestone

One month of real (or faithfully reconstructed) settlement data, audited end to end, with every finding checked by hand and the
process lens read by one accountant who says whether it tells them something they did not already know. In parallel, a server
with sessions and a middleware that passes `auth` on every write, so the permission engine stops being a tested library and
starts being enforcement. Only after those two: a timed manual-versus-tool close, then pricing.

The measure of success for that milestone is not "more features". It is: one accountant says the number is right, and can open
the evidence behind it.
