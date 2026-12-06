# Track B: reuse, adapt, integrate, build

The question this page answers: for each capability the product needs, do we reuse something that exists, adapt it, integrate a
third party, or build it ourselves, and what is the evidence for that call in this repository today.

Four labels, and nothing in between:

- **Reuse**: the repository already does this and a test fails if it stops. The call is to keep it and point the product at it.
- **Adapt**: the code exists but its shape serves another purpose, so it is changed rather than kept as it is.
- **Integrate**: it belongs to a system outside this repository (a marketplace, a bank, a tax authority) and the work is the
  connection, not the logic.
- **Build**: it does not exist here and nothing outside provides it.

A row may only say Reuse or Adapt when it names the file and the test. A row that cannot name them says Build.

## The table

| Capability | What exists today (file, test) | Gap | Call | What others do, with the label the source gave it | Why |
| --- | --- | --- | --- | --- | --- |
| Read a seller's settlement file and apply fee rules | `src/ingest/*`, `src/engine/*`, run through `src/server/check-run.js`; the office gate and the journey click it end to end (`test/journey/app-journey.ui.test.js`) | None for the formats the reader knows; an unknown format is refused with a reason | Reuse | A2X is the reference implementation for settlement-to-ledger, one summary per settlement split by marketplace and tax rate with the source file attached (D, financial-ops report, read Dec 5 2026); Link My Books does the same with a VAT audit trail (D, same report); Dext and AutoEntry are capture only and priced as a commodity (D, same report) | It is the product's core, tested on generated files and on the split corpus |
| Evidence pack for a run, hashes of the files read | `src/report/bundle.js`, `src/server/run-files.js`; `test/server/run-files.test.js`, `run-files.http.test.js` | No retention policy: a run's inputs are kept indefinitely | Reuse | Link My Books offers a full trail download, Webgility a per-entry trail, Taxilla an immutable trail (D, financial-ops report); A2X Subledger opens any settlement down to source rows with timestamps (D, same report) | The pack and the stored report are the same bytes, and a re-run is refused if a kept file's hash changed |
| Decisions on findings, with who and when | `src/office/decisions.js`, `src/office/store.js`; `test/office/store.test.js` | None known | Reuse | Webgility routes an exception to a named owner before posting (D, financial-ops report); Synder Organizations, Dext client admin and A2X teams record a role per client (D, same report); Odoo writes field-level tracking into each record's chatter (D, enterprise report, read Dec 5 2026) | Append-only, hashed into the log, and a tampered line fails the load |
| Sign-off, blockers, four eyes | `src/office/signoff.js`; `test/office/signoff.test.js` | None known | Reuse | TaxDome automates pipeline stages and moves a case on when every action item in a stage resolves (D, enterprise report); Xero Practice Manager has job milestones (D, same report); approval with user and time appears in Synder and Dext (D, financial-ops report) | The checklist is in the record, so the page cannot invent a cause |
| Confirmation that a file set is one settlement | `src/office/confirmations.js` and the surface on the client page; `test/server/confirm.ui.test.js`, `test/journey/app-journey.ui.test.js` | None known | Reuse | The nearest documented thing is A2X splitting a settlement at month end with a carried-forward balance so the second entry matches the single deposit (D, financial-ops report, support page 1 Jul 2026). No product in the four reports asks a person to confirm that files are complete parts of one settlement: absent from all four, so I on the comparison and U where a report did not look | Both sides are on the page and the figures after each are the engine's |
| A page a client can read, print or save | `src/office/client-report.js`, `/admin/clients/<id>/report`; `test/server/client-report-page.ui.test.js`, `test/office/client-report-money.test.js` | It shows the record's own figures; the cited rows stay in the evidence pack | Reuse | Link My Books ships branded client reports and a practice dashboard (D, financial-ops report); TaxDome leads with a client app it calls rated 4.9 stars and used by six million clients (vendor claim: U on both numbers, enterprise report); Pennylane shows portfolio attention points (D, same report) | One renderer for the page and the packet, and its sentences are guarded against contradicting its rows |
| Roles, scopes and refusals | `src/office/permissions.js`, `src/server/authz.js`; permission tests, `test/server/admin-ui.test.js` | None known | Reuse | Odoo documents User, Administrator and Light with groups and admin-only edits (D, enterprise report); Karbon sells user permissions only from its Business tier (D, same report); Casbin (Apache-2.0) is the policy option the report names, licence not re-verified (U) | One route table; a refusal is audited and reads as a sentence |
| Process Intelligence: stages, cycle time, rework | `src/office/process-lens.js` (`STAGE_DEFS`, cases, reopen counts), `src/server/lens-bridge.js`, `/admin/process` | It reports from the record the office already has; it does not measure a process the office runs elsewhere | Adapt | Celonis, Power Automate Process Mining, UiPath, Signavio and ABBYY Timeline all ship process maps, variants, per-step duration and conformance against a reference model (D, process-intelligence report, read Dec 5 2026, each with its vendor doc URL); Apromore Core is archived and unmaintained (D on the archive, I on "do not build on it"); no product in the practice-management set exposes cycle time or rework as a product (I, enterprise report) | The event model is the office's own record, so the lens reads it rather than a mining engine's log |
| What needs a person, ordered | `src/office/attention-inbox.js` (`buildInbox`) | None known | Reuse | Webgility's pre-post validation gate with exceptions routed to an owner (D, financial-ops report); Dext Data Health names checks, weights and a score (D, same report); the UX findings put exceptions first, one screen per decision, the raw source beside the interpretation, confidence with a human override (D as research findings, e-invoicing and UX report, read Dec 5 2026) | The order is by strength of evidence, not by amount, and the page says so |
| E-invoices: read, validate against their own arithmetic, track | `src/einvoice/*`, the client's invoices page; `test/einvoice/*`, `INV-PAGE-1` | Spain only; no filing, no compliance claim | Adapt | KoSIT validator (Apache-2.0), Mustangproject (Apache-2.0) and phive/ph-schematron (Apache-2.0) validate EN 16931 and Peppol BIS against the official ConnectingEurope Schematron (D, e-invoicing report); Facturae 3.2.2 has an official XSD but the report read no licence statement (U); no mature invoice-and-payment status tracking tool was verified (U), while Spain makes status reporting an obligation from 6 Oct 2027 for large filers and 2028 for the rest (D, AEAT calendar and Order HAC/1028/2026 in that report) | The reader and the ledger are ours; market rules change and are versioned in `src/einvoice/registry.js` |
| Bank and ledger data | Nothing in this repository | The whole connection | Integrate | Xero and QuickBooks publish OAuth APIs (D, financial-ops report); A2X, Link My Books and Bookkeep all connect to them (D, same report); Xero's Practice Manager API needs partner registration and a security self-assessment before scopes are granted (D, enterprise report) | It belongs to the bank or the accounting package, not here |
| Marketplace report formats beyond the ones the reader knows | `src/data/report-schemas.js` matches the schemas it knows; anything else is refused as unknown | A new format is a reader change, not a connection | Build | A2X and Link My Books cover Amazon and multi-channel settlement formats (D, financial-ops report); that report's own read is that the product is the exception queue and the trace, not the connector (I, same report); no outside service parses an arbitrary marketplace format for us (U) | No outside service parses these for us, and a wrong parse is a wrong figure |
| Sending anything to a marketplace or a client automatically | Nothing, and nothing planned | - | Build | None of the four reports documents a tool that files or sends to an authority on the office's behalf without a person in the loop; the Spanish submission route is issuer-side and AEAT publishes its own WSDL and error list (D on publication, U on any open-source library, e-invoicing report) | Out of scope for this phase: nothing is sent, filed or claimed from the product |

