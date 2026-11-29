# Observed settlement amount-description strings (2026-11-29)

Status: OBSERVED IN THE WILD. Not published by Amazon in anything I could read. Amazon's developer documentation names the columns and lists no values for amount-type or amount-description (SP-API settlement page and the V1 to V2 changelog of 2026-03-09 give column names only). Data: docs/research/data/settlement-strings-observed.json (159 strings, each with its sources).

What the sources are: one seller's pasted export from the Amazon Seller Central Europe forum (17 values, store not stated, page dated 2024-11-11); the AMALYTIX German fee guide (updated 2026-10-13, built from its customer data); a parser repo with a table of 64 values (tiers say which were seen in real reports); a US row quote in an issue on Amazon's SP-API models repo (Amazon.com, 2026-08-10); a US question on Stack Overflow; two vendor docs. The replies in the forum thread are AI-generated and were not used.

Findings:
1. No source attributes a string to Amazon.es, .fr, .it or .de by marketplace. We have no Spanish-store observation.
2. Every source that states what it saw reports English technical codes (for example FBAPerUnitFulfillmentFee, Commission, RefundCommission). AMALYTIX says the settlement report and SP-API use these codes while the Seller Central transaction view shows German text. So localised strings are not expected in the flat file, but no source proves it for ES.
3. The strings seen most: Principal, Commission, FBAPerUnitFulfillmentFee, FBAPerOrderFulfillmentFee, RefundCommission, ShippingHB, ShippingChargeback, Storage fee family, DigitalServicesFee, MarketplaceFacilitatorVAT-*. FBAWeightBasedFee and others are rarer.
4. The same description appears under different amount-type values (Shipping, Tax, Goodwill, RestockingFee, FBAPerOrderFulfillmentFee, ShippingHB). A classifier must read amount-type with amount-description.
5. No string for the fuel and logistics surcharge was found. AMALYTIX (secondary) says it has no own fee type in SP-API finance data and that it has not checked which line carries it. This supports leaving the "own line or inside the fulfilment line" question open.
6. Amazon-published: from 2026-11-11 the older XML and flat file settlement reports are removed for all marketplaces and Flat File V2 replaces them (https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026, 2026-03-09). Their rows map to amount-type and amount-description, with "disjointed amounts may be consolidated".

Allowed use: "seen at least once in a report posted by someone". Not allowed: an enumeration, a seller-facing claim that we recognise a store's fee names, or treating a third-party meaning as Amazon's meaning. Matching must tolerate unlisted values and report them as unchecked.

Wording rule: the strings are English codes seen mostly in a German-language and US context. Say "fee names seen in other sellers' reports", never "Amazon's fee names".

## Boundary of this research

The string list is licensed for one use: "seen in other sellers' reports". It does not license trusting any third-party fee amount, fee meaning, rate or classification from the same pages (AMALYTIX, the parser repo and others are secondary sources). The engine and report must not carry a meaning from these sources into seller text.
