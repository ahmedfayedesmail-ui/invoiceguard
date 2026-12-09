# Core Domain & Event Model (`OC-FOG` + OCEL 2.0 Interop)

**Implemented Files:**
- [`src/domain/canonical-model.js`](../../src/domain/canonical-model.js)
- [`src/domain/identity-correlation.js`](../../src/domain/identity-correlation.js)
- [`src/data/profiler-mapper.js`](../../src/data/profiler-mapper.js)
- [`src/data/normalizer.js`](../../src/data/normalizer.js)
- [`src/evidence/provenance.js`](../../src/evidence/provenance.js)

---

## 1. Why Object-Centric Over Single-Case-ID Flattening

Real financial operations are M:N graphs:
- One `PURCHASE_ORDER` frequently maps to multiple `GOODS_RECEIPT`s and multiple split `SUPPLIER_INVOICE`s (`1:N`).
- One bank `PAYMENT` remittance regularly settles multiple `INVOICE`s (`1:N`), or several partial payments settle one `INVOICE` (`N:1`).
- One `CREDIT_NOTE` adjusts one or more `INVOICE`s while `DELIVERY` events precede or lag billing.

Flattening M:N links onto a single case ID multiplies euro amounts and creates synthetic loops that do not exist in reality. `ObjectCentricGraph` keeps **objects**, **events**, **object-event relationships**, and **object-object allocation relationships** cleanly separated while offering **lossless OCEL 2.0 JSON import/export** (`toOcel2` / `fromOcel2`).

---

## 2. Canonical Object & Event Taxonomy

- **14 Object Types (`OBJECT_TYPE`):** `LEGAL_ENTITY`, `CUSTOMER`, `SUPPLIER`, `CONTRACT`, `SALES_ORDER`, `PURCHASE_ORDER`, `DELIVERY`, `GOODS_RECEIPT`, `INVOICE`, `SUPPLIER_INVOICE`, `CREDIT_NOTE`, `PAYMENT`, `BANK_TRANSACTION`, `DISPUTE`.
- **18 Event Types (`EVENT_TYPE`):** Ordered by lifecycle phase (`ORDERING`, `FULFILLMENT`, `BILLING`, `APPROVAL`, `SETTLEMENT`, `EXCEPTION`) covering order creation, delivery, acceptance, invoice issuance/receipt, block, manual rework, approval, due date, settlement value date, credit memo, payment reversal, and disputes.
- **4-Clock Time Semantics on Every Event:**
  1. `eventTime`: Best operational chronology timestamp (e.g. bank value date for payment, physical delivery for service completion).
  2. `effectiveTime`: Legal or business effective date.
  3. `sourceRecordedTime`: ERP/accounting posting date (never silently treated as receipt of funds).
  4. `ingestedTime`: UTC timestamp when InvoiceGuard profiled the export.
  - `timePrecision`: `EXACT_TIMESTAMP`, `DATE_ONLY_UTC`, or `SYNTHETIC_MILESTONE` (when derived from `rework_count`).

---

## 3. Identity Resolution & Ambiguity Quarantine

In [`src/domain/identity-correlation.js`](../../src/domain/identity-correlation.js):
- Explicit multi-reference remittances (`invoice_refs: "INV-1003;INV-1004"`) link cleanly to all referenced invoices, **without guessing per-invoice Euro splits** unless an allocation breakdown is provided — surfacing unsplit grouped remittances into `graph.ambiguousCorrelations[]`.
- Unreferenced payments matching a customer's open invoice amount trigger `HEURISTIC_UNREFERENCED_MATCH_CANDIDATE` in quarantine (`AMBIGUOUS_REQUIRES_REVIEW`) and feed `AR_UNAPPLIED_OR_AMBIGUOUS_CASH` rather than silently closing invoices.
- Cross-tenant assertions (`assertTenantIsolation`) and consent enforcement (`assertDataConsent`) execute at the ingestion boundary (`src/platform/contracts.js`).
