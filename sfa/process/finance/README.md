# Finance checks: allocation, reconciliation, duplicates, dangling references, net revenue

What this directory answers, for one seller's data: **does the money add up, and if not, where exactly
does it not, and what should the seller do about it.**

Everything here is pure. No I/O, no clock, no network, no third-party library, no floating point on
money. Every amount is an integer count of the currency's minor unit, and every result that carries an
amount carries it as the decimal string the platform contract asks for.

It is built on the settlement parser that already exists (`sfa/src/ingest/settlement.js`): net revenue
takes that parser's rows, not a re-reading of the file.

## Modules

| file | what it does |
| --- | --- |
| `money.js` | integer minor-unit arithmetic: exact decimal parsing, formatting, summing, and an exact split of one amount across weights |
| `findings.js` | the platform findings contract (v1), enforced: no finding without evidence rows and a calculation, no claim from a rate pack or an estimate, plain language only |
| `allocation.js` | one invoice settled by several payments, in any order, short or over |
| `reconcile.js` | one settlement against the invoices it should cover, and the fees those invoices said would be charged |
| `duplicates.js` | the same charge or payment twice: one id used twice, and one movement under two ids |
| `dangling.js` | a payment pointing at a bank transaction, a line pointing at a settlement, a refund pointing at a charge, that are not in the data |
| `net-revenue.js` | `computeNetRevenue(parsedSettlements)` -> `{ total, byOrder, residual, reconciles, issues }` |
| `audit.js` | one dataset in, one `invoiceguard.analysis-result.v1` envelope out |
| `synthetic.js` | the generator, with an independent ledger of the faults it injects |
| `hash.js` | SHA-256 for the dataset fingerprint, in plain JavaScript so it also runs in the page |

## Run the tests

    cd sfa/process/finance && node --test --no-warnings test/*.test.js

They are **not yet wired into `sfa/tools/run-tests.mjs`**, which only walks `sfa/test`. Wiring them needs
one line in `sfa/tools/lib/find-tests.mjs` (a file this lane does not own):

    walk(join(root, 'process/finance/test'));

Until that line lands, `npm run test:sfa` does not run these 90 tests, and a green run of it says nothing
about this directory.

## The result envelope

`auditFinances(dataset, { parsedSettlements })` returns the contract envelope: `schema`, `dataset`
(with `synthetic`, `label`, `sha256`, `rowCount`), `integrity`, `settlementAudit`, `netRevenue`,
`process`, `findings`. Four additive sections the contract has no shape for are included and can be
ignored by the platform: `totals`, `allocation`, `reconciliation`, `netRevenueDetail`.

A dataset is synthetic when `meta.synthetic` is true or its label says SYNTHETIC. **Both kinds are
checked.** A seller's own report runs through every check, because refusing it left the seller with no
allocation and no reconciliation on the only data that matters.

What changes is the claim, not whether the checks run. `dataset.validation` states it:

| field | generated data | a seller's own report |
| --- | --- | --- |
| `dataOrigin` | `generated` | `supplied` |
| `findingsCanBeClaimable` | `true` | `false` |
| `limit` | `null` | the sentence every finding then carries |

Every finding from a seller's own report gets that limit appended to `evidence.limits` and has its
status moved off `claimable` (`claimable` becomes `needs_review`), because these rules have been checked
against generated data only. `unclaimable(finding)` in `findings.js` does it in one place and
re-validates the result. The guard that stays is the one against claiming accuracy we have not earned;
the guard that stopped the checks running is gone.

## A reconciliation difference is a finding

`reconcileSettlement()` produces one finding per difference, in the contract shape, with a stable id,
the rows behind it, the arithmetic, the money and a plain next step. `reconciliation.differences` is a
summary that points at those findings by `findingId`; it is not a second description of the problem. A
page should render `findings` and use `differences` only to group or count them.

`DIFFERENCE_CODES` (exported from `reconcile.js`) holds the one plain sentence and one plain action for
each code, so nothing has to map codes to wording by hand. `reconcileSettlement()` refuses to emit a
difference whose code is not in that table, or whose finding wording has drifted from it.

## Conventions this code had to choose

The records do not settle these. Each is a decision the owner should confirm or overturn; each is
implemented in one place and covered by a test.

1. **Payments are processed oldest first** (received date, then id), so the answer does not depend on
   the order rows arrive in the file.
2. **A payment settles invoices only in its own currency.** No exchange rate is invented; a mismatch is
   reported and the money is not applied.
3. **A payment that names no invoice** goes to the oldest invoice that existed when it arrived and still
   has money owed, then the next. "Oldest" is due date, then issue date, then id.
4. **A payment that names invoices without amounts** is split across them in proportion to what is still
   owed, exactly (largest remainder, ties to the earlier invoice).
5. **A payment that names an invoice and an amount** is taken as recorded, even when the amount is more
   than the invoice: the extra shows as a credit on that invoice, because the record says it was applied
   there.
6. **Money beyond every open invoice is not dropped.** It is reported as money not applied, owed by the
   seller, with what to do about it.
7. **A payment that arrives before any invoice exists is a prepayment**, not a settled invoice.
8. **A duplicate copy is left out of the paid totals by id** (and a payment whose bank reference does not
   resolve is left out too), because a total must not count one movement twice. The record stays in the
   data and the finding names it.
9. **Settlement line amounts are signed as the report writes them** (money in positive, fees and refunds
   negative); invoice fee amounts and `refundedMinor` are positive magnitudes.
10. **A fee line with no order and no invoice is a fee of the account**, not an orphan line.
11. **A difference is reported only when it is not zero.** One minor unit is a difference; nothing is
    written off as rounding.
12. **Every money finding is `needs_review`, never `claimable`.** Claiming needs the fee schedule and the
    eligibility rules, which this directory does not hold. `claimable` is available to a caller that has
    them; the contract check refuses it for any basis other than observed.
13. **A bank reference is the identity of a movement.** Two events with the same reference are the same
    movement whatever their ids say; two different references are never merged. Without a reference, the
    same amount at the same moment is a medium-confidence duplicate, and the same amount on the same day
    is a low-confidence one.
14. **A finding with no money at stake** carries amount `0.00` with direction `unknown`, so the contract's
    money block is never absent.
15. **Shipping and gift-wrap charged to the buyer count with the principal** in net revenue; withheld tax
    is its own bucket; an amount name we do not recognise is kept in `other` and reported.
16. **Two currencies are never added.** A multi-currency dataset gets a total per currency and an issue.

## What this does not do

- It does not decide whether money is claimable from a marketplace: it reports differences between
  documents, and the limits field on every finding says what it does not prove.
- It does not convert currency, apply a fee schedule, or judge whether a fee is contractually right.
- It does not repair data. Nothing is dropped, merged or rewritten; every problem is reported with the
  record it sits on.
- It has not been run on a real settlement, an invoice or a bank statement yet. Every rule here was
  developed and tested on data generated by `synthetic.js`, so findings from a seller's own report are
  labelled unvalidated and are never claimable.

## Contract gaps found while building this

Reported to the platform lane rather than worked around silently:

1. `Finding.objects[].type` is limited to `order | settlement | sku | adjustment | shipment`. A payment,
   an invoice and a bank transaction have no type, so they travel as `events` (which take a free `type`).
   A financial finding should be able to name its payment.
2. `Money` is one decimal string, so a multi-currency total has no shape. This code emits `amount: null`
   plus `totalByCurrency` and an issue rather than adding currencies together.
3. The envelope has no place for per-currency totals or for the allocation and reconciliation detail, so
   they are additive fields here.
