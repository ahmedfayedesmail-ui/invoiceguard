# InvoiceGuard - Master Backlog

Version 2, 2026-12-05 20:10. Replaces the first board. This file is the shared queue for the whole platform.

## The two lanes
- **Lane 1 (repo lane).** Has the repository and the engine, owns integration, runs the product. Builds capabilities inside the project. Cannot merge to main, cannot push, cannot deploy.
- **Lane 2 (spec lane).** No repository access and never receives private code without the owner's approval. Builds complete capabilities from a written specification and returns source, tests, documentation and the run output. Owns the quality of what it produces, not just a draft.
- Both lanes build across all six domains. Neither is a researcher for the other. Distribution exists to prevent duplicate work, not to limit either lane.
- Every capability crosses lanes the same way: a full specification (not a one-line brief) goes out, the capability comes back as a complete module with tests, Lane 1 integrates it into the product and runs the real suite, Lane 2 reviews the integration result and reports any difference between its module and the platform's behaviour.
- Review is mutual and adversarial. Agreement is not the goal; the best technical answer with evidence is.

## Work package format
Business objective · Problem · Deliverables · Acceptance criteria · Required tests · Dependencies · Integration contract · Review requirement.

## Governance, unchanged
Local only. No push, no merge to main, no deploy, no force push, no history rewrite. Synthetic data only, and synthetic data is labelled synthetic wherever a person sees it. No real customer data. No paid services. No private code or data to an outside service without the owner's explicit approval. Baseline per mandate 791a517d; note honestly that 791a517d is not reachable from the remote - the reachable base is 3f7566c, and the repo lane's head descends from it by 761 commits.

## Board

| ID | Domain | Package | Lane | State |
|----|--------|---------|------|-------|
| FIN-01 | Financial | Split settlement reconciles as one combined set | 1 | Done 5397788b |
| FIN-02 | Financial | Unresolved pair holds the file's figures | 1 | Done e52d3690 |
| FIN-03 | Financial | Fee-type analysis with provenance to the source row | 1 | In progress |
| FIN-04 | Financial | Refund and reimbursement evidence | 2 | Dispatched |
| FIN-05 | Financial | Duplicate and missing transactions with money attached | 1 | Next |
| FIN-06 | Financial | Financial anomaly analysis | 2 | Queued |
| FIN-07 | Financial | Financial decision engine | 1 | Queued |
| FIN-08 | Financial | Confidence and uncertainty carried to every figure | 2 | Queued |
| FIN-09 | Financial | Financial reporting | 1 | Queued |
| FIN-10 | Financial | Evidence provenance across the platform | 1 | Queued |
| PROC-01 | Process | Event model and variant discovery | 1 | In progress |
| PROC-02 | Process | Process maps and variants view | 1 | Queued |
| PROC-03 | Process | Bottleneck and waiting time | 1 | Blocked by PROC-01 |
| PROC-04 | Process | Rework and root cause | 1 | Blocked by PROC-01 |
| PROC-05 | Process | Conformance checking | 2 | Queued |
| PROC-06 | Process | Process performance metrics | 1 | Blocked by PROC-01 |
| ENT-01 | Enterprise | Organization and client portfolio domain model | 2 | Queued |
| ENT-02 | Enterprise | Staff, teams and permission policy | 2 | Queued |
| ENT-03 | Enterprise | Tasks, approvals and audit trail | 1 | Queued |
| ENT-04 | Enterprise | Client reporting and operational workflows | 1 | Blocked by ENT-01, ENT-03 |
| AI-01 | Intelligence | Fact versus inference separation | 2 | Queued |
| AI-02 | Intelligence | Evidence-based explanations, deterministic first | 2 | Queued |
| AUTO-01 | Automation | Alerts and task generation | 2 | Queued |
| AUTO-02 | Automation | Review workflows and follow-up logic | 2 | Queued |
| AUTO-03 | Automation | Scheduled operations, only where the architecture allows | 1 | Blocked by AUTO-01 |
| UX-01 | Experience | Full journey and navigation | 1 | Queued |
| UX-02 | Experience | Dashboard and client workspace | 1 | Blocked by UX-01 |
| UX-03 | Experience | Financial and process views | 1 | Blocked by UX-01 |
| UX-04 | Experience | Error, empty and loading states | 1 | Queued |
| UX-05 | Experience | Responsive layout, keyboard and accessibility | 1 | Queued |
| UX-06 | Experience | Onboarding | 1 | Blocked by UX-01 |
| UX-07 | Experience | Persona simulation through browser automation | 1 | Queued |
| Q-01 | Quality | Acceptance set green at one SHA | both | Continuous |
| Q-02 | Quality | Financial adversarial suite | both | Queued |
| Q-03 | Quality | Process adversarial suite | both | Queued |
| Q-04 | Quality | Security, permission bypass and tenant isolation | 1 | Blocked by ENT-02 |
| Q-05 | Quality | Performance and large files | 1 | Queued |
| Q-06 | Quality | Mutation testing across the engine | both | Continuous |
| Q-07 | Quality | The 8 pre-existing failing tests | 1 | Queued |

