# InvoiceGuard Process Intelligence — Evidence-Grounded Innovations & Roadmap Proposals

---

## 1. Innovations Implemented in V1

### Innovation 1: Cross-Object Bottleneck Cascades (`detectCrossObjectBottleneckCascades`)
- **Problem Solved**: Standard single-table mining looks at O2C billing lag and AR collections in isolation, or AP mismatch holds separate from early-payment discount loss.
- **Implementation**: [`detectCrossObjectBottleneckCascades`](../../src/process-intelligence/performance/timing-and-bottlenecks.js) links upstream multi-object delays directly to downstream financial friction along the object-centric graph:
  - *O2C Cascade*: Correlates `DELIVERY_CONFIRMED -> INVOICE_ISSUED` billing lag against downstream overdue collection days / total settlement duration (`pearsonR` reported only when $n \ge 5$, alongside cohort comparison between `>5d` vs. `<=5d` billing lags).
  - *P2P Cascade*: Compares `SUPPLIER_INVOICE_RECEIVED -> INVOICE_APPROVED` median wait for invoices experiencing `INVOICE_BLOCKED` / `INVOICE_REWORK_EDITED` against clean 3-way matches, cross-linking directly to `AP_MISSED_EARLY_DISCOUNT_BOTTLENECK` findings.
- **Truth Guardrail**: Every cascade carries `epistemicLabel: 'ASSOCIATIONAL_NOT_CAUSAL'`.

### Innovation 2: Counterparty & Process Fingerprints (`computeCounterpartyAndProcessFingerprints`)
- **Problem Solved**: Operational exceptions rarely distribute uniformly across customers or suppliers; gestorías and finance controllers need per-counterparty behavioral evidence rather than generic averages.
- **Implementation**: [`computeCounterpartyAndProcessFingerprints`](../../src/process-intelligence/performance/timing-and-bottlenecks.js) profiles each customer/supplier across trace volume, cycle-time quantiles, late-settlement rate, rework rate, dispute frequency, No-PO maverick frequency, and overlapping financial findings.
- **Truth Guardrail**: Automatically assigns `LOW_SAMPLE_N_LT_3` and tag `LOW_SAMPLE_OBSERVATIONAL` when $<3$ cases exist, preventing anecdotal spikes from driving premature credit holds.

---

## 2. Bounded Future Proposals (Not Yet Implemented)

| Proposal | Target Horizon | Expected Operational Value | Engineering Complexity | Risk & Safeguard Needed |
| :--- | :--- | :--- | :--- | :--- |
| **A. Object-Centric Inductive / Petri-Net Alignment** | Cycle 3 | Quantifies exact trace fitness & escaping-edge precision against signed-off SOP models (`FormalAlignmentExtensionContract`). | **High** (state-space search / A* alignment in pure JS w/ browser memory budgets). | Must enforce strict node-expansion caps to avoid browser tab stalls; keep declarative rules primary for deterministic SLAs. |
| **B. Multi-Object Queueing Contention Simulator (M/M/c Approver Pool)** | Cycle 3 | Accounts for resource shift spillover when fixing one queue moves congestion into AP approval or disputes. | **Medium** (discrete-event or Erlang-C model parameterized by `approverId`). | Continue labeling all outputs `SIMULATED_PROJECTION_NOT_REALIZED_SAVING`; require historical arrival-rate calibration. |
| **C. Statutory Clock-Completeness Readiness Index for Gestorías** | Cycle 2.3 / Cycle 3 | Scores each client portfolio on the exact percentage of receivables possessing bank value dates + delivery/acceptance proofs required under Ley 3/2004 before legal filing. | **Low** (deterministic metadata audit extending `data-readiness-adapter.js`). | Keep readiness index strictly distinct from verified EUR entitlement totals so incomplete uploads never imply legal recoverability. |
