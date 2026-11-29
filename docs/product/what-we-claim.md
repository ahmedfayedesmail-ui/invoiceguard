# What we claim, and what we refuse to claim

Canonical claims policy for every seller-facing string (report, page, email, error text, test fixtures that render to a seller). Written 2026-11-29 by the rules researcher. The machine-checkable part is docs/product/forbidden-claims.json. Where a refusal cannot be a string test, the reviewer check is given.

## The promise

**A line we did not flag was either consistent with a published rate or was not one we can check, and the report says which.**

Every refusal below follows from this sentence. "Not flagged" never means "correct".

## The allowed sentence (Spanish store; adapt the store, dates and fee types per marketplace)

> We check your fee lines against the fulfilment rates, referral rates and fuel and logistics surcharge rate that Amazon has published for Amazon.es. Our fee tables start on 1 February 2026. We cannot read every fee type in your settlement file, and we flag what we could not check instead of guessing. A line we do not flag was either consistent with a published rate or was not one we can check; the report says which.

Per store, take the start date from the pack validFrom values in sfa/src/rulepack/packs/<store>/ (ES 2026-02-01, DE non-peak 2026-01-15) and the fee types from what the engine reaches, not from the pack list. Describe the source ("published by Amazon, card effective date X") and the limits together, up front, never in a footnote. If a claim needs "probably", cut it.

## Refusals

Each has: the refusal, why, and the check. String tests are in forbidden-claims.json (case-insensitive substring or regex, applied to every language we ship; add translations of each string when a language is added).

1. **No verdict of correctness.** Never say fees are correct, verified, fine, or that no errors were found. Only "no difference from a published rate in the lines we could read". Why: unchecked lines exist. Check: string list (V1).
2. **No claim to recognise EU settlement fee names.** We found no list of settlement description strings in Amazon's developer documentation, rate cards or repo issues (Seller Central help pages could not be read, so absence there is unknown), and we hold no observed EU spellings. Matching is by structure. Anything unrecognised is listed as unchecked. Check: reviewer confirms that no seller text names a specific EU description string as "recognised" or "known", and string list (V2).
3. **No coverage outside our dates.** ES: before 2026-02-01. DE: before 2026-01-15. Also the Jan 15 to 31 envelope rows. Check: report test that a charge dated outside a pack window is shown as "not checked: outside our fee tables" and never as consistent.
4. **No "Amazon's rates were unchanged".** Cards carry no version string or change log, so reissue cannot be told from republication. Allowed: "we hold fee rules for this period". Check: string list (V4).
5. **No claim deadline or document list for ES and DE.** The Amazon PDFs show a "remeasure" appeal route only. Say "we have not confirmed your deadline; check Seller Central". No countdown and no "possibly expired" verdict for ES or DE. Check: reviewer opens the ES and DE claim output and finds no deadline, days left or expiry wording unless it states it is unconfirmed (V5).
6. **No cent-accuracy claim for the fuel and logistics surcharge.** Amazon does not say whether it is its own settlement line or inside the fulfilment line. Test with and without it only. Check: string list (V6).
7. **No claim that Low-Price FBA, oversize, apparel or grocery weight tables, or peak outside UK and DE were checked, unless the engine reaches them in that run.** Oversize lookup is specified but unreachable. Low-Price needs price and eligibility the file does not carry. Check: coverage text is generated from what the engine reached in the run (a per-run list), never from the pack list; reviewer compares a run where oversize SKUs exist against the output.
8. **No per-category referral verdict.** D5 is held. Check: report test that referral lines carry the held status (V8).
9. **No suggestion that our thresholds (5% and 0.10) are Amazon's, or that smaller differences do not matter.** Say the thresholds are ours, and show the total of suppressed differences per currency. A systematic-error detector is not built. Check: string list (V9) and a report test that the suppressed total is shown per currency.
10. **No decimal-comma amount treated as safe until the parser check passes.** Check: a fixture test with "95,00" and "1.234,56" asserting the parsed number, and a reviewer check that an unparsable amount is "unchecked", never zero.

## Additional refusals (2026-11-29, from the engine and parent review)

11. **No implication that we know the seller's tier or expected rate, unless the file or the seller's own input supplies dimensions and weight.** A settlement row carries the fee, not the item's size or weight. Without a Fee Preview or declared dimensions we cannot name the size tier a fee was charged under. We can say an amount matches no rate we hold for their marketplace and date. We cannot say which rate should have applied. Check: string list (V12) and a reviewer check that any "expected fee" or tier name in seller text is traced to dimensions from the file or the seller.
12. **Say "not a rate we hold", never "not a published rate".** Our packs are narrower than Amazon's schedule, so an amount that matches nothing we hold may be a published rate we do not hold. Allowed: "this amount matches no rate we hold for your marketplace and date". Forbidden: any phrasing that treats our pack coverage as Amazon's complete schedule. Check: string list (V11).
13. **Fee-name wording.** Allowed: a fee name was "seen in other sellers' reports". Forbidden: that it is "Amazon's fee name", or that we recognise a Spanish store's fee names (we hold zero Spanish observations; see docs/research/settlement-strings-observed.md). The string list is a tolerant recogniser, never an enumeration. Boundary of that research: strings only. It does not license trusting any third-party fee amount, meaning or rate. Check: string list (V2, V13).
14. **Accepted file format.** We accept the Flat File V2 settlement report (report type GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2, tab-delimited). From 2026-11-11 Amazon removed the older XML and flat file settlement reports for all marketplaces, so a seller cannot produce one now; a seller holding an old export must be told why it will not open and where to get V2 (Seller Central, Payments, All Statements, Download Flat File V2). Do not say we accept "any settlement report". An importer that cannot read V2 is a launch blocker, not a limit to disclose. Check: string list (V14) and an importer test that an old-format header is refused with a message naming V2.

Also refused, from the same logic:
- Naming a fee as "overcharged" or "Amazon owes you" without the published rate and its source beside it. Show the rate, the card date and the page.
- Calling any claim route available where Amazon's US page covers only inaccurate weight or dimensions. D1, D3 and D9 routes are conditional.
- Using US numbers or the US checklist for an EU store.

## Rule of thumb

Describe the sources and the limits in the same breath, as the first thing a reader meets. Undersell. If a claim needs "probably", cut it.

## Language limit

The string list in forbidden-claims.json is English only. That is a standing product decision (UI and market are English). Extend the list with translations of every string before any new language ships.

## How the list is evaluated (forbidden-claims.json, version 2)

The list is a proxy for a judgement, so it encodes the structure where the judgement can be made on structure. Text is split into sentences and each rule is tested per sentence. A rule has `strings` (the phrases), optional `requireInSentence` (the subject must be present, for example rates or fees, so a sentence about files does not match) and optional `exceptInSentence` (the sentence is the honest or denying form, for example "unknown" or "unconfirmed", and is never flagged). Rule ids are stable. To change a rule, edit its fields and add a case to docs/product/forbidden-claims.fixtures.json. The fixtures file is the contract for any implementation (check-claims.mjs is the reference; run `node docs/product/check-claims.mjs --fixtures`). A third honest sentence that a rule flags is fixed by narrowing the rule, never by a per-sentence exemption in a consumer.

Limit: sentence-level judgement misses a claim split across two sentences. A reviewer must read the rendered pages once; no test covers that.
