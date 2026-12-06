# Wave 5 — Phase 2: Process Intelligence Assessment (InvoiceGuard engine, 2026-12-03)

Inputs: F1 platform research (`research/F1-process-mining-platforms.md`), F2 competitor research (`research/F2-amazon-bookkeeping-competitors.md`), behavioral notes (`research/BEHAVIORAL-WORKING-NOTES.md`), and the repository itself (verified below). Nothing here claims an event the product does not record.

## 2.1 What InvoiceGuard already records (verified in code today)

| Source | What it is | Process value |
| --- | --- | --- |
| Root app `events` table (src/db.js) | ~43 event types written per seller via logEvent: report_uploaded, detected, repair_proposed, repair_issued, rejected, rejected_upload_retried, confirmed_uploaded, feed_result, feed_conflict, held, hold_released, stale_proposal_held, issued_manual, exported, credit_note_processing, rectificativa, buyer_verified... | A real event log of the invoice-repair journey, per seller, with timestamps. This is the settlement/invoice process log. |
| Seller loop events (src/loop/events.js) | Append-only seller events (ACTION_STARTED, RESOLUTION_DECLARED, LINK_DECISION, DIFFERENCE_EXPLAINED) with allowlisted declarations per problem family; Amazon-state problems can never be declared resolved | Observed facts of human decisions, separated by construction from derived state |
| Attention-inbox case state (sfa/src/office/case-state.js) | Per-case append-only events; state derived as new / asked_client / resolved / accepted_as_is; reopen reasons new_period and evidence_changed; notes, recurrence | Case lifecycle WITH rework semantics (reopen + why). Transitions and waiting times are computable today |
| Office audit trail (sfa/src/office/log.js, audit-trail.js, decisions.jsonl, signoffs.jsonl) | Hash-chained append-only log per office; per-client decisions and signoffs | Who decided what, when; review/approval timeline; multi-client operations |
| Case/period identity (finding-key.js, persist.js, month-close.js, claim-clock.js) | Stable finding keys across periods; periods; claim clocks | Case ID + period for grouping; SLA/clock baselines already exist |

Consequence: for the seven processes in Part 5, real observed events exist for Amazon settlement intake and repair, invoice reconciliation, credit notes, fee analysis, exception resolution, and (partially) multi-client operations. No event needs inventing for a first engine. What does NOT exist: any cross-client warehouse, any per-second task-level trace, any data from outside the product.

## 2.2 Capability assessment (Part 4 A-K)

Verdict legend: BUILD (this wave, in the product's own data), DESIGN (architecture/interface now, engine later), NO (not now, with reason).

| # | Capability | Value to our users | Data we have | Complexity | Verdict |
| --- | --- | --- | --- | --- | --- |
| A | Process Discovery | High: answers "what actually happens to my settlements" from real events, no setup | Yes: events + case states | Medium: define activity names per event type, case key = seller+period+case | BUILD (scoped: settlement & case lifecycle) |
| B | Process Mining (path reconstruction) | High: real paths per case, not dashboards | Yes | Medium | BUILD |
| C | Process Mapping (visual) | Medium-High: a map users can read; must stay plain-language | Yes | Medium (SVG/DOM, no library) | BUILD (simple, accessible map of the 4-6 real stages) |
| D | Variant analysis | High: "3 shapes of a month", which is the slow one | Yes, when volume allows; needs min-case rule | Medium | BUILD with honest minimum-n guard |
| E | Bottleneck intelligence | High: the r/Bookkeeping pain is exactly waiting | Yes: waiting = time between asked_client and next event | Medium | BUILD (median waiting per stage; never single-case claims) |
| F | Conformance checking | Medium: "expected" is only meaningful where a real expected model exists (our own declared flow) | Partial: we can define the product's intended flow as the reference | Medium | DESIGN (interface + one reference model later) |
| G | Root-cause analysis | High but dangerous: correlation presented as cause is the trust killer | Partial: event attributes (report kind, buyer state, period) support association only | High | DESIGN: association with explicit wording, never "cause" without evidence |
| H | Rework detection | Very high: reopen reasons already exist | Yes: reopened + reason | Low-Medium | BUILD |
| I | Predictive process intelligence | Low now: no honest training base, and Part 5 demands a stated sufficiency floor | Not enough | High | NO this wave; document the sufficiency floor |
| J | Process performance (cycle time, throughput, waiting, rework rate, exception rate, variants, SLA) | High: these are the numbers a firm is judged on | Yes for all except SLA (needs user-set targets) | Medium | BUILD metrics that are computable; SLA only after user sets a target |
| K | Process recommendations | High if evidence-bound; catastrophic if generic | Yes, as derived findings with limits | Medium | BUILD as evidence-bound suggestions (never "best practice" without data) |

Supporting items: Event Log Import — not needed (our own log); importing external logs (XES/OCEL) is a DESIGN item for firms with other systems; Automatic Data Mapping — NO (nothing to map yet); Process Model Generation — DESIGN; Process Comparison (period vs period, client vs client) — BUILD (period vs period first, anonymised aggregates only); Historical analysis — BUILD (it is the same computation over stored periods); Simulation / What-if — DESIGN (requires a model we have not validated; a simulated number users act on would be a trust risk).

## 2.3 Design of the engine (fits the current architecture)

One pure module, `sfa/src/office/process-lens.js` (name provisional):
- Input: the office workspace entries already in memory (log.jsonl, decisions.jsonl, signoffs.jsonl) and the attention-inbox case events. No new storage, no new network, no new dependency.
- Output: `{ activities, cases, variants, waits, rework, metrics, limits }` where every number carries `{ n, minMet }` and a `limits` list naming what could not be computed (the product's existing "not checked" discipline, reused).
- Determinism: same inputs -> same output; no clock reads beyond event timestamps; pure functions (matches log.js/case-state.js style and is testable by unit tests).
- Guards: minimum cases per variant before it is shown (n >= 5 to display, and say so); no money in process objects; no cross-client aggregation without explicit, visible scope.
- Rendering: a plain-language stage map + a "what took the longest" list + a "what came back" list. Accounting words, not mining jargon (behavioral evidence R-B12: complexity is the top negative driver; R-B11: show your workings).

Non-goals this wave: no generic mining platform, no ERP connectors, no task mining of employees (legal risk noted in F1), no ML prediction, no simulation.

## 2.4 Honest gaps and risks

- Case identity across periods is the hard part; finding-key.js exists but coverage must be verified before any variant count is trusted.
- Small firms have few cases per month: most metrics will sit below the display minimum. The UI must say "not enough cases yet" rather than show a number. This will feel like less product to a demo audience and is the honest choice.
- The reference model for conformance (F) is our own declared flow; presenting it as "the correct process" would be a claim we cannot support.
- F1's cross-cutting fact: the real deployment cost of mining platforms is data extraction, not analysis. Our advantage is that our extraction cost is zero for our own data and we should never pretend to cover external ERPs until we do it for real.