## Packages specified in full

### FIN-03 - Fee-type analysis with provenance to the source row
- Business objective: a person can see where every fee figure came from and challenge it.
- Problem: totals exist but no figure traces back to the lines that made it.
- Deliverables: per-fee-type totals; every figure traceable to exact source rows; a report section with the breakdown and the drill-down; held lines never inside a total.
- Acceptance: the breakdown sums to the total it came from; every figure resolves to at least one source row; a held line is excluded and the exclusion is visible.
- Tests: property test on the sum, provenance resolution test, held-line exclusion test, mutation where removing the provenance link fails a test.
- Depends: FIN-01, FIN-02.
- Integration contract: consumes the existing settlement events; adds no parser; every new client sentence passes the person-facing guard.
- Review: Lane 2 reviews the report section against the spec and reports any figure a person could not trace.

### FIN-04 - Refund and reimbursement evidence
- Business objective: find the refunds a seller never received and the refunds that were applied twice.
- Problem: refunds and reimbursements are where money disappears quietly, and the current product does not prove either side.
- Deliverables: a complete capability - detection, evidence per finding, money at stake split into confirmed and possible, plain client sentences, documentation, and a demo harness over synthetic data.
- Acceptance: a refund without a matching charge is a finding only when the order exists in the input; a reimbursement is confirmed only on two independent signals; a possible amount is never added to a confirmed total; currency mismatch is never silently netted.
- Tests: planted synthetic settlements with known answers, hostile input, property tests, mutation run.
- Depends: nothing. Full specification delivered separately as SPEC-FIN-04.
- Integration contract: pure ESM module, no dependencies, integer minor-unit amounts supplied by the caller, never parses money, never reads files, never touches the DOM.
- Review: Lane 1 integrates it into the financial view and reports every divergence.

### FIN-05 - Duplicate and missing transactions with money attached
- Business objective: the two findings sellers actually chase, each with a number and an owner action.
- Problem: detection exists in fragments with no financial impact per finding.
- Deliverables: a detector over normalized events; each finding carries amount, orders and reason; a report section; the module delivered by Lane 2 as P3 is an input, reviewed not trusted.
- Acceptance: a duplicate never contributes money to a total because its confidence caps at medium; a finding with an unknown amount shows no number; a clean log produces zero findings.
- Tests: planted ground truth, clean log, hostile input, mutation.
- Depends: nothing.
- Integration contract: same as FIN-04.
- Review: mutual, with Lane 2 challenging the integration behaviour on a multi-unit same-price order.

### FIN-08 - Confidence and uncertainty carried to every figure
- Business objective: no total can silently mix money we know with money we do not.
- Problem: states exist in places but nothing forces the report to respect them.
- Deliverables: one state per figure (counted, held, estimated), carried into every view; a render that cannot show a total containing a held line; estimated values visibly marked.
- Acceptance: final only when every dependency is present, unheld and exact; a hold on one line holds every figure containing it; an unreadable hold stops every figure from being final.
- Tests: state-machine transitions, property-based over random dependency graphs, render test, mutation.
- Depends: FIN-03.
- Integration contract: pure module plus a thin adapter in the repo.
- Review: Lane 2 reviews the adapter, not the module.

