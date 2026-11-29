# Rule pack schema: proposal reconciled to ARCHITECTURE-V2 section 2.7

Status: the shipped tier packs follow section 2.7 exactly. This file lists (a) the extra fields the packs carry that 2.7 does not name, (b) what 2.7 cannot express and what the data needed, and (c) the non-tier pack kinds. Anything under (a), (b) or (c) is an interface decision for Integration, not something rules changed unilaterally. Loader change = interface change: decide once.

## A. Fields the packs carry beyond 2.7 (documentary; the validator should accept and normalise them away, or keep them for the UI)

| Field | Meaning | Used by |
|---|---|---|
| `validFrom`, `validTo` | Day range Amazon states for the values. `expiresOn` equals `validTo`. | UI, and the future period check (B1) |
| `publishedOn`, `accessedOn` | When Amazon published, when we read it | UI source line |
| `sourceUrls` | Array of the exact URLs read | UI |
| `confidence` | `high`, `medium`, or free text for a mixed case | UI, held or flagged |
| `feeType` | `fba-fulfilment-standard`, `fba-fulfilment-low-price` | selection |
| `notes` | Array of plain sentences: what the pack does not cover | UI "what this does not prove" |
| `tiers[].sourceRef` | Page in the source (2.7 already names it) | UI |

Request: the validator must not reject unknown top-level keys, otherwise every pack here is held.

## B. What 2.7 cannot express (needs a decision; data is ready)

1. **Validity start.** `reviewedOn` and `expiresOn` only. Peak and non-peak UK and DE fees differ and Amazon states the periods (2026-01-15 to 2026-10-14, 2026-10-15 to 2027-01-14). The loader compares `asOf` (newest posted day) with `expiresOn` only. Proposal: `validFrom`, and `lookupFee(pack, sides, weight, atDay)` returns held-with-reason when `atDay` is outside the range; D9 and D4 pass each fee line's own day. Until then the non-peak packs are held for any file that runs past 2026-10-14, which is safe but loses history.
2. **Two weights.** Oversize tiers are chosen by unit weight and box size, and priced by shipping weight (greater of unit and dimensional weight, L x W x H cm / 5000). 2.7 has one `maxWeight`. Proposal: `lookupFee(pack, sidesCm, unitWeightKg)` computes shipping weight itself when the pack has `"dimWeightDivisor": 5000` and a per-tier `weightBasis` of `"unit"` or `"greater_of_unit_and_dim"`, with `maxUnitWeight` and `maxDimWeight` on each tier. The shipped packs avoid the problem by leaving oversize out. The parcel tiers work only if the caller passes shipping weight.
3. **Base plus step starting mid-band.** The "selected categories" parcel table is "base fee for the first 100 g, plus a step for each additional 100 g". `perExtra` adds per started step above `overWeight`, and the first band must start at 0, so the first 100 g would be charged a step. Proposal: allow `perExtra.afterWeight` (default `overWeight`).
4. **Choosing between packs for one marketplace.** Standard, Low-Price, selected-category parcel, peak, non-peak, DE CEP and DE only are all valid for the same marketplace pattern. The engine takes one pack. Proposal: a `selector` object on each pack (`{"priceAtOrBelow":20,"currency":"GBP","categoriesExcluded":[...]}` and `{"germanyColumn":"CEP"}`) that the engine reads from the Fee Preview and seller answers, or the UI asks the seller. Do not guess between packs.

## C. Non-tier pack kinds

These do not have `tiers`. `schemaKind` says which. The validator for each kind should require `source`, `reviewedOn`, `expiresOn`, `currency`, `marketplacePattern`. No loader exists for them yet; the engine workstream decides which detector reads them.

| `schemaKind` | File | Shape |
|---|---|---|
| `rate_table` | `<mk>/storage-monthly`, `storage-utilisation-surcharge`, `aged-inventory-surcharge` | `rateTable` with unit and rates |
| `surcharge_rate` | `<mk>/fuel-logistics-surcharge` | `ratePct`, `appliesFrom`, `base` |
| `referral_rates` | `<mk>/referral-fee` | `categories` map of models, `perItemMinimum`, `mediaClosingFee` |
| `claim_windows` | `us/claim-windows` | `windows[]` with `claimType`, `days` or `months`, `startsFrom`, `validFrom` |

### Worked examples (all taken from the shipped files)

**Tier table with bands** (`uk/fba-fulfilment-standard-uk-peak.json`, abridged):
```
{ "schemaVersion": 2, "currency": "GBP", "marketplacePattern": "amazon\\.co\\.uk",
  "units": {"dim": "cm", "weight": "kg"},
  "tiers": [
    { "name": "Light envelope", "maxLongest": 33, "maxMedian": 23, "maxShortest": 2.5, "maxWeight": 0.1,
      "feeBands": [ {"overWeight": 0, "upToWeight": 0.02, "fee": 1.83}, {"overWeight": 0.02, "upToWeight": 0.04, "fee": 1.87} ] },
    { "name": "Large envelope", "maxLongest": 33, "maxMedian": 23, "maxShortest": 4, "maxWeight": 0.96, "fee": 2.79 } ] }
```
(One of `fee` and `feeBands`, as 2.7 says. The Standard envelope tier starts its first band at 0 although a lighter item lands in Light envelope first.)

**Surcharge** (`uk/fuel-logistics-surcharge.json`, abridged):
```
{ "schemaKind": "surcharge_rate", "currency": "GBP", "marketplacePattern": "amazon\\.co\\.uk",
  "ratePct": 2.0, "previousRatePct": 1.5, "appliesFrom": "2026-11-02", "base": "fulfilment fees" }
```
D6 today takes `ratePct`, `startDate`, a pattern and a source from the seller. A pack would fill rate, start and source; the pattern for the surcharge line stays unverified because Amazon publishes no description string.

**Referral** (`uk/referral-fee.json`, abridged):
```
"categories": {
  "Amazon Device Accessories": {"model": "flat", "pct": 45},
  "Baby Products": {"model": "threshold_whole_price", "upTo": 10, "pctUpTo": 8, "pctAbove": 15},
  "Automotive and Powersports": {"model": "marginal", "segments": [{"upTo": 45, "pct": 15}, {"upTo": null, "pct": 9}]} },
"perItemMinimum": 0.25
```
`threshold_whole_price`: one rate on the whole price chosen by where the price falls. `marginal`: each rate applies only to the slice of the price in its band. Fee is the greater of the percentage amount and `perItemMinimum`.

**Storage** (`uk/storage-monthly.json`, abridged):
```
"rateTable": {"unit": "GBP/ft3/month", "rates": {"standard_size_all_other_categories": {"JanSep": 0.76, "OctDec": 1.51}}}
```
Not recomputable from settlement files (no daily volume).

**Claim window** (`us/claim-windows.json`, abridged):
```
{"id": "us-safet-seller-fulfilled", "days": 30, "validFrom": "2026-02-16",
 "startsFrom": "the later of the return delivery scan and the refund date; for lost shipments the last scan event"}
```
`months` windows carry `days: null`; the engine claim-window input takes days, so either convert with a stated rule or add month support.
