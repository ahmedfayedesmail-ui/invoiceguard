# Financial Value Engine Architecture

**Implemented Files:**
- [`src/platform/contracts.js`](../../src/platform/contracts.js)
- [`src/financial-intelligence/finding-model.js`](../../src/financial-intelligence/finding-model.js)
- [`src/financial-intelligence/engines/ar-revenue-engine.js`](../../src/financial-intelligence/engines/ar-revenue-engine.js)
- [`src/financial-intelligence/engines/ap-procurement-engine.js`](../../src/financial-intelligence/engines/ap-procurement-engine.js)
- [`src/financial-intelligence/adapters/es-late-payment-adapter.js`](../../src/financial-intelligence/adapters/es-late-payment-adapter.js)
- [`src/rules/rule-engine.js`](../../src/rules/rule-engine.js)
- [`src/decision/prioritizer.js`](../../src/decision/prioritizer.js)
- [`src/actions/action-center.js`](../../src/actions/action-center.js)
- [`src/financial-intelligence/value-realization.js`](../../src/financial-intelligence/value-realization.js)

---

## 1. Precision & Accounting Integrity Principles

1. **Zero Binary Floating-Point Money:** All monetary calculations parse into `BigInt` minor units validated against an explicit ISO-4217 currency precision registry (`0`, `2`, `3`, `4` decimals; rejecting unknown currencies or ambiguous decimal formats). Cross-currency arithmetic throws `ERR_CROSS_CURRENCY_ARITHMETIC_FORBIDDEN`.
2. **Strict 10-State Financial Value Lifecycle (`FINANCIAL_VALUE_STATE`):**
   - *Hypotheses / Exposure:* `ESTIMATED_EXPOSURE`, `CANDIDATE_OPPORTUNITY`
   - *Verified / Actionable Pipeline:* `VERIFIED_VALUE`, `APPROVED_FOR_ACTION`, `SUBMITTED_CLAIM`, `ACKNOWLEDGED_AMOUNT`
   - *Confirmed Realized Outcomes:* `BANK_CONFIRMED_CASH`, `NON_CASH_SETTLEMENT`, `PREVENTED_LOSS`, `REALIZED_OPERATIONAL_SAVINGS`
   A finding cannot enter a Confirmed Realized bucket until human-recorded with supporting proof in `ValueRealizationLedger`.
3. **EvidenceEnvelope:** Every finding binds immutable SHA-256 source file digests, row numbers, object IDs, rule pack ID/version, formula expression, explicit assumptions, and missing evidence disclosures into an `evidenceHash`.

---

## 2. First-Pass Implemented Engines vs Bounded Integrations

| Engine / Adapter | Scope & Capabilities Implemented | Sign-Off / Honesty Posture |
| :--- | :--- | :--- |
| **`ap-procurement-assurance`** | 5 detectors: duplicate supplier invoice (unpaid hold vs paid recovery), 3-way match excess vs PO ceiling, unapplied vendor credit notes, missed early-payment discounts due to approval/rework bottleneck, split-PO threshold bypass | Operational control candidates (`CANDIDATE_OPPORTUNITY` / `ESTIMATED_EXPOSURE`), human review mandatory |
| **`ar-revenue-assurance`** | 4 detectors: unbilled fulfilled deliveries, unapproved short payments after credits, unallocated/ambiguous cash receipts, working-capital drag on slow-paying cohorts | Separates WACC exposure (`ESTIMATED_EXPOSURE`) cleanly from recoverable cash gaps |
| **`es-ley-3-2004-entitlement-adapter`** | Bounded bridge from `ObjectCentricGraph` ES B2B EUR invoices to Phase 1 `evaluateDatasetEntitlements` + `aggregateOfficePortfolio` (with isomorphic browser fallback carrying `ES-LEY-3-2004-v1.1.0` BOE periods) | **Preserves `BLOCKED_PENDING_LEGAL_DECISION` (`DEC-01`..`DEC-11`)**; never applied outside `ES` + `EUR` |

---

## 3. Global Extensibility & Repo Asset Honest Assessment

- Multi-jurisdiction packs (`IT-DLGS-231-2002`, `PL-USTAWA-ZATORY-KSEF`, `FR-L441-10`, and `ES-LIVA-ART80-BAD-DEBT-VAT`) are explicitly registered as `DESIGNED_NOT_IMPLEMENTED` in [`src/rules/rule-engine.js`](../../src/rules/rule-engine.js).
- Existing repo assets [`src/ksef.js`](../../src/ksef.js) (PL FA(3) XML builder held pending verified PL rules) and `fixtures/xml/fatturapa-valid-sample.xml` (XSD fixture only) are noted accurately as partial schema helpers, **not** production fiscal ingestion or statutory entitlement packs.
