# Coordination log

Owner directive of 6 Dec 2026, 09:53, section 3. One shared record of who is doing what, on which commit, with which dependencies. Main holds the canonical copy and is the only channel between the two lanes. Every significant change enters here and the whole file goes to both lanes.

The architect also commits this into the tree at `sfa/docs/coordination.md`. Canonical copy is main's.

**Updated 09:58, Dec 6.**

---

## Capability in progress

**Capability 1, Platform Foundation and Design System.** Not complete, and the definition of done changed this morning with the owner's 09:53 directive: the whole chain must run and be connected — data in, discovery, paths and delay and rework and concentration and variants, findings, affected cases, events, evidence, financial impact where provable, action, follow-up on the effect of that action. The engine passing and the fixtures matching are explicitly not completion.

---

## Who is on what

**Architect** — `agent-01M8JWVQEKVJGG5A56ASM1PTZV`. Branch `local/integration`, commit **d1ba099**, tree clean. Archive 5,862,222 B, sha256 `cdb948621069fa2cb3533c064143929991df0b99ffca5d69744044637d68f396`, 119 contracts, 14 files. Next: coverage field (no commit yet), then the six section-6 assertions, then concentration, then the document generator.

**Design lane** — `agent-01M94Y44Y0HFJ3CS5ZVEBBZCDH`. Diffs against d1ba099 from now on, not b4fc4db. Working on accessibility primitives: `app/components/a11y.js`, the case page's table and live region, a shell diff, and a CDP accessibility harness. Also doing the adversarial review of the two engine candidates.

---

## Files and components

Architect: `web/app/` shell, router, `model/sentences.js`, `model/finding.js`, `model/rules.js`, `pages/case.js`, `pages/findings.js`, `src/process/variants.js`, `src/process/analysis.js`, `sfa/docs/coordination.md`, `sfa/docs/reuse/REGISTER.md`.
Design lane: `app/components/a11y.js` (new), `app/pages/case.js`, a shell patch, `a11y-audit.cjs`, `handoff/reuse-register.md`, `qa-defects.md`.

`web/app/components/shell.js` has one owner: the architect. The design lane sends patches or replacement files; the architect applies them, runs the 119 contracts, clicks the result in an archive, and reports with the design lane's name on the commit. Not both at once.

---

## Done, and what proves it

- Chain connected from data to action at d1ba099: sample data in, discovery, paths and variants, delay (median rule), rework (repeat rule), findings, affected cases, events, evidence linking each row to its rule's limit, financial impact in minor units through one formatter, next steps in the client report package.
- Case page merged with `/case`, `ctx.params` on the router, crumb "Case", drill-down end to end. Verified from archives built at the commit, never from a report, plus screenshots at 1440 and 390.
- "Examples shown" rename at `23e142d`, caption "the row shows 5 of these 900 cases", present in d1ba099.
- One sentence per finding (`statementFor`), one denominator per rule (2,268 of 5,706), one duration formatter. RU-9 asserts the median sentence and fails on the old one.
- **Defect found and fixed at `23e142d`:** the registry's population line claimed the separation rule was "applied within a variant" and the findings page printed it, while `stepWaits` pools across all variants and no variant grouping exists in the separation path. The same rule's limit line already said the per-variant form is unbuilt, so the surface contradicted itself twice on one page.
- Dead `flash()` removed from shell.js — it created a second `role="status"` live region, never called.
- Grid settled as Build on measurement: windowed with row recycling, worst frame 26.4 ms at 4x CPU throttling against a 50 ms limit, 9.7 ms build at 4x against 1,630 ms plain DOM.
- Docling clean end to end (code MIT, weights CDLA-Permissive-2.0 and Apache-2.0). marker and surya rejected on OpenRAIL-M weights and now unnecessary.

---

## In progress

Architect: coverage field (RU-8), six section-6 assertions, concentration, document generator.
Design lane: accessibility primitives and the CDP harness; adversarial review of pm4js-core and rust4pm.

---

## Dependencies and blockers

**Design lane → architect:** none blocking. It diffs against d1ba099 and reads the real files rather than a description.

**Design lane blocked on nothing, but the table-extraction comparison has no input:** the synthetic corpus has no documents at all, only tab-separated settlement and fee-preview tables. The architect builds a generator that renders fee documents from our own rows. Until then the comparison does not run, and no downloaded sample is substituted.

**Architect → main:** the four rule questions are answered. Nothing outstanding.

---

## Cross-lane discoveries

From the architect, which the design lane must know: `model/sentences.js` owns one sentence per rule and `finding.js` sets `statement = statementFor(f)`. Anything outside those files that composes a sentence or formats a duration is a second implementation and a defect waiting.

From the design lane, which the architect must know: axe-core is MPL-2.0 and pa11y is LGPL-3.0, both excluded, so accessibility checking is built rather than imported. React-only libraries cannot enter a vanilla tree. Plain DOM at 10,000 rows is 51.8 ms median at full CPU, which makes the window the only usable version rather than an optimisation to reach later.

---

## Merge and review decisions

- Copyleft never enters the product. MIT, BSD, Apache-2.0, ISC, 0BSD enter with attribution and the licence text stored beside the component. No licence means the code does not exist.
- A stratum under the 30-case floor never starts a finding and its cases are never counted as members. The finding states how many cases sit in paths too small to test and that they are not counted. Reported recall is 31/34 with the three named, never 34/34.
- Grid: Build. Acceptance for the real table is no frame above 50 ms scrolling 10,000 rows under 4x throttling, same harness, tail reported. If it cannot hold, the table does not ship at that row count and the surface says so.
- One live region per page, owned by the case page. The shell announces nothing.
- Every registry population and limit line is either generated from the code or asserted against it by a contract. Anything unbuilt says "not built", the way the concentration rule already does.
- `docs/product/RULES.md` splits into what the code actually does, with constants cited to file and line, plus a clearly marked unbuilt section that can never reach a surface. `MIN_ABOVE` moves from 2 to 3 with a before-and-after on the sample.
- rust4pm refused in the form proposed: a native Node binding is a server in disguise in a browser-local offline-first product. The only acceptable form is a WASM build in the client, unproven. pm4js-core is the better candidate because it is JavaScript, and it still needs adversarial review before a line enters the tree. Neither is integrated.
- Nothing merges to main, deploys, or touches real customer data without the owner's explicit approval. Branches and local copies are free.
