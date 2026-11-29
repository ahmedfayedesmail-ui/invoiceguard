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

## D. Held-with-reason strings (engine and UI use these exact strings)

| Code | Exact reason string | When |
|---|---|---|
| `HELD_US_TIERS` | "US FBA size tiers and fulfilment fees could not be verified from a public Amazon source, so no US tier check was run." | any US tier or fee-delta check |
| `HELD_OVERSIZE` | "Oversize fees depend on unit weight and shipping weight, which the rule format cannot hold yet, so this SKU was not checked." | SKU exceeds large-envelope/standard-parcel limits |
| `HELD_LOW_PRICE` | "This SKU may qualify for Low-Price FBA rates. Its eligibility depends on price and category, so the standard rate was not applied." | price at or below the Low-Price threshold |
| `HELD_PARCEL_CATEGORY` | "This SKU may be in a category with separate parcel rates. The category is not known, so it was not checked." | category unknown or in the card's list |
| `HELD_PERIOD` | "The rule pack does not cover this date (peak and non-peak rates differ), so this line was not checked." | fee day outside validFrom..validTo |
| `HELD_DE_COLUMN` | "Germany has two rate columns (CEP and Germany-only). Which applies to this seller is not known." | DE without seller answer |
| `HELD_CLAIM_WINDOW_CONFLICT` | "Amazon sources disagree on the filing window for this claim: {figure A} ({source A, date}) versus {figure B} ({source B, date}). No deadline was calculated. Check Seller Central before relying on either." | any window with status "conflict": US SAFE-T (30 vs 60 days), US lost/damaged (60, 61, 18 months), US removals (18 months vs 15 to 75 days), UK/EU (60 days vs 18 months, 45 days) |
| `HELD_REFERRAL_CATEGORY` | "The referral fee category for this SKU is not known, so the rate change was not judged." | no category map entry |
| `HELD_STORAGE` | "Storage fees depend on daily volume, which settlement files do not contain, so they were not recomputed." | storage lines |
| `HELD_SURCHARGE_PATTERN` | "Amazon publishes no description for the fuel and logistics surcharge line, so it was not matched to the rate." | unmatched surcharge |

Every held case shows as a visible row with its string and the evidence that would unblock it. Never a silent skip.

## E. Seller category map for capability 4 (referral rate change)

What Fee Preview gives (SCHEMA-VERIFIED.md section 2): `product-group`, `your-price`, `estimated-referral-fee-per-unit`. `product-group` is Amazon's internal product group, not the referral fee category, and no Amazon source maps one to the other. `current-fee-category` is not an official column. So Fee Preview cannot supply the category on its own.

What it can supply: an implied rate = `estimated-referral-fee-per-unit` / `your-price`. It can be matched against the candidate rates in `referral-fee.json` as a hint only, never as the category. Several categories share rates (15% is common), so a match proves nothing.

Proposed seller-supplied map (CSV or JSON, one row per SKU or per product-group):

```
sku,marketplace,referralCategory
ABC-1,amazon.co.uk,Baby Products
```
- `referralCategory` must equal a key in that marketplace's `referral-fee.json` `categories` (the UI offers a dropdown of those keys; free text is rejected).
- Minimum: one row per SKU that the seller wants judged. Rows can be keyed by `product-group` instead, if the seller confirms one group is one category. SKUs with no row get `HELD_REFERRAL_CATEGORY`.
- Source for the seller: the category shown on the listing in Seller Central. The map is the seller's statement, recorded as such, with its date; it is not Amazon-verified.
- With a map entry, the engine computes expected fee = rule(price) (greater of the percentage and `perItemMinimum`) and compares it with `estimated-referral-fee-per-unit` and with the settlement referral line. A difference is reported as a mismatch to check, not as an Amazon error.
