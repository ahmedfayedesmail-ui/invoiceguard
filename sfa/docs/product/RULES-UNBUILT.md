# Rules: designed, not built

**Nothing in this file is implemented.** No surface may print any of it, no test may read a figure from it as a fact about the product, and `docs/product/RULES.md` does not repeat it. It is written down so a design is recorded once and is not rebuilt from memory, and so the registry's "Not built" line has somewhere to point (`web/app/model/rules.js:73`).

If a paragraph here starts running, it moves to `RULES.md` with its constants cited to file and line, and it leaves this file in the same commit.

## The separation rule within a variant (not built)

Applied **within a variant** instead of pooled across the step: stratum floor 30 cases, count floor 3 above the boundary, G = 3, k = 2. Below 30 cases the variant is not tested and the step says so with its count. Measured: at 30 cases with 3 above the boundary the false rate per variant is 0.2%, against 0.47% at 50 cases with 2 above.

What runs today pools every variant at a step (`RULES.md`, Rule 2, scope). A property, not a threshold: inside a variant the separation rule's recall falls as the stratum grows, because its reference is the body's highest wait and a larger body has a higher maximum. It is an extreme-mode detector whose power decreases with the size of the group it is applied to.

## The concentration rule (not built)

Among the slowest decile of cases at a step, is one attribute value over-represented against its share of the population? It is distribution-independent by construction, and it is what carries the owner's own example, a group taking two or three times as long.

Test: one-sided exact hypergeometric test, Benjamini-Hochberg false discovery rate 0.01, one family per file. No size floor beyond eligibility: a value needs at least 10 cases to be tested, so a five-value attribute becomes testable at about 50 cases in a variant and a twenty-value one at about 200. Measured false rate stays between 0 and 0.8% at every size. Do not add a constant that duplicates the eligibility rule. Where no value reached ten cases in a variant, the surface says so per variant rather than staying silent.

Registry entry: `web/app/model/rules.js:65-75`, state `hidden`, limit "Not built".

## Ingestion: precision derived from the timestamp text (not built)

What a user uploads is case_id, activity, timestamp as ISO 8601 text, resource, amount_cents, currency, plus an optional case_attributes.csv of case_id, attribute, value. Precision is derived from the granularity of the timestamp text (date only, date and time, milliseconds) and source from the file and row. The not-measurable tests must prove that derivation: three granularities, three precisions, and waits that respect them.

This changes the loader, not the rules.

## The confidence margin sweep (not run)

`CONFIDENCE_MARGIN` = 10 is a convention (`RULES.md`, "Conventions that are not measurements"). The sweep that would replace it with a measured boundary has not been run, and no number from it is printed anywhere.