### PROC-01 - Event model and variant discovery
- Business objective: the process view stands on a real event model, so variants are discovered rather than hardcoded.
- Problem: no canonical event model exists.
- Deliverables: an event schema (case, activity, timestamp, actor, amount), a converter that reads through the existing ingest path, variant discovery, explicit synthetic labelling.
- Acceptance: schema validation; variant discovery on a synthetic log with a known number of variants; synthetic data labelled wherever a person sees it.
- Tests: schema, discovery ground truth, labelling, mutation.
- Depends: nothing. Base 3f7566c.
- Integration contract: read-only accessor added to ingest if needed, recorded as part of the item.
- Review: Lane 2 reviews the schema against the process spec and reports a field it would need and does not have.

### ENT-01 - Organization and client portfolio domain model
- Business objective: an accounting office can hold many clients without mixing them.
- Problem: there is no honest domain model for an organization, its clients and the boundary between them.
- Deliverables: a pure model - organization, client, period, ownership, isolation rules - with a written statement of what the current local architecture can and cannot enforce.
- Acceptance: no operation can cross a client boundary; every model rule is enforced in code, not in a comment; the honesty statement names what needs a backend.
- Tests: boundary property tests, adversarial attempts to cross, mutation.
- Depends: nothing.
- Integration contract: pure module; persistence stays in the repo lane.
- Review: Lane 1 checks the honesty statement against the real architecture.

### AI-01 - Fact versus inference separation
- Business objective: nothing the product says about money is a guess dressed as a fact.
- Problem: no mechanism separates what the data shows from what the product infers.
- Deliverables: a typed separation (fact, inference, recommendation) applied to every generated sentence, with the provenance of each.
- Acceptance: a sentence classified as fact must resolve to source lines; an inference without a stated basis is refused; no LLM in any financial number path.
- Tests: classification property tests, refusal tests, mutation.
- Depends: FIN-10.
- Integration contract: pure module plus a render hook.
- Review: mutual.

### UX-01 - Full journey and navigation
- Business objective: a person can go from upload to decision without being taught the system.
- Deliverables: one navigation and state model covering the journey; every step reachable; no dead ends.
- Acceptance: an end-to-end walk from upload to report and back preserves state; no button without a behaviour; no screen that contradicts another.
- Tests: end-to-end walk, visual check of every screen, keyboard path.
- Depends: nothing.
- Integration contract: in the repo lane only.
- Review: Lane 2 walks the flow from the outside and reports every place it stopped or hesitated.

### Q-07 - The 8 pre-existing failing tests
- Business objective: an honest baseline, so a fix is never confused with a pre-existing break.
- Deliverables: per-test table at base and at head, from two clean extractions, with the commit where each one broke.
- Acceptance: every one of the 8 is either fixed or named with the reason it stays; no expectation is changed to hide a real problem.
- Tests: the suite itself at both SHAs.
- Depends: nothing. Independent verification by the review lane.
- Review: the review lane measures it independently and reports any disagreement.

