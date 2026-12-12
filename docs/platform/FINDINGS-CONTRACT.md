# Findings response contract (v1.3)

v1.3 adds `dataset.validation` (implemented by the finance lane) and `reconciliation.differences[].findingId`; it states that a non-synthetic dataset makes every finding non-claimable by rule, with the limit sentence attached, and that `differences` is a summary for grouping and counting while the finding it points at is the authoritative description.

v1.2 changes: dataset gains `files[{name,rowCount}]` and `validated`; settlementAudit gains `settlements[]` (what the report itself says); `action` is the finding kind's own next step, never one sentence for everything; a finding's events carry the `settlement:<id>` object.

v1.1 changes: (1) objects[].type adds payment, invoice, bank_transaction; (2) a multi-currency total is amount null + totalByCurrency + an issue, never a summed number; (3) the envelope gains four additive sections: totals, allocation, reconciliation, netRevenueDetail (a consumer may ignore them; they are present when the audit produces them).

One submitted dataset returns one result envelope. Every number is a decimal string in the dataset currency, never a float.

```
Result {
  schema: "invoiceguard.analysis-result.v1",
  dataset: { id, synthetic: boolean, label: "SYNTHETIC generated data" | "SELLER SUPPLIED",
             validated: "generated sample data" | "not yet validated on real-world files",
             currency, currencies, periodStart, periodEnd, rowCount, sha256,
             files: [{ name, rowCount }],   // one entry per uploaded file
             validation: { dataOrigin: "generated" | "supplied", rulesValidatedOnGeneratedDataOnly: boolean, findingsCanBeClaimable: boolean, limit: string | null } },
  integrity: IntegrityIssue[],          // see below. Non-empty with severity "blocking" means no findings are produced.
  settlementAudit: {
    ran: boolean,
    settlements: [{ settlementId, currency, periodStart, periodEnd, rowCount, gross, fees, refunds, net }],   // what the report itself says, per settlement
    notRun: [{ rules: string[], reason: string, whatWouldUnlockIt: string }]   // plain sentences a screen can show; rules is ["all"] when the whole dataset was refused
  },
  netRevenue: { ran: boolean, total: Money, residual: Money, reconciles: boolean, multiCurrency: boolean, note?: string, issues: [] },   // total/residual are { amount: string|null, currency, totalByCurrency? }; amount is null when several currencies are present
  totals?: { [currency]: { invoiced, paid, outstanding, unapplied, countedTwice } },
  allocation?: { invoices, payments, totals },
  reconciliation?: { status, matched, differences: [{ findingId, ...summary }], totals } | null,   // differences is a summary for grouping and counting; the finding it names is authoritative
  netRevenueDetail?: { total, byOrder, residual, admin, reconciles, issues },
  refused: null | { code },   // set when integrity refused the dataset; then no audit, net revenue or process ran
  process: { ran: boolean, comparable: boolean, reason?: string },   // OCEL view of the same events
  findings: Finding[]
}

Finding {
  id: string,                  // stable: hash of rule + object ids
  kind: string,                // machine key, e.g. "fee_rate_changed", "duplicate_movement", "unmatched_refund"
  title: string,               // one plain sentence, no codes
  action: string,              // one plain next step for a non-specialist, chosen by kind (never one sentence for every finding), no numbers or jargon
  status: "claimable" | "needs_review" | "estimate_only" | "info",
  money: { amount: Money, currency, direction: "owed_to_seller" | "owed_by_seller" | "unknown", basis: "observed" | "computed_from_rate_pack" | "estimate" },
  objects: [{ type: "order" | "settlement" | "sku" | "adjustment" | "shipment" | "payment" | "invoice" | "bank_transaction", id }],
  events:  [{ eventId, type, time, objectIds: string[], amount?: Money }],   // objectIds name the settlement first when one applies
  evidence: {
    rows: [{ file, line, excerpt }],        // source rows that produced it, verbatim
    rule: { id, version, source? },         // rule or rate pack, with its source and review date when held
    calculation: string,                    // human-readable arithmetic, e.g. "expected 3.20 - charged 3.55 = 0.35 x 12 units"
    confidence: "high" | "medium" | "low",
    limits: string[]                        // what this does NOT prove
  }
}

IntegrityIssue {
  code: "DUPLICATE_EVENT_ID" | "DANGLING_OBJECT_REF" | string,
  severity: "blocking" | "warning",
  message: string,             // plain language, says which rows and what was done ("kept first, dropped 2 repeats")
  ids: string[],               // offending event or object ids
  handling: "refused" | "flagged_and_excluded" | "flagged_and_kept"
}

Money (inside findings and events) = string   // "123.45", currency's own minor-unit precision
MoneyObject (netRevenue.total/residual) = { amount: string | null, currency: string, totalByCurrency?: { [currency]: string } }
// A multi-currency dataset: amount is null, totalByCurrency carries one figure per currency, and an issue says so. Null is never zero.
```

Rules: a real (not flagged synthetic) dataset is analysed too, dataset.validation says so, every finding on it is non-claimable by rule with the limit sentence attached, and then dataset.validated says "not yet validated on real-world files" and no finding may be claimable; no finding without evidence.rows and evidence.calculation; money.basis "computed_from_rate_pack" or "estimate" can never be status "claimable"; a result with synthetic:true must show the label in every UI surface.

Refusal over HTTP: status 200 with refused: { code }, integrity[] holding the code, severity "blocking", handling "refused" and a plain message a screen can show as is. Malformed requests (no files, too many files) are 400.
