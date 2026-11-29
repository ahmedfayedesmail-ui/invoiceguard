# Oversize lookup contract (workstream H)

Module: `src/oversize/lookup.js`, `lookupOversizeFee(input)`. Pure, synchronous, never throws on bad input (it returns `not_auditable`). Not yet wired into the engine.
Source of every number: `src/oversize/data/` (Amazon FBA Rate Card Europe, effective 2026-11-02, pages 6, 7, 8, 9). It prices only the card window 2026-11-02 to 2027-01-14.

## Input

| Field | Type | Meaning |
|---|---|---|
| `store` | `'UK' \| 'DE' \| 'FR' \| 'IT' \| 'ES'` | Marketplace. Anything else is `STORE_NOT_SUPPORTED`. |
| `sidesCm` | 3 numbers or decimal strings, cm | Packaged item sides in any order. The lookup sorts them. Positive, no commas, no exponents. |
| `unitWeightKg` | number or decimal string, kg | Unit weight of the packaged item. Picks the tier. The lookup works out dimensional weight itself (L x M x S / 5000). |
| `chargeDate` | `'YYYY-MM-DD'` | Date of the charge. Decides the card window and peak (UK and DE only, 2026-10-15 to 2027-01-14). |
| `category` | `'selected' \| 'not_selected' \| 'unknown'`, default `'unknown'` | Whether the item is in a selected category (card footnote 3). Must come from the seller or Fee Preview. The lookup never infers it. `unknown` always gives `not_auditable`. |
| `program` | `'CEP' \| 'DE_only'` | Required when `store` is `'DE'`, ignored otherwise. |
| `unitWeightUncertaintyKg` | optional, non-negative decimal, default 0 | Measurement uncertainty on the unit weight. If the tier changes anywhere inside weight plus or minus this value the result is `TIER_AMBIGUOUS_WITHIN_UNCERTAINTY`. Leave it unset unless the engine has a real measurement error. Amazon states no tolerance. |
| `network` | optional, only `'local'` | Any other value is `NETWORK_NOT_SUPPORTED`. |

## Output (every call)

- `status`: `'computed' | 'held_conflict' | 'not_auditable'`.
- `fee`: `{currency, minor, amount}` (integer minor units, `amount` like `"6.30"`) when `computed`, else `null`. GBP for UK, EUR otherwise. Never compare across currencies.
- `range`: `{currency, min: {minor, amount, ...}, max: {...}}` when `held_conflict`, else `null`. It is the spread of every reading, not an estimate.
- `readings`: `[{label, currency, minor, amount}]`. Each way of reading the card that was computed. Empty on `not_auditable`. For display only, never sum them.
- `reasons`: `[{code, text, detail?}]`. Empty when `computed`. Always at least one when not. `text` is plain English and safe to show a seller.
- `tier` (string or null), `shippingWeightKg` (string, or `null` with `shippingWeightKgReadings: [..]` when dimensional weight rounding gives several), `shippingWeightBasis` (special oversize and selected categories use unit weight).
- `table`: `{document, url, effective, pages}`. Always cite it. Empty `pages` means no table was reached.
- `inputs`: normalised echo (sorted sides, peak flag). Absent on early refusals.
- `excludes`: add-ons not in the fee (fuel and logistics surcharge, lithium or hazmat 0.10). Never add them in.
- `assumptions`: card readings the lookup had to make (Special oversize bands, selected-category tier order). Show to anyone checking the number.
- `conditional`: only on `CATEGORY_UNKNOWN`: `{hypothetical: true, assumes, status, tier, fee, range}`. Never use it as the result.

## Statuses

- `computed`: terminal. Every reading agrees to the cent. Safe to compare against the charge.
- `held_conflict`: held. The card or its rounding does not decide the fee. Show `range` and `reasons`. Never claim a discrepancy or an amount from it. Reasons: `CARD_CONFLICT`, `ROUNDING_NOT_STATED`, `DE_ONLY_SURCHARGE_UNDECIDED` (DE-only is never `computed`). Becomes decidable only if the card's rule is learned.
- `not_auditable`: no number. Terminal until an input is supplied or the data grows. Some codes are fixable by the caller (`CATEGORY_UNKNOWN`, `PROGRAM_UNKNOWN`, `DATE_INVALID`, `INPUT_INVALID`).

## NOT_AUDITABLE codes

- `ITEM_SIZE_UNKNOWN`: neither sides nor unit weight were supplied. The settlement file never carries them, so this is the code that runs on every row built from settlement data alone.
- `INPUT_INVALID`: an input is missing or not a plain positive number or valid value.
- `STORE_NOT_SUPPORTED`: only UK, DE, FR, IT and ES have columns read and checked.
- `PROGRAM_UNKNOWN`: Germany has CEP and DE-only columns, so the programme must be known.
- `DATE_INVALID`: the charge date is missing or not a real date.
- `DATE_BEFORE_CARD`: before 2026-11-02 rates were different (changes on 2025-12-15 and 2026-02-01) and those tables are not read.
- `DATE_AFTER_CARD_WINDOW`: after 2027-01-14, no later card has been read.
- `NETWORK_NOT_SUPPORTED`: EFN and Remote Fulfilment columns are not read.
- `CATEGORY_UNKNOWN`: Amazon assigns the category per item, so which table applies is unknown.
- `SELECTED_CATEGORY_TOO_LARGE`: selected-category items above Large Parcel 2 or 11.9 kg have no table in the data.
- `NOT_OVERSIZE_STANDARD_PARCEL`: the item is parcel-sized and not a selected category, so use the standard fulfilment pack.
- `GIRTH_DEFINITION_NOT_IN_DATA`: the item may be Special oversize by girth, and the card does not define girth.
- `TIER_AMBIGUOUS_WITHIN_UNCERTAINTY`: the tier changes inside the stated weight uncertainty.
- `DIM_WEIGHT_ABOVE_TIER_LIMIT`: dimensional weight exceeds the card's limit for the tier.
- `CELL_NOT_ON_CARD`: the card has no value for this store and tier (CEP has no Special oversize).

## Wiring (A)

```js
import { lookupOversizeFee } from '../oversize/lookup.js';
const r = lookupOversizeFee({ store, sidesCm, unitWeightKg, category, program, chargeDate });
```

```js
// computed: compare r.fee.minor with the charge. Otherwise: no verdict, one not-auditable line.
const line = r.status === 'computed' ? null : { kind: 'not_auditable', code: r.reasons[0].code, text: r.reasons.map((x) => x.text).join(' '), range: r.range, table: r.table };
```

Never set `claimable` from a `held_conflict` or `not_auditable` result. When `r.status` is `computed` and the charge differs, the finding is a fee check against `r.table`, not a proven discrepancy.
**Settlement data alone can never reach a computed result.** A settlement file has no item dimensions and no weight. Called without them, the lookup returns `not_auditable` with `ITEM_SIZE_UNKNOWN`, `fee: null`, `range: null`, no readings. That branch is the one that runs on every real file, so do not wire this expecting a fee on every row. A computed or held result needs sides and unit weight from Fee Preview or the seller, plus the category, plus the programme for Germany. Pass nothing in place of missing sizes: a zero, an estimate or a default would be a guess and the lookup refuses those as `INPUT_INVALID`.
