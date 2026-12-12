# Spec: referral fee category source and string precedence

## Reachable in this version (feat/sfa-v2 @8eafb47, per the main agent's report of A's engine)
One state only: referralCategoryStatus = not_determinable, referralCategory = null, reason code HELD_REFERRAL_CATEGORY. No category map is consulted. No pack id or pack date exists for D5. The rest of this document is SPECIFIED BUT UNREACHABLE: referralCategoryStoreNotRead, referralCategoryNotMatched and the exact-match compute path cannot occur today. Condition that makes them reachable: a real Fee Preview file whose current-fee-category values equal the published pack names (US first; EU only when a real EU file shows its columns and values). Do not describe any of them as a capability of this version.

Status 2026-11-29. Sources: Amazon US Fee Preview help page (https://sellercentral.amazon.com/help/hub/reference/external/201115050?locale=en-GB), packs/<mkt>/referral-fee.json (verification.categoryAssignment), seller-facing-strings.json.

## Facts
- Amazon assigns one fee category to each ASIN. We found no product-to-category list in the pages we read (category guidelines pages not read), so we do not know whether one exists. The settlement file has no category.
- The US Fee Preview report documents per-SKU columns current-fee-category, future-fee-category, future-fee-category-effective-date and estimated-referral-fee-per-unit.
- No page listing the Fee Preview columns could be read for UK, DE, ES, FR or IT (empty shells or no column table). EU columns are unverified.
- The values of current-fee-category are not published as a list. The pack category names are verified (52 names, identical for UK, DE, FR, IT, ES, from Rate Card Europe pages 28 to 30; 38 names for the US referral fee page).

## The route out
- The first and only usable category path today is the US. It works when a seller uploads a Fee Preview whose current-fee-category value equals one of the 38 US pack names exactly.
- The EU path, Spain included, opens only when a real EU Fee Preview file shows its columns and values. The check is then a name comparison: the value against the 52 published names, exact equality after trimming spaces, no case folding, no rewriting of punctuation or ampersands, no similarity. If the values are localised (Spanish, German, French, Italian), no match is possible until Amazon publishes a bilingual list or the pack gains a verified local-name column.
- A real file is the only way to settle both open points (columns present, values equal the names). Until then the limitation stays and the output says so.

## String precedence (first match wins)
1. referralCategoryUnknown: no Fee Preview loaded, or the file has no current-fee-category column.
2. referralCategoryStoreNotRead: the store is UK, DE, ES, FR or IT and its Fee Preview columns are unverified. (Applies before step 3 because no value for an unverified store may be trusted.)
3. referralCategoryNotMatched: a value is present and does not equal a pack category name exactly.
4. Computed: the value equals a pack category name exactly. Then the expected referral fee is computed from the pack formula (flat, marginal or threshold_whole_price) on the total price, or compared to estimated-referral-fee-per-unit. Never computed on any other path.
Order note: steps 1 and 2 can both apply in the EU; 1 wins, because there is nothing to read. Once a store's columns are verified, step 2 is removed for that store in the pack data, not in code.

## What a computed result must say
The category came from the seller's Fee Preview (a current-state report that may be up to 72 hours old, Amazon help 201115050), not from the settlement file. The referral basis is the total price including shipping and gift wrap (card pages 28 to 30), which the settlement's Principal line does not include. Name the pack, its source and its effective date.
