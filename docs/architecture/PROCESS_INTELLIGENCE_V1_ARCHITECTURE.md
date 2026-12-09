# InvoiceGuard Process Intelligence V1 — Architecture Specification

**Branch:** `platform/process-intelligence-v1-object-centric`  
**Engine Version:** `1.0.0-oc-process-intelligence`  
**Security & Isolation Posture:** Strictly isomorphic pure-ESM core; zero external network egress (`connect-src 'none'`; `form-action 'none'`); zero browser storage (`localStorage` / `sessionStorage` / `indexedDB`); strict separation from protected server provisioning and financial realization boundaries.

---

## 1. Purpose & Bounded Scope

InvoiceGuard Process Intelligence V1 equips the non-specialist operations controller, finance lead, and gestoría advisor with an **object-centric diagnostic layer** directly inside the local browser or private tenant pipeline:

1. **Object-Centric Discovery (`OC-DFG`)**: Discovers multi-object activity nodes, directed edges, synchronization points (convergence), document fan-out splits (divergence), structural rework motifs, and open WIP without single-case-ID flattening blindness.
2. **Perspective Flattening w/ Explicit Disclosures**: Projects object-centric flows onto six selectable operational perspectives (`O2C_INVOICE`, `O2C_SALES_ORDER`, `P2P_SUPPLIER_INVOICE`, `P2P_PURCHASE_ORDER`, `PAYMENT_CASH`, `COUNTERPARTY`) while surfacing `M:N` cardinality multiplication warnings.
3. **Wait vs. Effort Performance & Bottlenecks**: Separates elapsed calendar queue wait time (`median`, `P75`, `P90`, `P95` with sample-size reliability warnings) from heuristic task work estimates, identifies cross-object cascades, role handoffs, and WIP aging buckets, and maintains strict per-currency boundaries.
4. **Declarative Conformance**: Evaluates 8 deterministic O2C/P2P rules separating rule origin (`USER_SPECIFIED_CONFIG` vs. `DEFAULT_BEST_PRACTICE_TEMPLATE`) and verdict (`CONFORMANT`, `TRUE_VIOLATION`, `POSSIBLE_VIOLATION`, `INSUFFICIENT_DATA`).
5. **Observational Drivers & Counterparty Fingerprints**: Measures cohort lift and 95% Wilson intervals under mandatory small-sample suppression and explicit `ASSOCIATIONAL_OBSERVATION_ONLY` framing.
6. **What-If Simulation & Human-Gated Governance**: Produces clearly labeled counterfactual projections (`SIMULATED_PROJECTION_NOT_REALIZED_SAVING`) and 9-field explainable recommendations that enter [`ActionCenter`](../../src/actions/action-center.js) strictly as `PROPOSED` items requiring human sign-off.

---

## 2. Module Topology

| Module | Path | Browser-Allowed | Responsibility |
| :--- | :--- | :---: | :--- |
| **Contracts & Truth Registry** | [`contracts.js`](../../src/process-intelligence/contracts.js) | Yes | Versions, truth status enums, perspective catalog, sample-aware quantiles, Wilson 95% CI, FNV-1a digest |
| **Data Readiness Adapter** | [`data-readiness-adapter.js`](../../src/process-intelligence/adapters/data-readiness-adapter.js) | Yes | 4-clock provenance audits, bank-value vs. posting date warnings, ambiguous join & negative transition reporting |
| **OC Discovery & Perspectives** | [`oc-discovery.js`](../../src/process-intelligence/discovery/oc-discovery.js) | Yes | Immutable graph filtering, OC-DFG nodes/edges, convergence/divergence, WIP, motifs, JSON-safe traces |
| **Timing & Bottlenecks** | [`timing-and-bottlenecks.js`](../../src/process-intelligence/performance/timing-and-bottlenecks.js) | Yes | Wait vs. work timing, variants, bottleneck severity, handoffs, throughput, cascades, counterparty fingerprints |
| **Declarative Conformance** | [`declarative-conformance.js`](../../src/process-intelligence/conformance/declarative-conformance.js) | Yes | 8 O2C/P2P checks, verdict & rule-origin separation, `FormalAlignmentExtensionContract` placeholder |
| **Observational Drivers** | [`driver-diagnostics.js`](../../src/process-intelligence/diagnostics/driver-diagnostics.js) | Yes | Cohort risk-lift diagnostics w/ low-sample suppression (`minCohortSize >= 3`) |
| **What-If Simulator** | [`what-if-engine.js`](../../src/process-intelligence/simulation/what-if-engine.js) | Yes | Counterfactual wait/rework deltas, held-fixed assumptions, 25/50/75% sensitivity presets |
| **Recommendations & Action Bridge** | [`improvement-recommendations.js`](../../src/process-intelligence/recommendations/improvement-recommendations.js) | Yes | 9-field recommendations + `submitRecommendationToActionCenter` (`ActionCenter.isTrustedInstance` verified) |
| **V1 Coordinator** | [`index.js`](../../src/process-intelligence/index.js) | Yes | Runs full V1 pipeline (`runProcessIntelligenceV1`) and exports all contracts |
| **Workspace UI** | [`process-workspace.html`](../../public/local/process-workspace.html), [`process-workspace.js`](../../public/local/process-workspace.js) | Served `/local/process` | 8-tab zero-egress executive & operations console (CSV/TSV mapping review + OCEL 2.0 upload + synthetic demo) |

