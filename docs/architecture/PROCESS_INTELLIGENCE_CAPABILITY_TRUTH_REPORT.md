# InvoiceGuard Process Intelligence V1 — Capability Truth Report

**Audit Policy:** Every claim in code, documentation, and `/local/process` UI corresponds directly to live constants in [`PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY`](../../src/process-intelligence/contracts.js). Unbuilt or gated capabilities are surfaced transparently—never hidden or marketed as shipping behavior.

---

## 1. Live Capability Matrix

| Capability ID | Description | Live Status | Authoritative Truth & Constraint Disclosure |
| :--- | :--- | :--- | :--- |
| `PI-01-OC-EVENT-LOG` | Object-Centric Financial Operations Graph & OCEL 2.0 Interop | `IMPLEMENTED_IN_V1` | Supports local CSV/TSV normalization + mapping review (`profileDataset`) and lossless OCEL 2.0 JSON import/export (`fromOcel2` / `toOcel2`) strictly in browser memory. |
| `PI-02-OC-DFG-DISCOVERY` | Object-Centric Discovery (`OC-DFG`, Convergence/Divergence, WIP, Motifs) | `IMPLEMENTED_IN_V1` | Discovers multi-object DFGs, synchronization gates, split fan-outs, self-loops, ping-pong backflows, and approval/delivery bypasses. **Does not discover Petri nets or BPMN process trees.** |
| `PI-03-FLATTENING-DISCLOSURE` | Perspective Flattening w/ Cardinality & M:N Warnings | `IMPLEMENTED_IN_V1` | Explicitly logs `manyToManyWarnings` and `flatteningRiskLevel` whenever a projected case links multiple orders, deliveries, or payments. |
| `PI-04-VARIANTS-BOTTLENECKS` | Variant Explorer, Wait vs. Work Timing, WIP Aging & Cascades | `IMPLEMENTED_IN_V1` | Computes sample-aware median/P75/P90/P95 and monthly/weekly throughput; clearly labels active task effort as heuristic estimates rather than stopwatch observations. |
| `PI-05-DECLARATIVE-CONFORMANCE` | Declarative O2C & P2P Conformance (`P2P-CONF-01..04`, `O2C-CONF-01..04`) | `IMPLEMENTED_IN_V1` | Separates `TRUE_VIOLATION`, `POSSIBLE_VIOLATION`, and `INSUFFICIENT_DATA`; tags whether thresholds come from user config or default templates. |
| `PI-06-DRIVER-DIAGNOSTICS` | Observational Driver Lift & Counterparty Fingerprints | `IMPLEMENTED_IN_V1` | Descriptive cohort rates + 95% Wilson CIs + low-sample suppression (`n < 3`). Labeled `ASSOCIATIONAL_OBSERVATION_ONLY` (**not causal**). |
| `PI-07-WHAT-IF-SIMULATOR` | Deterministic Counterfactual What-If Simulator | `IMPLEMENTED_IN_V1` | Proportional wait/rework scaling w/ held-fixed disclosure; always labeled `SIMULATED_PROJECTION_NOT_REALIZED_SAVING`. **No M/M/k queueing contention.** |
| `PI-08-GOVERNED-RECOMMENDATIONS` | Explainable Recommendations w/ Human ActionCenter Proposal Bridge | `IMPLEMENTED_IN_V1` | Submits strictly as `PROPOSED` human-review items (`submitRecommendationToActionCenter`); zero autonomous execution or ledger inflation. |
| `PI-09-INDUCTIVE-MINER` | Inductive Miner Process-Tree Cut Discovery | `DESIGNED_NOT_IMPLEMENTED` | Reserved interface only in `FormalAlignmentExtensionContract`; deferred beyond V1. |
| `PI-10-PETRI-ALIGNMENT` | Token-Replay & Optimal A* Petri-Net Alignment | `DESIGNED_NOT_IMPLEMENTED` | Reserved interface only; V1 relies on deterministic declarative rule checking. |
| `PI-11-CAUSAL-INFERENCE` | Doubly-Robust / Quasi-Experimental Treatment Effect Modeling | `DESIGNED_NOT_IMPLEMENTED` | Out of V1 scope; V1 prohibits causal attribution claims on observational logs. |
| `PI-12-LIVE-ERP-CONNECTORS` | Automated API Connectors to ERPs, Accounting & Live Bank Feeds | `DESIGNED_NOT_IMPLEMENTED` | Out of V1 Zero-Egress local-file upload scope (`connect-src 'none'`). |
| `PI-13-CROSS-TENANT-BENCHMARKS` | Cross-Tenant Industry Benchmarking Pool | `BLOCKED_OR_GATED` | Explicitly blocked by tenant isolation and zero-egress security invariants. |

---

## 2. Financial & Legal Guardrails Enforced by Construction

1. **No Synthetic Savings Inflating Ledger Cash**: `runCounterfactualSimulationV1` and `generateImprovementRecommendationsV1` set `isRealizedCash = false` and pass `expectedImpactMinor: '0'` into [`ActionCenter`](../../src/actions/action-center.js). [`ValueRealizationLedger`](../../src/financial-intelligence/value-realization.js) cash confirmation remains gated behind cryptographically verified or user-attested evidence in isolated tenant flows.
2. **No Automatic Ley 3/2004 Verification from Invoice Presence**: `O2C-CONF-03` flags invoices lacking a delivery/acceptance date (`TRUE_VIOLATION`) or relying on accounting posting dates (`POSSIBLE_VIOLATION`), consistent with Phase 1 strict legal evidence rules.
3. **No Cross-Currency Arithmetic**: All money buckets serialize independently per ISO-4217 currency code via `BigInt` minor units.
4. **Honest Precision & Epistemic Framing**: Sample sizes `< 10` flag `P90_THIN_SAMPLE_N_LT_10`; `< 3` suppress cohort driver claims (`INSUFFICIENT_SAMPLE`); correlation never asserts causality.
