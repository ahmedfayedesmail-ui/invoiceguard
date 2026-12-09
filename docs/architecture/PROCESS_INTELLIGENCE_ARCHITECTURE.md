# Process Intelligence Architecture

**Implemented Files:**
- [`src/process-intelligence/discovery.js`](../../src/process-intelligence/discovery.js)
- [`src/process-intelligence/variants-performance.js`](../../src/process-intelligence/variants-performance.js)
- [`src/process-intelligence/conformance-simulation.js`](../../src/process-intelligence/conformance-simulation.js)
- UI Explorer: [`public/local/platform.js`](../../public/local/platform.js) (`renderProcessSvg`, `renderProcessTab`, `renderSimulation`)

---

## 1. Implemented First-Pass Process Mining Core

1. **Object-Centric Directly-Follows Graph (`discoverObjectCentricProcess`):**
   - Aggregates transitions independently per `objectType` so shared payments or deliveries never create false cross-object loops.
   - Tracks `uniqueObjectCount`, `transitionCount`, `mean/median/p90/total wait hours`, and `BigInt` monetary volume per node and edge.
   - Detects multi-object synchronization events (`objectTypes.length >= 2`) and structural rework motifs (`SELF_LOOP_REWORK`, `TWO_STEP_BACKFLOW_CYCLE`).
2. **Non-Specialist Perspective Projection (`projectLeadObjectPerspective`):**
   - Converts M:N graphs into understandable timelines anchored on the user's business question (`P2P_BILL`, `O2C_INVOICE`, `P2P_PO`, `O2C_ORDER`), explicitly flagging 1:N / M:N cardinalities via `manyToManyWarnings`.
3. **Variants, Bottlenecks & Rework Valuation (`analyzeVariantsAndBottlenecks`):**
   - Clusters execution traces into % shares with median/P90 cycle duration, rework counts, and estimated wasted staff hours.
   - Scores wait-time bottlenecks weighting `totalWaitHours * reworkMultiplier` alongside affected EUR/currency exposure.
4. **Statistical Root-Cause Lift (`attributeRootCauses`):**
   - Computes conditional problem concentration lift (`segmentRate / baselineRate`) across Counterparty, Channel/Department, Approver/Owner, PO Backing, and Payment Terms Band — linking directly to underlying object IDs.
5. **Declarative Policy Conformance & What-If Simulation (`checkDeclarativeConformance`, `simulateProcessIntervention`):**
   - Checks O2C billing lag, on-time collection, P2P PO-before-invoice control, goods-receipt-before-approval 3-way match, and early-payment discount approval SLA.
   - Provides interactive bottleneck counterfactual simulation explicitly stamped `SIMULATED_WHAT_IF_PROJECTION` (`isVerifiedOutcome: false`).

---

## 2. Explicit Scope Honesty & Cycle 2 Extension Points

Directly-Follows Graphs + declarative temporal checks do **not** equal complete formal Process Mining. The following advanced algorithms are registered in `PROCESS_DISCOVERY_EXTENSIONS` (`DESIGNED_NOT_IMPLEMENTED`):
- **`inductive-miner-extension`:** Recursive process-tree discovery & sound BPMN/Petri-net synthesis.
- **`petri-net-alignment-extension`:** Optimal cost-based A* alignment replay handling parallelism and silent skip transitions.
- **Task Mining / Desktop Capture & Streaming Drift Monitor:** Deferred until post-pilot enterprise demand justifies desktop agent overhead.