Backward compatibility is preserved intact: existing V0 modules ([`discovery.js`](../../src/process-intelligence/discovery.js), [`variants-performance.js`](../../src/process-intelligence/variants-performance.js), [`conformance-simulation.js`](../../src/process-intelligence/conformance-simulation.js)) and `workspaceResult.processIntelligence` remain untouched, while [`orchestrator.js`](../../src/platform/orchestrator.js) attaches `workspaceResult.processIntelligenceV1` and non-enumerable `_liveGraph`.

---

## 3. Security & Protected Boundary Reconciliation

### 3.1 Foundation Reconciliation & Cycle 2.2.3 Security Remediation (Commit `e4662aa`)
Prior to Process Intelligence V1 construction, this branch reconciled the cumulative Cycle 2.1–2.2.3 foundation patch (`d0ec09a`) onto base commit `5cf6c96ed8980219b8e41fedd68e85777c6624d9` and closed two critical trust-boundary flaws identified in `CYCLE_2_2_3_CRYPTO_AND_PROVISIONING_THREAT_MODEL.md`:
1. **Browser-Accessible Provisioning Authority Removal**: Moved `TrustedProvisioningAuthority` and `signCanonicalPayload` out of browser-allowlisted [`crypto-verifier.js`](../../src/security/crypto-verifier.js) exclusively into Node-only [`server-provisioning.js`](../../src/security/server-provisioning.js), enforced a runtime Node guard plus single-shot `claimServerAuthorityRegistrar()`, and kept `security/server-provisioning.js` excluded from `ALLOWED_BROWSER_SRC_MODULES` in [`server-routes.js`](../../src/platform/server-routes.js).
2. **Sealed & Governed Trust-Root Lifecycle**: Hardened `TrustedProviderKeyRegistry` in [`crypto-verifier.js`](../../src/security/crypto-verifier.js) with `seal()`, immutable bundle construction (`fromImmutablePinnedBundle()`), governance-grant verification (`mintKeyLifecycleGrant` / `verifyKeyLifecycleGrant`), and read-only verifier views (`toReadOnlyVerifier()`) bound inside [`bank-evidence-ingestion.js`](../../src/financial-intelligence/bank-evidence-ingestion.js).

### 3.2 Protected Subsystems Untouched
- [`src/entitlement/`](../../src/entitlement/) (Phase 1 Ley 3/2004 statutory entitlement kernel) — unchanged.
- [`src/financial-intelligence/value-realization.js`](../../src/financial-intelligence/value-realization.js) — unchanged; `What-If` simulations and process improvement proposals **cannot** mint `BANK_CONFIRMED_CASH` or promote unverified claims.
- [`src/actions/action-center.js`](../../src/actions/action-center.js) — unchanged; V1 recommendations flow solely via `submitRecommendationToActionCenter` as `PROPOSED` governance records requiring human actor approval.
