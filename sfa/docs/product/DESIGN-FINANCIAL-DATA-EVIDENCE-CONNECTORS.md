# Design half: Financial Intelligence, Data Intelligence, Evidence, Connectors

My half of the first pass. The other lane holds Process Intelligence, Workflow and Case Management, Management Intelligence and
AI Intelligence. This document says what my four capabilities must let a person do, what has to exist underneath for them to be
true, and what already exists in the tree that can be reused rather than rebuilt.

One rule governs everything here, and it is the client's: a number a person cannot trace is not a result. Every capability below
carries its evidence, its source and the limit of what it proves, or it does not ship.

---

## 1. Financial Intelligence

Four things, each answering a decision rather than displaying data.

**Reconciliation.** Two sources that should agree, compared row by row: what was charged against what was agreed, what was
paid against what was invoiced, what a statement says against what the ledger says. A person needs to see: how many rows were
compared, how many agree, how many disagree, and the money in each bucket. Disagreements open to their rows.
Reuse: the comparison and matching engine exists in `src/office/compare.js` and the fee timeline in
`src/office/fee-timeline.js`; both are built on one identity definition and one figure definition, which is the right
foundation.

**Variance analysis.** A figure against its expected value or its prior period, with the variance decomposed into the rows that
cause it. The decision is "what changed and why". The screen must show the movement, the top contributors, and the residual that
is unexplained - and it must say "unexplained" rather than absorb it. Nothing in the tree does this today; the totals and the
per-finding figures are the inputs.

**Financial-leak detection.** The existing ten rules are one family of leak detection: a fee that stepped, a rate that moved, a
refund not returned. Generalised, a leak rule is: an expected amount, an observed amount, a difference, and a reason. The rule
set should be data, not code - a rule declares its expected-value source, its tolerance, and the evidence it needs - so a new
leak type is added without editing the engine. This is the change that makes the product sector-agnostic rather than an Amazon
fee auditor.

**Fee and cost analysis.** Cost by category, by counterparty, by period, with the rate implied by the data and the rate that
was agreed. The decision is "is this supplier's charge consistent with the agreement".

**What ties all four together**: one figure definition (already enforced: `src/report/figure.js` decides, everything else reads),
one money type (integer minor units, `src/contracts/currency.js`), and no addition across currencies.

## 2. Data Intelligence

The Core must accept data it has never seen without being edited. That means three layers, and the middle one does not exist
today.

**Layer 1: source readers.** A reader turns bytes into text and records what it had to assume: encoding, delimiter, quoting,
header row, whether the file was truncated. The existing ingest layer does this well for one family (`src/ingest/`, 26 files):
decode with issues, declared-versus-consumed bytes, streamed limits, refusal instead of partial reads. That behaviour is the
model for every reader, not just the settlement one.

**Layer 2: the neutral tabular reader (missing).** Declared columns in, neutral records out, with no Amazon vocabulary anywhere.
Its contract:

- Input: a file, plus a mapping of the columns the caller needs (name, date, amount, currency, reference, counterparty) to
  either a header name or a column index.
- It reports, per column: the header it matched, the type it inferred, how many values it could not read, and one example of a
  value it refused. It never guesses silently and never coerces an unreadable value to zero.
- Types are inferred conservatively: a column is a number only if every non-empty value parses as one in the declared locale;
  otherwise it is text and the caller is told. Dates are read against a declared format, and an ambiguous date is refused, not
  assumed.
- Money is never a float: an amount is read as text, its decimal separator determined by the declared locale, and converted to
  integer minor units with the exponent of its currency. A value with more precision than the currency allows is refused, with
  the row and the value.
- Every record keeps its provenance: file name, file hash, row number, and the raw cell text for the fields that were parsed.
- Output: `{ records, columns, refusals, limits }` where `limits` states what the reader could not check.

**Layer 3: joining.** Records from different sources are joined on a declared key, and the join is explicit: a person sees how
many records matched, how many did not, and both sides of every unmatched record. A join that silently drops rows is the most
expensive defect in this class of product.

## 3. Evidence and explainability

Already the strongest part of the tree, and the design is right: every finding carries its references, its calculation in words,
its stored text, its state and its limits. What must be added for the product:

- **An evidence object with a stable shape** for every capability, not only findings: the sources (file, hash, row), the
  calculation, the inputs and their values, the confidence, and the explicit limit. Process findings and variance findings must
  carry the same shape as fee findings, or the product will have two kinds of truth.
- **Confidence, stated as a reason, never a score.** "Measured from your file" / "inferred from a rate you supplied" /
  "assumed because no rate was supplied". A number with no stated basis is a defect.
- **The limit, rendered next to the number**, not in a footnote: what this figure cannot prove, in one sentence a non-technical
  reader understands.
