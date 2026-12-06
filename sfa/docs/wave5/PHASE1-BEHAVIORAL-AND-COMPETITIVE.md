# Wave 5 — Phase 1: Behavioral & Competitive Research (synthesis)

Sources: `research/BEHAVIORAL-WORKING-NOTES.md` (my leg, R-B1..R-B12, R-E1), `research/F2-amazon-bookkeeping-competitors.md`, `research/F1-process-mining-platforms.md`. Public web only; no interviews, no contact. Confidence labels follow the notes: HIGH / MEDIUM / LOW / SNIPPET, with vendor-sourced numbers called out as vendor-sourced.

The mandate asks for four kinds of statement kept apart. That is how this document is organized at the end (5.1-5.4). Sections 1-4 are the evidence.

## 1. The five target segments, and what the evidence says each needs

| Segment | Repetitive work that eats time | Chief fear | What earns trust | Evidence |
| --- | --- | --- | --- | --- |
| Independent accountant | Manual entry, reconciliation to deposits (39% spend >half the day on manual tasks) | Being wrong on a client's books; rework after close | Seeing the working behind every number | R-B1, R-B2, R-B11 |
| Accounting firm | Review cycles, chasing client information, handoffs | Missed deadlines, review blowups during close/tax season | Clear ownership, audit trail, evidence traceability | R-B6, R-B9 |
| Finance manager | Close and reconciliation; Excel patchwork | Reopening the books; audit findings | Close confidence, documented process | R-B2 |
| Business owner | Understanding what Amazon actually paid them | Surprise fees, hidden costs, overpaying | Plain language, no jargon, one number that matches the bank | R-B5, R-B10, F2 |
| Enterprise finance team | Multi-entity close, conformance to controls | Compliance, unexplained variance | Explainability, audit trail, separation of duties | R-B11, F1 (Celonis/Signavio buying criteria) |

## 2. What makes them pay, and what makes them stay

Observed evidence:
- The decision is dominated by functionality and reliability first, price second (47% of feedback is features, 27% pricing) — but complexity and setup pain are the top negative drivers, and setup dissatisfaction rises with company size (38% solo -> 50% established SMB) (R-B12, R-B10).
- Switching costs are the strongest brake: 42% of finance decision-makers fear losing historical data, up from 23% a year earlier (R-B7); peer-reviewed work shows switching costs directly increase resistance while benefits and perceived value only reduce it when they are large enough to be felt (R-B8).
- Trust is not a feature, it is the gate: 71% of finance leaders would reject an AI system they cannot explain even at 99% accuracy (vendor conference research, directional number; the stance is corroborated by a CEO of a major vendor and by the ICAEW/Sage public position) (R-B11).
- Firms buy on peer recommendation: in the practitioner thread, every recommendation is another accountant naming a product (R-B5).
- Firms abandon silently, not by cancelling: the failure modes are first-run complexity, opening-balance fear, and setup walls (R-B10, vendor-blog figures LOW).

Derived findings:
- Our purchase funnel should optimize for time-to-first-real-answer, not for setup completeness. Every field we ask for before the first result is a conversion risk.
- Local-first ownership (a file the user holds, opens without an account, exports) is not a technical detail; it directly answers the #1 switching fear and the #1 privacy concern (54% cite client data privacy as the top AI barrier, R-B3).
- A firm owner buys seats when the tool reduces review burden and clarifies ownership, because that is where their own time goes (R-B6, R-B9).

## 3. Competitive position (from F2, with F1 for context)

- A2X and Link My Books solve settlement-to-journal mapping, priced by monthly order volume (A2X $29-$1,599+/mo by volume; LMB $20-$1,375/mo by volume), with "too expensive at my volume" as the recurring complaint, especially for small sellers (F2, HIGH on vendor pricing pages).
- Neither is an exception-resolution product: they map payouts cleanly; they do not run a per-case, evidence-cited review of what is wrong, who must act, and what came back (F2, derived).
- Fee-audit/reimbursement services are commission businesses (10-25% of recoveries) with documented trust problems: surprise $50 minimums, cancellation friction, commission kept when Amazon reverses a reimbursement (F2, MEDIUM with contradictions recorded).
- Process-mining platforms (Celonis, Signavio, UiPath, Apromore) are enterprise-priced (aggregator benchmarks $30K-$2M/yr, conflicting by an order of magnitude) and require specialists; Oracle has no first-party product (F1, HIGH on the absence finding). Their deployment cost is data extraction, which we do not have for our own data.

Differentiation that the evidence supports (hypotheses to test, not claims):
1. Evidence-first exception review at accountant prices: every finding carries its source lines; no black box (R-B11 + product's existing rule).
2. Local-first ownership with zero setup to first result (R-B7, R-B10 + product's file model).
3. Process lens on the user's own real events, no integration project (F1's cross-cutting fact + our own event log).
4. Transparent, flat pricing without volume cliffs (F2's complaint pattern) — pricing decision is Phase 9 work; recorded here as a direction, not a commitment.

## 4. What we deliberately do not chase

- Parity with Celonis/Signavio capability breadth: their value depends on enterprise data landscapes we cannot reach and specialists our users do not have (F1).
- Task mining of employees: legal exposure (works councils) and a trust posture we do not want (F1 cross-cutting).
- Commission-based recovery services: the model itself creates the trust failures documented in F2.

## 5. The four statement classes

### 5.1 Observed facts (sourced)
- Manual work dominates the day for a large share of accountants and auditors (R-B1).
- Accuracy and rework anxiety are widespread (R-B2).
- Cost, time, privacy and switching costs are the adoption barriers (R-B3, R-B7, R-B8).
- Explainability is a purchase criterion (R-B11).
- Setup and complexity drive dissatisfaction and silent abandonment (R-B10, R-B12).
- Settlement reconciliation at volume is a real, described, recurring pain with named workarounds and named tools (R-B5).
- Competitor pricing is volume-based and its top complaint is cost at low volume (F2).
- Mining platforms are enterprise-priced and specialist-dependent (F1).

### 5.2 Derived findings
- The product's existing disciplines (cited evidence, local file, plain language, "not checked" honesty) map onto the four strongest purchase drivers found.
- The strongest differentiation available to us is trust plus zero-setup, not feature breadth.

### 5.3 Predictions (falsifiable, with stated basis)
- If a user sees a correct, cited answer within the first minutes without an account, trial abandonment falls below the 16% median cited for finance SaaS (basis: R-B10 failure modes are all pre-first-result; this is a prediction, not measured).
- If variant/bottleneck numbers are withheld below a minimum case count, users will trust the numbers shown more, not less (basis: R-B11 explainability stance; needs a UX test in Phase 4/6 to falsify).

### 5.4 Recommendations
- Phase 4 UX: design the first-run path to produce one real, cited finding before any setup depth.
- Phase 5: implement the process lens as described in `PROCESS-INTELLIGENCE-ASSESSMENT.md`, with minimum-n guards and plain-language labels.
- Phase 7 evaluation: report which of these hypotheses were tested and which remain untested. Never present 5.3 as findings.
