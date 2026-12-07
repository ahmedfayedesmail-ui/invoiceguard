# Findings response contract (v1, proposal)

One submitted dataset returns one result envelope. Every number is a decimal string in the dataset currency, never a float.

```
Result {
  schema: "invoiceguard.analysis-result.v1",
  dataset: { id, synthetic: boolean, label: "SYNTHETIC generated data" | "SELLER SUPPLIED", currency, periodStart, periodEnd, rowCount, sha256 },
  integrity: IntegrityIssue[],          // see below. Non-empty with severity "blocking" means no findings are produced.
  settlementAudit: { ran: boolean, notRun: [{ rule, reason }] },
  netRevenue: { ran: boolean, total: Money, byOrder?: [...] , reconciles: boolean, residual: Money },
  process: { ran: boolean, comparable: boolean, reason?: string },   // OCEL view of the same events
  findings: Finding[]
}

Finding {
  id: string,                  // stable: hash of rule + object ids
  kind: string,                // machine key, e.g. "fee_rate_changed", "duplicate_movement", "unmatched_refund"
  title: string,               // one plain sentence, no codes
  action: string,              // one plain next step for a non-specialist, no numbers or jargon
  status: "claimable" | "needs_review" | "estimate_only" | "info",
  money: { amount: Money, currency, direction: "owed_to_seller" | "owed_by_seller" | "unknown", basis: "observed" | "computed_from_rate_pack" | "estimate" },
  objects: [{ type: "order" | "settlement" | "sku" | "adjustment" | "shipment", id }],
  events:  [{ eventId, type, time, objectIds: string[], amount?: Money }],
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

Money = string   // "123.45", currency's own minor-unit precision
```

Rules: no finding without evidence.rows and evidence.calculation; money.basis "computed_from_rate_pack" or "estimate" can never be status "claimable"; a result with synthetic:true must show the label in every UI surface.
