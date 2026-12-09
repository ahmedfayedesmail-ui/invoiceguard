# InvoiceGuard Process Intelligence V1 — Object-Centric Data Model & Algorithms

---

## 1. Canonical Object-Centric Graph (`ObjectCentricGraph`) & OCEL 2.0 Interop

Process Intelligence V1 operates natively over [`ObjectCentricGraph`](../../src/domain/canonical-model.js) without requiring a single artificial case ID during ingestion:

- **Canonical Object Types (`OBJECT_TYPE`)**: `LEGAL_ENTITY`, `CUSTOMER`, `SUPPLIER`, `CONTRACT`, `SALES_ORDER`, `PURCHASE_ORDER`, `DELIVERY`, `GOODS_RECEIPT`, `INVOICE`, `SUPPLIER_INVOICE`, `CREDIT_NOTE`, `PAYMENT`, `BANK_TRANSACTION`, `DISPUTE`.
- **Canonical Events (`EVENT_TYPE`)**: Ordered across lifecycle phases (`ORDERING`, `FULFILLMENT`, `BILLING`, `APPROVAL`, `SETTLEMENT`, `EXCEPTION`) carrying 4 distinct timestamp attributes:
  1. `eventTime` (canonical ordering clock — bank value date / supply date / document issue date)
  2. `effectiveTime` (legal/statutory accrual clock where distinct)
  3. `sourceRecordedTime` (ERP entry/posting timestamp)
  4. `ingestedTime` (local ingestion timestamp)
- **Clock Precision Flag (`TIME_PRECISION`)**: Every event explicitly carries `EXACT_TIMESTAMP`, `DATE_ONLY_UTC`, or `SYNTHETIC_MILESTONE`.
- **OCEL 2.0 Bidirectional Support**: Local `.json` OCEL 2.0 logs can be uploaded directly into `/local/process` via `fromOcel2(payload, tenantContext)` and exported back losslessly via `toOcel2(graph)`.

---

## 2. Core Algorithmic Specifications

### 2.1 Immutable Multi-Dimensional Filtering (`filterObjectCentricGraph`)
Given `filters = { dateFrom, dateTo, counterparties, currencies, objectTypes, entityIds }`, filtering constructs a clean derived `ObjectCentricGraph` containing matching objects, their internal relations, and events whose links intersect the kept object set within `[dateFrom, dateTo]`. When no filters are active, the original graph reference is returned untouched.

### 2.2 Object-Centric Discovery & Convergence / Divergence (`discoverObjectCentricGraphV1`)
1. **Per-Object Directly-Follows Accumulation**: Transitions `(e_{i-1} -> e_i)` are counted strictly inside each individual object's chronologically sorted timeline, preventing Cartesian event explosion when an invoice references $M$ deliveries and $N$ payments.
2. **Wait Quantiles vs. Bad Timestamps**: Consecutive pairs where either timestamp fails parsing increment `unknownDurationCount`; pairs where $t_i < t_{i-1}$ increment `negativeDurationCount` rather than pulling averages negative; exact same-day `DATE_ONLY_UTC` pairs with $\Delta t = 0$ are tracked in `dateOnlyCoarseCount`.
3. **Convergence Hotspots**: Events linked to $\ge 2$ object instances or $\ge 2$ distinct `OBJECT_TYPE` categories flag multi-object synchronization gates (e.g., 3-way match or batch payment remittance).
4. **Divergence Hotspots**: Single upstream objects branching across $\ge 2$ non-party child objects expose split deliveries, staggered bills, and partial payment series.
5. **Structural Motifs**:
   - `SELF_LOOP_REWORK` (`from === to`)
   - `TWO_STEP_BACKFLOW_CYCLE` (both `A -> B` and `B -> A` observed on same object type)
   - Control bypasses (`SUPPLIER_INVOICE_RECEIVED -> PAYMENT_RELEASED` without `INVOICE_APPROVED`; `SALES_ORDER_CREATED -> INVOICE_ISSUED` without `DELIVERY_CONFIRMED`).
6. **Open WIP Tracking**: Objects missing their type-specific terminal event (`PAYMENT_RECEIVED` / `PAYMENT_RELEASED` / `INVOICE_ISSUED`) are aggregated at their current last activity and bucketed by age against `observationCutoffDate` (`0–7d`, `8–30d`, `31–60d`, `61+d`).

### 2.3 Perspective Flattening & `M:N` Disclosure (`projectLeadObjectPerspectiveV1`)
When projecting traces onto one of the 6 catalog perspectives (`O2C_INVOICE`, `O2C_SALES_ORDER`, `P2P_SUPPLIER_INVOICE`, `P2P_PURCHASE_ORDER`, `PAYMENT_CASH`, `COUNTERPARTY`), every trace with $>1$ linked non-party sibling objects emits an explicit `manyToManyWarnings` entry and computes `flatteningDisclosure.riskLevel` (`NONE` | `MODERATE` | `HIGH`).

### 2.4 Sample-Aware Quantiles & Wilson 95% Uncertainty
- **Quantiles (`computeQuantilesSampleAware`)**: Linearly interpolated quartiles on sorted valid samples:
  $$Q(q) = x_{\lfloor p \rfloor} + (p - \lfloor p \rfloor)(x_{\lceil p \rceil} - x_{\lfloor p \rfloor}), \quad p = (n - 1)q$$
  Emits explicit flags `isReliableMedian` ($n \ge 3$), `isReliableP90` ($n \ge 10$), and `isReliableP95` ($n \ge 20$).
- **Bottleneck Severity Scoring**:
  $$\text{severity} = 0.5 \cdot \sum \text{waitHours} + 0.2 \cdot P_{90} \cdot \min(10, \text{cases}) + (40 \text{ if reworkEdge else } 0)$$
- **Observational Cohort Lift & Uncertainty (`wilsonScoreInterval95`)**: Compares exposed vs. comparison cohorts using exact Wilson 95% confidence bounds ($z = 1.96$). Any cohort with $< 3$ cases on either side is classified `INSUFFICIENT_SAMPLE` and suppressed from candidate-driver claims.

### 2.5 Declarative Conformance Engine (`evaluateDeclarativeConformanceV1`)
Evaluates 8 explicit O2C/P2P rules (`P2P-CONF-01..04`, `O2C-CONF-01..04`):
- **Rule Origin**: Marks each rule `USER_SPECIFIED_CONFIG` vs. `DEFAULT_BEST_PRACTICE_TEMPLATE`.
- **Verdict Separation**: Distinguishes `CONFORMANT`, `TRUE_VIOLATION`, `POSSIBLE_VIOLATION` (e.g., date-only tie or posting-date fallback), and `INSUFFICIENT_DATA` (excluded from both compliance numerator and denominator so missing timestamps never fabricate high compliance).
- **Monetary Integrity**: Every monetary volume accumulator buckets by normalized ISO-4217 currency via integer `BigInt` minor units (`addMoneyToBucket`), never converting or summing across currencies.

### 2.6 Counterfactual Simulator (`runCounterfactualSimulationV1`)
Scales wait reduction ($0\%\text{–}90\%$) against the targeted bottleneck queue and rework reduction against baseline estimated rework minutes, outputs baseline + changed parameters + held-fixed invariants + sensitivity presets (25%/50%/75%), and tags every projection `SIMULATED_PROJECTION_NOT_REALIZED_SAVING`.
