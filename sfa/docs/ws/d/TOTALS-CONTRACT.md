# Totals cell contract (D reads, A emits)

Per currency under `report.totals.byCurrency.<CUR>`:

- `claimable`: `{ ready, blocked }`. Each is `{ money, minor, count }`, `minor` an integer in minor units. claimable = ready + blocked only.
- `needsReview` and `estimate`: each `{ money, minor, count }`. Never added into claimable.

Three numbers for the seller: ready (claimable.ready), blocked (claimable.blocked, real money that needs a seller action first), held (needsReview, not claimed). The claimable headline is ready only; blocked and held are named beside it, never summed in.

D also reads plain numbers for ready/blocked (major units) so a gate that emits them is not read as zero, but `{money, minor, count}` is the contract. D exports `held` as a copy of needsReview.
Status: report.md and totals are read from this shape; the headline wording change (ready only) is the next step.