- **A client reference that is a position, not an id**: "finding 3" plus the rule name. No engine id, no rule code, no internal
  marker ever reaches a surface. This is now enforced by `test/e-web/client-surface.test.js`.

## 4. Connectors

**The boundary does not exist today.** 95 files under `src/` name Amazon, marketplace or Seller Central; the ten rules, the fee
dictionary, the readers and parts of the report wording are all Amazon-shaped.

The interface, in the smallest form that makes a second source possible without editing the Core:

```
connector = {
  id, version, label,
  detect(bytes) -> { matched: boolean, confidence, why },
  columns() -> [{ key, required, type, example }],   // what the connector needs from a file
  read(bytes, mapping) -> { records, refusals, limits },   // uses the neutral tabular reader
  events(records) -> [processEvent],                  // for Process Intelligence
  rules() -> [rule],                                  // declared, not coded into the engine
  vocabulary() -> { labels, categories }              // the only place a marketplace name may appear
}
```

The Core keeps: the record model, the join, the figure definition, the money type, the rule evaluator, the evidence model, the
report. The connector keeps: file shapes, column names, vocabulary, rule declarations, and the expected-value sources for its
own domain.

**Migration order**, cheapest first and each step independently shippable:

1. The neutral tabular reader, used by a new "generic CSV/TSV" connector. Nothing else moves. This proves the boundary works
   before anything depends on it.
2. The Amazon readers move behind `src/connectors/amazon/`, still calling the same parsing code, so behaviour is identical and
   the diff is a move.
3. The fee dictionary and observed value sets move to the connector.
4. The ten rules become declarations evaluated by one engine; Amazon's declarations live with Amazon.
5. Report and office wording takes its labels from the connector's vocabulary.
6. A second connector - a bank statement or an invoice export - is added and proves the Core never needed to change.

## 5. Component research before building

The client's standing decision: research what exists before writing anything. Candidates for the parts of this design that would
otherwise be written from scratch, with licence and verdict. Licences are stated from the projects' own documentation and must
be confirmed against the licence file in the repository at adoption time - a licence claim in a design document is not evidence.

| Need | Candidate | Licence (verify at adoption) | Verdict |
| --- | --- | --- | --- |
| CSV/TSV parsing with quoting and BOM | PapaParse | MIT | Adopt for the neutral reader's tokenising; small, mature, no dependency tree. Keep our own type inference and money reading on top: those are where correctness lives. |
| Spreadsheet files (.xlsx) | SheetJS community | Apache-2.0 | Adopt if a customer needs xlsx; it is the only mature browser-capable reader. Confirm the licence file and the distribution terms before shipping. |
| Large local joins and aggregation | DuckDB-WASM | MIT | Consider only if in-browser volumes exceed what the existing streaming reader handles. Adds several MB to the bundle; not for the first release. |
| Tables with sorting, filtering, virtualisation | TanStack Table | MIT | Adopt for the findings queue and any table over a thousand rows. Headless, so the design system stays ours. |
| Charts | Apache ECharts or Chart.js | Apache-2.0 / MIT | ECharts for variance and process charts (better at large series and richer axes); Chart.js if the bundle budget is tight. Decide on one, not both. |
| Component primitives (dialog, menu, combobox) | Radix UI primitives | MIT | Adopt if the product needs accessible primitives; otherwise our own components are small enough and carry no dependency risk. |
| Schema validation at the boundary | Zod | MIT | Adopt for validating connector output and API payloads at the edge, so a malformed connector cannot reach the Core. |
| Date parsing with explicit formats | date-fns | MIT | Optional. Our refusal rules matter more than the library: an ambiguous date must be refused, which is our code either way. |

What must **not** be adopted: any library that owns the money arithmetic, any ORM or schema layer that would replace the
existing record and evidence contracts, and any UI kit that would replace the design system. Those are the parts that carry this
product's guarantees.

## 6. What I would build first, and how it connects

1. **The neutral tabular reader and a generic CSV connector** - it is the piece that turns a fee auditor into a platform, and it
   is independently testable without touching the Core.
2. **The connector boundary with Amazon moved behind it** - a move, not a rewrite, so the ten rules keep behaving identically
   and the golden corpus proves it.
3. **The findings-to-decision path in the product**: from a finding, record a decision with a reason, see it in the client
   record. This is the smallest thing that makes the product a workflow rather than a report, and it is the accountant's missing
   half.
4. **The financial view**: totals by category and period, drill to findings, with the variance and the unexplained residual
   stated. This is the CFO's page and it is built entirely from data that already exists.
5. **Evidence everywhere**: the same evidence object for every capability, so Process and Management findings can be added by
   the other lane without inventing a second kind of truth.