## Process Intelligence, ranked by what an accounting office would pay for

The order is value to the person running the office. Each line says what the repository can already answer, so the ranking is about
worth, not about what is convenient to build.

1. **Where the month goes** — cycle time per client and per period, from the record's own events. Answerable today from
   `src/office/process-lens.js`. This is the question an owner asks first: which clients eat the month.
2. **How much of it is waiting on the client** — the share of elapsed time in `ask_client`. Answerable today; it turns "my clients are
   slow" into a number the office can show the client.
3. **Rework** — how often a period comes back after review, from Changes Requested and reopen events. Answerable today; it is the
   measure that makes four eyes worth having.
4. **Touch time against elapsed time** — how much of a period's life is a person working on it. Partly answerable: the record holds the
   events, not the minutes. It needs time tracking, so it comes after the first three are in use.
5. **Bottleneck by stage** — which stage holds the most cases longest. Answerable once there are enough cases; `MIN_CASES = 5` already
   refuses to report below that, which is the honest behaviour.
6. **Comparing one client against another** — the one an office will ask for and the one most likely to mislead, because clients differ
   in file quality. It stays out until the first five are used on real periods.

## Where the competitor column comes from

Four research reports handed over on Dec 5 2026, each read by its own team that day and each carrying its own D / I / U labels:
process intelligence (Celonis, Signavio, UiPath, Power Automate Process Mining, Apromore, ABBYY Timeline), Spain e-invoicing and UX for
accountants, enterprise and practice management (Karbon, TaxDome, Financial Cents, Xero Practice Manager, Holded, Pennylane, Sage, Odoo,
Metabase), and financial operations (A2X, Link My Books, Dext, AutoEntry, Bookkeep, Synder, Webgility, Taxdoo, Fiscamazon, Creafin,
KudTax).

The label travels with the claim: D where the report cited the vendor's own documentation or a dated public page, I where the report
itself inferred, U where it could not source the claim. Two consequences are deliberate. TaxDome's "six million clients" stays U because
it is the vendor's marketing. The claim that no product asks a person to confirm a file set is one settlement is I, not D: absence from
four reports is not evidence of absence in the market.

What the reports could not settle, and this table does not pretend to: Celonis, Signavio, Disco and ABBYY list prices (U) and retention
rates for any of these products (U). The e-invoicing report also warns that some third-party country pages are stale against AEAT, so the
Spain dates here come from AEAT and the BOE, not from aggregators.