## Compact queue (not yet specified in full)
FIN-06 anomaly analysis - objective: find the anomalies that are not duplicates, not refunds and not fees. Acceptance: every anomaly names its rule and its lines. Depends: FIN-03.
FIN-07 decision engine - objective: turn findings into a ranked decision with the money attached. Acceptance: no recommendation without a finding behind it. Depends: FIN-03, FIN-05.
FIN-09 reporting - objective: a report a person can hand to a client. Acceptance: every figure traceable, every held line visible. Depends: FIN-03, FIN-08.
FIN-10 provenance - objective: one provenance mechanism used everywhere. Acceptance: a figure without provenance cannot render. Depends: FIN-03.
PROC-02 maps and variants view - objective: see the process, not a table. Acceptance: a variant is selectable and its cases list. Depends: PROC-01.
PROC-03 bottleneck and waiting time - objective: where time is lost. Acceptance: a planted bottleneck is found and a clean log produces none. Depends: PROC-01.
PROC-04 rework and root cause - objective: what repeats and why. Acceptance: planted rework found, clean log silent. Depends: PROC-01.
PROC-05 conformance checking - objective: does the process do what it says. Acceptance: deviation named with the case and the step. Depends: PROC-01 (spec only in Lane 2).
PROC-06 performance metrics - objective: honest process numbers. Acceptance: every metric states its denominator. Depends: PROC-01.
ENT-02 permission policy - objective: who may do what, enforced. Acceptance: an unauthorized action is refused in code and recorded. Depends: ENT-01.
ENT-03 tasks, approvals, audit - objective: work that does not get lost. Acceptance: every state change is in the audit trail with who and when. Depends: ENT-01.
ENT-04 client reporting - objective: a report per client, not per file. Acceptance: no client boundary crossed. Depends: ENT-01, ENT-03.
AI-02 explanations - objective: a sentence a person can act on, deterministic first. Acceptance: no explanation without its evidence. Depends: AI-01.
AUTO-01 alerts and task generation - objective: the product tells you what to do next. Acceptance: every alert names its trigger and its money. Depends: FIN-05, ENT-03.
AUTO-02 review workflows - objective: nothing waits silently. Acceptance: an item cannot leave the queue without a decision. Depends: AUTO-01.
AUTO-03 scheduled operations - objective: only what the local architecture can honestly do. Acceptance: a written statement of what cannot run locally. Depends: AUTO-01.
UX-02 dashboard - objective: the state of the money at a glance. Acceptance: no figure without its state. Depends: UX-01.
UX-03 financial and process views - objective: drill from a number to its cause. Acceptance: every figure reachable to its source. Depends: UX-01.
UX-04 error and empty states - objective: a person is never left without a next step. Acceptance: every error names what happened and what to do. Depends: UX-01.
UX-05 responsive and accessible - objective: usable at every size and by keyboard. Acceptance: keyboard path complete, no unlabelled control. Depends: UX-01.
UX-06 onboarding - objective: first value without a manual. Acceptance: a new person completes the first task unaided. Depends: UX-01.
UX-07 persona simulation - objective: see the product through six kinds of people. Acceptance: each persona completes its task or the blocker is recorded. Depends: UX-01.
Q-01 acceptance set - objective: one SHA, one table. Acceptance: every scenario has a result, TODO is not a pass.
Q-02 financial adversarial - objective: break the money paths. Acceptance: every break is a test that stays.
Q-03 process adversarial - objective: break the process paths. Acceptance: same.
Q-04 security and isolation - objective: prove the boundaries hold. Acceptance: a bypass attempt is refused and recorded. Depends: ENT-02.
Q-05 performance - objective: large files do not hang the product. Acceptance: measured time and memory on a stated file size.
Q-06 mutation - objective: the tests actually bite. Acceptance: every survivor is named equivalent or fixed.
PERF-01 engine memory footprint - objective: a million rows on a modest machine without refusal. Problem: the honest memory model (400 B per row + 17 B per text byte, fitted to measured peaks) refuses 1,000,000 narrow rows at a 1,700 MB heap, because the engine's audit stage keeps more per row than it needs; the model is not to be weakened to hide it. Deliverables: a measured per-row footprint of the audit stage, the retained structures that dominate it, and a reduction that keeps every figure identical. Acceptance: 1,000,000 narrow rows audit at a 1,700 MB heap with byte-identical findings and a peak measured and stated; no model constant lowered to pass. Required tests: a golden equality run at 1M rows, a peak-heap test with the new figure, and the existing F3c shapes. Depends: Q-05. Integration contract: STREAM_LIMITS unchanged unless the reduction makes a higher cap honest, and then only with a measurement. Review: architect.
